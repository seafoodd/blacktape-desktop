interface RecommendationCandidate {
  url: string;
  title: string;
  artist: string;
  platform: string;
}

const MIN_TITLE_SIMILARITY = 0.9;
const MIN_ARTIST_SIMILARITY = 0.95;

const EDITION_PATTERN =
  /\b(deluxe|expanded|remaster(?:ed)?|remix(?:ed)?|live|acoustic|instrumental|anniversary|encore|demo|bonus|extended|reissue)\b/g;

export const normalizeMatchText = (value: string): string =>
  value
    .normalize("NFKD")
    .toLowerCase()
    .replace(/\p{M}/gu, "")
    .replace(/['’‘`]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");

const normalizeArtist = (value: string): string =>
  normalizeMatchText(value).replace(/\s+topic$/, "");

const levenshteinDistance = (a: string, b: string): number => {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);

  for (let i = 1; i <= a.length; i++) {
    const current = [i];

    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(
        current[j - 1] + 1,
        previous[j] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }

    previous = current;
  }

  return previous[b.length];
};

export const textSimilarity = (a: string, b: string): number => {
  if (!a || !b) return 0;
  if (a === b) return 1;

  return 1 - levenshteinDistance(a, b) / Math.max(a.length, b.length);
};

const editionSignature = (title: string): string =>
  [...new Set(title.match(EDITION_PATTERN) ?? [])].sort().join(" ");

const hasCompatibleEdition = (a: string, b: string): boolean =>
  editionSignature(a) === editionSignature(b);

const isGoodMatch = (a: string, b: string, threshold: number): boolean => {
  if (!a || !b) return false;
  if (a === b) return true;

  // Short names are too ambiguous for fuzzy matching.
  if (Math.min(a.length, b.length) < 5) return false;

  return textSimilarity(a, b) >= threshold;
};

const getPlatformPriority = (
  candidate: RecommendationCandidate,
): number | null => {
  if (candidate.url.startsWith("canonical:")) return 2;

  switch (candidate.platform.toLowerCase().trim()) {
    case "bandcamp":
      return 1;
    case "musicbrainz":
      return 2;
    case "youtube":
      return 3;
    default:
      return null;
  }
};

export function recommendAlbumVersion<T extends RecommendationCandidate>(
  candidates: readonly T[],
  album: string,
  albumArtist: string,
): T | null {
  const targetTitle = normalizeMatchText(album);
  const targetArtist = normalizeArtist(albumArtist);

  if (!targetTitle || !targetArtist) return null;

  const ranked: {
    candidate: T;
    priority: number;
    score: number;
  }[] = [];

  for (const candidate of candidates) {
    const priority = getPlatformPriority(candidate);

    if (priority === null) continue;

    const title = normalizeMatchText(candidate.title);
    const artist = normalizeArtist(candidate.artist);

    if (!title || !artist) continue;

    // Do not recommend a different edition accidentally.
    if (!hasCompatibleEdition(targetTitle, title)) continue;

    const exactTitle = title === targetTitle;
    const exactArtist = artist === targetArtist;

    // Bandcamp must be an exact metadata match.
    if (priority === 1 && (!exactTitle || !exactArtist)) {
      continue;
    }

    // MusicBrainz and YouTube allow minor spelling differences.
    if (
      !isGoodMatch(title, targetTitle, MIN_TITLE_SIMILARITY) ||
      !isGoodMatch(artist, targetArtist, MIN_ARTIST_SIMILARITY)
    ) {
      continue;
    }

    const titleScore = textSimilarity(title, targetTitle);
    const artistScore = textSimilarity(artist, targetArtist);

    ranked.push({
      candidate,
      priority,
      score: titleScore * 0.45 + artistScore * 0.55,
    });
  }

  ranked.sort((a, b) => a.priority - b.priority || b.score - a.score);

  return ranked[0]?.candidate ?? null;
}
