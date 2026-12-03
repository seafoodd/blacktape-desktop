import { useEffect, useMemo, useRef, useState } from "react";
import type { Album, Song } from "@/shared/types.ts";
import type { AlbumTrackInfo } from "@/shared/lib/remote/albumPreview.ts";
import type { MissingTracks } from "@/shared/lib/library/libraryIndex.ts";
import {
  type Ghost,
  ghostTrack,
  GHOST_TTL_MS,
  mergeAlbumRows,
  missingRemoteTrack,
  nextGhosts,
  withoutDownloaded,
} from "@/features/library/ui/missing-track-row/missingTrackRow.ts";
import { AddNextToQueue, AddToQueue } from "@/shared/lib/audio.ts";
import { remoteTrackToStreamItem } from "@/shared/lib/remote/remoteTrack.ts";
import {
  toStreamRequest,
  useStreamStore,
} from "@/features/preview/model/streamStore.ts";
import {
  startMixedPlayback,
  type MixedEntry,
} from "@/shared/lib/remote/stream.ts";
import { playableRowsFrom } from "./artistAlbumsDisc.ts";
import {
  playableMissingTracks,
  useMissingTracksStore,
} from "@/features/library/model/missingTracksStore.ts";

export type AlbumRow = ReturnType<typeof mergeAlbumRows>[number];
export type AlbumView = {
  missing: MissingTracks | null;
  rows: { row: AlbumRow; id: number }[];
};

/** A playable row: a library song, or a shown missing track (renamed from `Pick`
 *  so it no longer shadows TypeScript's utility type). */
export type MissingRowPick = {
  album: string;
  track: AlbumTrackInfo;
  missing: MissingTracks;
};
type MissingTracksMap = ReturnType<
  typeof useMissingTracksStore.getState
>["tracks"];
export type RowPick =
  { kind: "song"; song: Song } | ({ kind: "missing" } & MissingRowPick);
export type AlbumRows = {
  allSongs: Song[];
  songById: Map<number, Song>;
  /** Index-aligned with `albums`. */
  views: AlbumView[];
  viewByAlbum: Map<Album, AlbumView>;
  /** Every row id in display order; missing rows get negative ids. */
  orderedIds: number[];
  missingById: Map<number, MissingRowPick>;
};

type GhostState = {
  prevSongs: Map<string, Song[]>;
  ghosts: Map<string, Map<number, Ghost>>;
};

const albumKey = (album: Album) => `${album.album_artist}::${album.title}`;

/**
 * Pure: reads the last *committed* ghost state, returns the rows plus the next
 * state. Nothing is mutated during render, so StrictMode double-invocation and
 * discarded concurrent renders are harmless.
 */
function buildRows(
  albums: Album[],
  missingReady: boolean,
  missingShown: Set<string>,
  missingTracks: MissingTracksMap,
  committed: GhostState,
): { rows: AlbumRows; ghostState: GhostState } {
  const now = Date.now();

  // Copy-on-write, and drop albums/artists that are gone (the old maps grew forever).
  const liveKeys = new Set(albums.map(albumKey));
  const prevSongs = new Map(committed.prevSongs);
  const ghosts = new Map(committed.ghosts);
  for (const key of [...prevSongs.keys()])
    if (!liveKeys.has(key)) prevSongs.delete(key);
  for (const key of [...ghosts.keys()])
    if (!liveKeys.has(key)) ghosts.delete(key);

  const allSongs = albums.flatMap((a) => a.songs);
  const songById = new Map(allSongs.map((s) => [s.id, s]));
  const missingById = new Map<number, MissingRowPick>();
  const orderedIds: number[] = [];
  let nextMissingId = -1;

  const views = albums.map((album): AlbumView => {
    const key = albumKey(album);
    const missing =
      missingReady && missingShown.has(album.title)
        ? (missingTracks[album.title] ?? null)
        : null;

    let tracks: AlbumTrackInfo[] = [];
    if (missing) {
      tracks = withoutDownloaded(playableMissingTracks(missing), album.songs);
      const albumGhosts = nextGhosts(
        committed.prevSongs.get(key),
        album.songs,
        tracks,
        committed.ghosts.get(key) ?? new Map(),
        now,
      );
      ghosts.set(key, albumGhosts);
      tracks = [
        ...tracks,
        ...[...albumGhosts.values()].map((g, i) =>
          ghostTrack(g.song, 10_000 + i),
        ),
      ];
    } else {
      ghosts.delete(key);
    }
    prevSongs.set(key, album.songs);

    const rows = mergeAlbumRows(album.songs, tracks).map((row) => {
      if (row.kind === "song") {
        orderedIds.push(row.song.id);
        return { row, id: row.song.id };
      }
      const id = nextMissingId--;
      orderedIds.push(id);
      // Ghosts have url === "" and are intentionally not pickable.
      if (missing && row.track.url !== "")
        missingById.set(id, { album: album.title, track: row.track, missing });
      return { row, id };
    });
    return { missing, rows };
  });

  return {
    rows: {
      allSongs,
      songById,
      views,
      viewByAlbum: new Map(albums.map((a, i) => [a, views[i]])),
      orderedIds,
      missingById,
    },
    ghostState: { prevSongs, ghosts },
  };
}

