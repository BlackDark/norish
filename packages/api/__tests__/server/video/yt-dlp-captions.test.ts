// @vitest-environment node
import { describe, expect, it } from "vitest";

import { selectCaptionTrack } from "@norish/api/video/yt-dlp";

describe("selectCaptionTrack", () => {
  it("prefers manual subtitles over auto-generated captions in the original language", () => {
    expect(
      selectCaptionTrack({
        language: "de",
        subtitles: { en: [{}], de: [{}] },
        automaticCaptions: { "de-orig": [{}], de: [{}], en: [{}] },
      })
    ).toEqual({ lang: "de", source: "manual" });
  });

  it("prefers -orig auto-captions for the original language when no manual track exists", () => {
    expect(
      selectCaptionTrack({
        language: "fr-FR",
        subtitles: { en: [{}] },
        automaticCaptions: { en: [{}], "fr-orig": [{}], fr: [{}] },
      })
    ).toEqual({ lang: "fr-orig", source: "auto" });
  });

  it("matches regional variants when exact language code is absent", () => {
    expect(
      selectCaptionTrack({
        language: "de",
        subtitles: { "de-DE": [{}], en: [{}] },
        automaticCaptions: { en: [{}] },
      })
    ).toEqual({ lang: "de-DE", source: "manual" });
  });

  it("uses *-orig auto-captions to detect the original language when metadata.language is missing", () => {
    expect(
      selectCaptionTrack({
        language: undefined,
        subtitles: {},
        automaticCaptions: { en: [{}], "ja-orig": [{}], ja: [{}] },
      })
    ).toEqual({ lang: "ja-orig", source: "auto" });
  });

  it("prefers a manual subtitle matching the *-orig language when metadata.language is missing", () => {
    expect(
      selectCaptionTrack({
        language: null,
        subtitles: { en: [{}], ja: [{}] },
        automaticCaptions: { en: [{}], "ja-orig": [{}] },
      })
    ).toEqual({ lang: "ja", source: "manual" });
  });

  it("prefers *-orig over a conflicting metadata.language", () => {
    expect(
      selectCaptionTrack({
        language: "en",
        subtitles: { en: [{}] },
        automaticCaptions: { en: [{}], "ja-orig": [{}] },
      })
    ).toEqual({ lang: "ja-orig", source: "auto" });
  });

  it("ignores live_chat and empty track arrays", () => {
    expect(
      selectCaptionTrack({
        language: "en",
        subtitles: { live_chat: [{}], en: [] },
        automaticCaptions: { en: [{}] },
      })
    ).toEqual({ lang: "en", source: "auto" });

    expect(
      selectCaptionTrack({
        language: "en",
        subtitles: { live_chat: [{}] },
        automaticCaptions: {},
      })
    ).toBeNull();
  });

  it("returns null when neither subtitles nor automatic captions exist", () => {
    expect(
      selectCaptionTrack({
        language: "en",
        subtitles: {},
        automaticCaptions: {},
      })
    ).toBeNull();
  });
});
