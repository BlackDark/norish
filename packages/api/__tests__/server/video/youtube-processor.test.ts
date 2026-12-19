// @vitest-environment node
/**
 * When the YouTube processor falls back from captions to transcription (#645):
 * only when the captions held no usable recipe, never when the AI provider
 * itself refused, which a transcription would only ask again.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { FullRecipeInsertDTO } from "@norish/shared/contracts/dto/recipe";
import { MediaUnavailableError } from "@norish/api/video/errors";
import { YouTubeProcessor } from "@norish/api/video/processors/youtube";
import { AIProviderError, AIResponseError } from "@norish/shared-server/ai/runtime/errors";

const boundary = vi.hoisted(() => ({
  getVideoMetadata: vi.fn(),
  validateVideoDuration: vi.fn(),
  downloadVideo: vi.fn(),
  downloadVideoAudio: vi.fn(),
  downloadCaptions: vi.fn(),
  parseVttFile: vi.fn(),
  transcribe: vi.fn(),
  extractRecipeFromVideo: vi.fn(),
}));

vi.mock("@norish/api/video/yt-dlp", () => ({
  getVideoMetadata: boundary.getVideoMetadata,
  validateVideoDuration: boundary.validateVideoDuration,
  validateVideoLength: vi.fn(),
  downloadVideo: boundary.downloadVideo,
  downloadVideoAudio: boundary.downloadVideoAudio,
  downloadCaptions: boundary.downloadCaptions,
  parseVttFile: boundary.parseVttFile,
  getFfmpegPath: () => null,
}));

vi.mock("@norish/shared-server/media/storage", () => ({
  convertToMp4: vi.fn().mockResolvedValue({ filePath: "/tmp/v.mp4", converted: false }),
  saveVideoFile: vi.fn().mockResolvedValue({ video: "recipes/recipe-1/v.mp4", duration: 47 }),
}));

vi.mock("@norish/shared-server/ai/runtime/runtime", () => ({ transcribe: boundary.transcribe }));
vi.mock("@norish/api/video/normalizer", () => ({
  extractRecipeFromVideo: boundary.extractRecipeFromVideo,
}));
vi.mock("@norish/api/video/cleanup", () => ({ cleanupFile: vi.fn() }));
vi.mock("@norish/shared-server/logger", () => ({
  videoLogger: { info: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

function process() {
  return new YouTubeProcessor().process({
    url: "https://www.youtube.com/watch?v=abc",
    recipeId: "recipe-1",
    householdCategories: [],
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  boundary.getVideoMetadata.mockResolvedValue({
    title: "Pasta",
    description: "A quick pasta with garlic, chilli and good olive oil. ".repeat(6),
    duration: 47,
    thumbnail: "",
    videoStream: "present",
  });
  boundary.validateVideoDuration.mockResolvedValue(undefined);
  boundary.downloadVideo.mockResolvedValue({ filePath: "/tmp/v.mp4", extension: ".mp4" });
  boundary.downloadVideoAudio.mockResolvedValue("/tmp/a.mp3");
  boundary.downloadCaptions.mockResolvedValue({ found: false, filePath: null });
  boundary.parseVttFile.mockResolvedValue("");
  boundary.transcribe.mockResolvedValue("first, boil the water");
});

describe("text-first YouTube import without video download", () => {
  it("extracts from captions + description for long videos without downloading video or checking length", async () => {
    boundary.getVideoMetadata.mockResolvedValue({
      title: "15-Minute Sourdough Bread",
      description: "Full ingredients list in the description.",
      duration: 900,
      thumbnail: "https://i.ytimg.com/vi/abc/maxresdefault.jpg",
      language: "de",
      captionTrack: { lang: "de", source: "manual" },
      videoStream: "present",
    });
    boundary.downloadCaptions.mockResolvedValue({ found: true, filePath: "/tmp/caption.de.vtt" });
    boundary.parseVttFile.mockResolvedValue(
      "Mix 500g flour with 350ml water and knead well. ".repeat(6)
    );
    boundary.extractRecipeFromVideo.mockResolvedValue({
      name: "Sourdough Bread",
      steps: [{ step: "Mix flour and water.", systemUsed: "metric", order: 0 }],
    } as FullRecipeInsertDTO);

    const recipe = await process();

    expect(recipe).toMatchObject({ name: "Sourdough Bread" });
    expect(boundary.downloadCaptions).toHaveBeenCalledWith(
      "https://www.youtube.com/watch?v=abc",
      undefined,
      { lang: "de", source: "manual" }
    );
    expect(boundary.downloadVideo).not.toHaveBeenCalled();
    expect(boundary.validateVideoDuration).not.toHaveBeenCalled();
    expect(boundary.downloadVideoAudio).not.toHaveBeenCalled();
    expect(boundary.transcribe).not.toHaveBeenCalled();
  });

  it("skips caption download when metadata explicitly reports no caption tracks", async () => {
    boundary.getVideoMetadata.mockResolvedValue({
      title: "Pasta",
      description: "A quick pasta with garlic, chilli and good olive oil. ".repeat(6),
      duration: 47,
      thumbnail: "",
      captionTrack: null,
      videoStream: "present",
    });
    boundary.extractRecipeFromVideo.mockResolvedValue({
      name: "Pasta",
      steps: [{ step: "Cook pasta.", systemUsed: "metric", order: 0 }],
    } as FullRecipeInsertDTO);

    await expect(process()).resolves.toMatchObject({ name: "Pasta" });
    expect(boundary.downloadCaptions).not.toHaveBeenCalled();
    expect(boundary.downloadVideo).not.toHaveBeenCalled();
  });

  it("enforces duration limit only when falling back to audio transcription", async () => {
    boundary.getVideoMetadata.mockResolvedValue({
      title: "Long Video Without Captions",
      description: "Short",
      duration: 900,
      thumbnail: "",
      captionTrack: null,
      videoStream: "present",
    });
    boundary.validateVideoDuration.mockRejectedValue(
      new MediaUnavailableError("Video exceeds maximum length of 2:00 (actual: 15:00)")
    );

    await expect(process()).rejects.toThrow("Video exceeds maximum length");
    expect(boundary.validateVideoDuration).toHaveBeenCalledWith(900);
    expect(boundary.downloadVideoAudio).not.toHaveBeenCalled();
    expect(boundary.downloadVideo).not.toHaveBeenCalled();
  });
});

describe("a caption extraction that fails", () => {
  it("fails the import without transcribing when the AI provider refused", async () => {
    const rateLimited = new AIProviderError("The AI provider rate-limited the request.", {
      retryable: true,
    });

    boundary.extractRecipeFromVideo.mockRejectedValue(rateLimited);

    await expect(process()).rejects.toBe(rateLimited);
    expect(boundary.transcribe).not.toHaveBeenCalled();
    expect(boundary.downloadVideo).not.toHaveBeenCalled();
  });

  it("falls back to transcription when the captions held no usable recipe", async () => {
    boundary.extractRecipeFromVideo
      .mockRejectedValueOnce(new AIResponseError("missing required fields"))
      .mockResolvedValueOnce({ name: "Pasta" } as FullRecipeInsertDTO);

    await expect(process()).resolves.toMatchObject({ name: "Pasta" });
    expect(boundary.validateVideoDuration).toHaveBeenCalledWith(47);
    expect(boundary.transcribe).toHaveBeenCalledWith("/tmp/a.mp3");
    expect(boundary.downloadVideo).not.toHaveBeenCalled();
  });
});

describe("a caption recipe without steps", () => {
  const stepless = () => ({ name: "Caption pasta", steps: [] }) as FullRecipeInsertDTO;

  it("transcribes the video for its method", async () => {
    boundary.extractRecipeFromVideo.mockResolvedValueOnce(stepless()).mockResolvedValueOnce({
      name: "Pasta",
      steps: [{ step: "Boil the pasta.", systemUsed: "metric", order: 0 }],
    } as FullRecipeInsertDTO);

    await expect(process()).resolves.toMatchObject({ name: "Pasta" });
    expect(boundary.validateVideoDuration).toHaveBeenCalledWith(47);
    expect(boundary.transcribe).toHaveBeenCalledWith("/tmp/a.mp3");
    expect(boundary.downloadVideo).not.toHaveBeenCalled();
  });

  it("keeps the caption recipe when transcription fails", async () => {
    boundary.extractRecipeFromVideo.mockResolvedValueOnce(stepless());
    boundary.transcribe.mockRejectedValue(new Error("Transcription provider unreachable"));

    await expect(process()).resolves.toMatchObject({ name: "Caption pasta" });
  });

  it("rejects over-length videos instead of silently returning a stepless caption recipe", async () => {
    boundary.getVideoMetadata.mockResolvedValue({
      title: "Long Pasta Video",
      description: "A quick pasta with garlic, chilli and good olive oil. ".repeat(6),
      duration: 900,
      thumbnail: "",
      captionTrack: null,
      videoStream: "present",
    });
    boundary.extractRecipeFromVideo.mockResolvedValueOnce(stepless());
    boundary.validateVideoDuration.mockRejectedValue(
      new MediaUnavailableError("Video exceeds maximum length of 2:00 (actual: 15:00)")
    );

    await expect(process()).rejects.toThrow("Video exceeds maximum length");
    expect(boundary.validateVideoDuration).toHaveBeenCalledWith(900);
    expect(boundary.downloadVideoAudio).not.toHaveBeenCalled();
  });
});