export function useAlbumRows(args: {
  albums: Album[];
  missingReady: boolean;
  missingShown: Set<string>;
  missingTracks: MissingTracksMap;
}): AlbumRows {
  const { albums, missingReady, missingShown, missingTracks } = args;
  const committedRef = useRef<GhostState>({
    prevSongs: new Map(),
    ghosts: new Map(),
  });
  const [ghostTick, setGhostTick] = useState(0);

  const { rows, ghostState } = useMemo(
    () =>
      buildRows(
        albums,
        missingReady,
        missingShown,
        missingTracks,
        committedRef.current,
      ),
    [albums, missingReady, missingShown, missingTracks, ghostTick],
  );

  // Commit the ghost state only after the render is accepted.
  useEffect(() => {
    committedRef.current = ghostState;
  }, [ghostState]);

  // Placeholders expire: render again once they are due.
  useEffect(() => {
    if (![...ghostState.ghosts.values()].some((g) => g.size > 0)) return;
    const timer = setTimeout(
      () => setGhostTick((t) => t + 1),
      GHOST_TTL_MS + 100,
    );
    return () => clearTimeout(timer);
  }, [ghostState]);

  return rows;
}

/* ---------- operations on rows (pure, no React) ---------- */

export const pickForRow = (
  rows: AlbumRows,
  id: number,
): RowPick | undefined => {
  const song = rows.songById.get(id);
  if (song) return { kind: "song", song };
  const missing = rows.missingById.get(id);
  if (missing) return { kind: "missing", ...missing };
  return undefined;
};

/** The rows matching `include`, in display order. */
export const picksOf = (
  rows: AlbumRows,
  include: (id: number) => boolean,
): RowPick[] => {
  const picks: RowPick[] = [];
  for (const id of rows.orderedIds) {
    if (!include(id)) continue;
    const pick = pickForRow(rows, id);
    if (pick) picks.push(pick);
  }
  return picks;
};

export const songPicks = (songs: Song[]): RowPick[] =>
  songs.map((song) => ({ kind: "song", song }));

/** The visible rows of an album: its songs and, while shown, its missing songs. */
export const albumPicks = (rows: AlbumRows, album: Album): RowPick[] => {
  const ids = new Set(rows.viewByAlbum.get(album)?.rows.map((r) => r.id) ?? []);
  return picksOf(rows, (id) => ids.has(id));
};

const streamOf = (p: MissingRowPick) =>
  remoteTrackToStreamItem(missingRemoteTrack(p.missing, p.track));

/** Queues a downloaded song from the library or streams a missing one. */
export const queuePick = (p: RowPick, playNext: boolean) =>
  p.kind === "song"
    ? playNext
      ? AddNextToQueue(p.song.id)
      : AddToQueue(p.song.id)
    : useStreamStore.getState().enqueue([streamOf(p)], { playNext });

/** Sequential queueing. "Play Next" inserts right after the current track, so
 *  it goes backwards to keep the order. */
export async function queuePicks(picks: RowPick[], playNext: boolean) {
  try {
    for (const p of playNext ? [...picks].reverse() : picks)
      await queuePick(p, playNext);
  } catch (e) {
    console.error(playNext ? "Play Next error: " : "Add to Queue error: ", e);
  }
}

const mixedEntries = (picks: RowPick[]): MixedEntry[] =>
  picks.map((p) =>
    p.kind === "song"
      ? { kind: "song", id: p.song.id }
      : { kind: "stream", ...toStreamRequest(streamOf(p)) },
  );

/** Plays the first pick; all of them become the queue. */
export async function playPicks(picks: RowPick[]) {
  try {
    if (picks.length === 0) return;
    await startMixedPlayback(mixedEntries(picks), 0);
  } catch (e) {
    console.error("Play error: ", e);
  }
}

/** Plays row `id` with every playable row of the page as the queue. */
export async function playFromRow(rows: AlbumRows, id: number) {
  try {
    const { entries, index } = playableRowsFrom(rows.orderedIds, id, (rowId) =>
      pickForRow(rows, rowId),
    );
    if (index < 0) return;
    await startMixedPlayback(mixedEntries(entries), index);
  } catch (e) {
    console.error("Play error: ", e);
  }
}
