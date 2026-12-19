import type { FullRecipeInsertDTO } from "@norish/shared/contracts/dto/recipe";
import { extractRecipeFromVideo } from "@norish/api/video/normalizer";
import { downloadCaptions, parseVttFile } from "@norish/api/video/yt-dlp";
import { transcribe } from "@norish/shared-server/ai/runtime/runtime";
import { videoLogger as log } from "@norish/shared-server/logger";
import { hasSteps } from "@norish/shared/lib/helpers";

import type { VideoProcessorContext } from "../types";
import { BaseVideoProcessor } from "../base-processor";
import { captionFailureAllowsTranscription } from "../errors";

/**
 * YouTube video processor.
 * Text-first: prefers captions (manual or auto in the original audio language) +
 * description without downloading the video file, and only enforces the length
 * limit / downloads audio when falling back to transcription.
 */
export class YouTubeProcessor extends BaseVideoProcessor {
  readonly name = "YouTubeProcessor";

  async process(context: VideoProcessorContext): Promise<FullRecipeInsertDTO> {
    const { url, recipeId, tokens, householdCategories } = context;

    let audioPath: string | null = null;
    let captionPath: string | null = null;

    try {
      log.info({ url }, "Processing YouTube video");

      const metadata = await this.getMetadata(url, tokens);

      // Try to get captions first (fast, text-only, no media download)
      let captionText: string | null = null;

      if (metadata.captionTrack !== null) {
        try {
          const captionTarget = metadata.captionTrack ?? metadata.language;

          log.info({ url, captionTarget }, "Attempting to download captions");
          const captionResult = await downloadCaptions(url, tokens, captionTarget);

          if (captionResult.found && captionResult.filePath) {
            captionPath = captionResult.filePath;
            captionText = await parseVttFile(captionResult.filePath);
            log.info({ url, captionLength: captionText.length }, "Captions downloaded and parsed");
          }
        } catch (captionErr) {
          log.debug(
            { url, err: captionErr },
            "Could not get captions, will use audio transcription"
          );
        }
      } else {
        log.debug({ url }, "Metadata reports no caption tracks; skipping caption download");
      }

      // Build combined text from captions + description
      const descriptionText = metadata.description?.trim() || "";
      const combinedCaptionAndDescription = [captionText, descriptionText]
        .filter(Boolean)
        .join("\n\n---\n\n");

      // If we have substantial caption/description content, try extraction without audio
      const hasSubstantialContent = combinedCaptionAndDescription.length > 200;
      let captionRecipe: FullRecipeInsertDTO | null = null;

      if (hasSubstantialContent) {
        log.info(
          { url, contentLength: combinedCaptionAndDescription.length },
          "Trying extraction from captions + description first"
        );

        // A failed caption extraction is not terminal: the audio itself is
        // still there to transcribe.
        try {
          const recipe = await extractRecipeFromVideo(
            combinedCaptionAndDescription,
            metadata,
            recipeId,
            url,
            householdCategories
          );

          if (hasSteps(recipe)) {
            log.info({ url }, "Successfully extracted recipe from captions + description");

            return recipe;
          }

          captionRecipe = recipe;
          log.info({ url }, "Captions held no steps, transcribing for the method");
        } catch (captionExtractionError) {
          if (!captionFailureAllowsTranscription(captionExtractionError)) {
            throw captionExtractionError;
          }

          log.info(
            { url, err: captionExtractionError },
            "Caption/description extraction failed, falling back to transcription"
          );
        }
      }

      // Fall back to audio transcription — enforce the length limit before the
      // fallback so an over-length video surfaces the limit error instead of
      // being swallowed into a stepless caption recipe.
      await this.validateDuration(metadata.duration);

      return await this.withTranscriptSteps(captionRecipe, async () => {
        audioPath = await this.downloadAudio(url, tokens);
        log.info({ url }, "Starting audio transcription");

        const transcript = await transcribe(audioPath);

        log.info({ url, transcriptLength: transcript.length }, "Audio transcribed");

        // Combine transcript with description
        const combinedTranscriptAndDescription = [transcript, descriptionText]
          .filter(Boolean)
          .join("\n\n---\n\n");

        return extractRecipeFromVideo(
          combinedTranscriptAndDescription,
          metadata,
          recipeId,
          url,
          householdCategories
        );
      });
    } finally {
      await this.cleanup(audioPath, captionPath);
    }
  }
}
