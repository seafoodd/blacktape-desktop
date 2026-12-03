import { describe, expect, it } from "vitest";
import {
  normalizeMatchText,
  recommendAlbumVersion,
  textSimilarity,
} from "./recommendAlbumVersion.ts";

const candidate = (
  platform: string,
  title = "Drukqs",
  artist = "Aphex Twin",
  url = `${platform}:${title}:${artist}`,
) => ({
  platform,
  title,
  artist,
  url,
});

describe("normalizeMatchText", () => {
  it("normalizes capitalization", () => {
    expect(normalizeMatchText("DRUKQS")).toBe("drukqs");
  });

  it("normalizes punctuation and whitespace", () => {
    expect(normalizeMatchText("  ULTRAKILL:  FRAUD  ")).toBe("ultrakill fraud");
  });

  it("normalizes Cyrillic diacritics", () => {
    expect(normalizeMatchText("Весёлые Старты")).toBe(
      normalizeMatchText("Веселые старты"),
    );
  });

  it("preserves meaningful edition information", () => {
    expect(normalizeMatchText("Drukqs (Expanded Edition)")).toBe(
      "drukqs expanded edition",
    );
  });
});

describe("textSimilarity", () => {
  it("returns 1 for identical strings", () => {
    expect(textSimilarity("drukqs", "drukqs")).toBe(1);
  });

  it("returns 0 for empty strings", () => {
    expect(textSimilarity("", "")).toBe(0);
  });

  it("recognizes minor spelling differences", () => {
    expect(
      textSimilarity("making a door less open", "making a door les open"),
    ).toBeGreaterThan(0.9);
  });
});

describe("recommendAlbumVersion", () => {
  it("returns null when there are no candidates", () => {
    expect(recommendAlbumVersion([], "Drukqs", "Aphex Twin")).toBeNull();
  });

  it("prefers an exact Bandcamp match over MusicBrainz", () => {
    const bandcamp = candidate("bandcamp");
    const musicbrainz = candidate("musicbrainz");
    const youtube = candidate("youtube");

    expect(
      recommendAlbumVersion(
        [youtube, musicbrainz, bandcamp],
        "Drukqs",
        "Aphex Twin",
      ),
    ).toBe(bandcamp);
  });

  it("prefers MusicBrainz when Bandcamp is not exact", () => {
    const bandcamp = candidate("bandcamp", "Drukqs", "Aphex Twin Fan");
    const musicbrainz = candidate("musicbrainz");

    expect(
      recommendAlbumVersion([bandcamp, musicbrainz], "Drukqs", "Aphex Twin"),
    ).toBe(musicbrainz);
  });

  it("recognizes canonical URLs as MusicBrainz candidates", () => {
    const canonical = candidate(
      "unknown",
      "Drukqs",
      "Aphex Twin",
      "canonical:release-id",
    );

    expect(
      recommendAlbumVersion(
        [candidate("youtube"), canonical],
        "Drukqs",
        "Aphex Twin",
      ),
    ).toBe(canonical);
  });

  it("rejects unrelated MusicBrainz results", () => {
    const unrelated = candidate("musicbrainz", "Fraud", "Sepalot");

    const encore = candidate(
      "musicbrainz",
      "ULTRAKILL: FRAUD ENCORE",
      "WaltzWagon",
    );

    const bandcamp = candidate(
      "bandcamp",
      "ULTRAKILL: FRAUD",
      "Heaven Pierce Her",
    );

    expect(
      recommendAlbumVersion(
        [unrelated, encore, bandcamp],
        "ULTRAKILL: FRAUD",
        "Heaven Pierce Her",
      ),
    ).toBe(bandcamp);
  });

  it("rejects identical titles by unrelated artists", () => {
    expect(
      recommendAlbumVersion(
        [candidate("musicbrainz", "Drukqs", "Unknown Artist")],
        "Drukqs",
        "Aphex Twin",
      ),
    ).toBeNull();
  });

  it("falls back to YouTube when MusicBrainz is unrelated", () => {
    const youtube = candidate(
      "youtube",
      "ULTRAKILL: FRAUD",
      "Heaven Pierce Her",
    );

    const musicbrainz = candidate("musicbrainz", "Fraud", "Sepalot");

    expect(
      recommendAlbumVersion(
        [musicbrainz, youtube],
        "ULTRAKILL: FRAUD",
        "Heaven Pierce Her",
      ),
    ).toBe(youtube);
  });

  it("recognizes YouTube Topic channels", () => {
    const youtube = candidate("youtube", "Drukqs", "Aphex Twin - Topic");

    expect(recommendAlbumVersion([youtube], "Drukqs", "Aphex Twin")).toBe(
      youtube,
    );
  });

  it("allows minor MusicBrainz spelling differences", () => {
    const musicbrainz = candidate(
      "musicbrainz",
      "Making a Door Les Open",
      "Car Seat Headrest",
    );

    expect(
      recommendAlbumVersion(
        [musicbrainz],
        "Making a Door Less Open",
        "Car Seat Headrest",
      ),
    ).toBe(musicbrainz);
  });

  it("does not allow fuzzy Bandcamp title matches", () => {
    const bandcamp = candidate(
      "bandcamp",
      "Making a Door Les Open",
      "Car Seat Headrest",
    );

    expect(
      recommendAlbumVersion(
        [bandcamp],
        "Making a Door Less Open",
        "Car Seat Headrest",
      ),
    ).toBeNull();
  });

  it("rejects incompatible album editions", () => {
    const expanded = candidate("musicbrainz", "Drukqs (Expanded Edition)");

    expect(
      recommendAlbumVersion([expanded], "Drukqs", "Aphex Twin"),
    ).toBeNull();
  });

  it("rejects ambiguous short fuzzy matches", () => {
    expect(
      recommendAlbumVersion(
        [candidate("musicbrainz", "4", "Car Seat Headrest")],
        "3",
        "Car Seat Headrest",
      ),
    ).toBeNull();
  });

  it("does not recommend SoundCloud", () => {
    expect(
      recommendAlbumVersion([candidate("soundcloud")], "Drukqs", "Aphex Twin"),
    ).toBeNull();
  });

  it("prefers the strongest match within the same platform", () => {
    const fuzzy = candidate(
      "musicbrainz",
      "Making a Door Les Open",
      "Car Seat Headrest",
    );

    const exact = candidate(
      "musicbrainz",
      "Making a Door Less Open",
      "Car Seat Headrest",
    );

    expect(
      recommendAlbumVersion(
        [fuzzy, exact],
        "Making a Door Less Open",
        "Car Seat Headrest",
      ),
    ).toBe(exact);
  });

  it("handles case and punctuation differences on Bandcamp", () => {
    const bandcamp = candidate(
      "Bandcamp",
      "ULTRAKILL FRAUD",
      "HEAVEN PIERCE HER",
    );

    expect(
      recommendAlbumVersion(
        [bandcamp],
        "ULTRAKILL: FRAUD",
        "Heaven Pierce Her",
      ),
    ).toBe(bandcamp);
  });

  it("does not mutate the candidate list", () => {
    const candidates = Object.freeze([
      candidate("youtube"),
      candidate("bandcamp"),
      candidate("musicbrainz"),
    ]);

    expect(recommendAlbumVersion(candidates, "Drukqs", "Aphex Twin")).toBe(
      candidates[1],
    );
  });
});
