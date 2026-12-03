import { useEffect, useMemo } from "react";
import type { Album } from "@/shared/types.ts";
import { useDownloadStore } from "@/shared/store/downloadStore.ts";
import type { DownloadProgress } from "@/shared/store/libraryStore.ts";
import {
  sourceOfAlbum,
  useMissingTracksStore,
} from "@/features/library/model/missingTracksStore.ts";
import {
  isActiveLibraryDownload,
  matchDownloadToLibraryAlbum,
  normalizeAlbumTitle,
} from "./artistAlbumsDownloads.ts";

// Note: DownloadProgress is imported from libraryStore exactly as in the original file.
export type SongUpgrade = {
  percent: number;
  done: boolean;
  taskId: string;
  trackIndex: number;
};

type MissingSources = Parameters<typeof matchDownloadToLibraryAlbum>[2];

const RUNNING = new Set(["downloading", "idle", "processing"]);

export function useArtistDownloads(args: {
  selectedTab: string | null;
  albums: Album[];
  missingSources: MissingSources;
  missingReady: boolean;
}) {
  const { selectedTab, albums, missingSources, missingReady } = args;
  const activeDownloads = useDownloadStore((s) => s.activeDownloads);
  const pendingUrls = useMissingTracksStore((s) => s.pendingUrls);

  /** Downloads that only fetch missing songs integrate into an existing album. */
  const missingDownloadUrls = useMemo(
    () => new Set(pendingUrls.values()),
    [pendingUrls],
  );

  const anyRunningDownloads = useMemo(
    () => Object.values(activeDownloads).some(isActiveLibraryDownload),
    [activeDownloads],
  );

  const downloadsByExistingAlbum = useMemo(() => {
    const map = new Map<string, DownloadProgress[]>();
    if (!selectedTab) return map;
    const normArtist = selectedTab.trim().toLowerCase();
    for (const d of Object.values(activeDownloads)) {
      if (!isActiveLibraryDownload(d)) continue;
      if (d.artistName.trim().toLowerCase() !== normArtist) continue;
      const targetAlbum = matchDownloadToLibraryAlbum(
        d,
        albums,
        missingSources,
        missingReady,
      );
      if (targetAlbum === undefined) continue;
      const list = map.get(targetAlbum) ?? [];
      list.push(d);
      map.set(targetAlbum, list);
    }
    return map;
  }, [activeDownloads, selectedTab, albums, missingSources, missingReady]);

  const activeArtistDownloads = useMemo(() => {
    if (!selectedTab) return [];
    const normArtist = selectedTab.trim().toLowerCase();
    return Object.values(activeDownloads).filter(
      (d) =>
        isActiveLibraryDownload(d) &&
        !missingDownloadUrls.has(d.url) &&
        // a single track shows up once its album is known (no "Singles" flash)
        !(d.itemType === "Track" && d.albumTitle.trim() === "") &&
        matchDownloadToLibraryAlbum(d, albums, missingSources, missingReady) ===
          undefined &&
        d.artistName.trim().toLowerCase() === normArtist,
    );
  }, [
    activeDownloads,
    selectedTab,
    missingDownloadUrls,
    missingSources,
    missingReady,
    albums,
  ]);

  /** Per-song upgrade state from running `resolve:` tasks. */
  const upgradingBySongId = useMemo(() => {
    const map = new Map<number, SongUpgrade>();
    for (const d of Object.values(activeDownloads)) {
      if (!RUNNING.has(d.status) || !d.url.startsWith("resolve:")) continue;

      if (d.replaceSongId !== undefined) {
        const tr = d.tracks[0];
        if (tr?.status !== "cancelled") {
          map.set(d.replaceSongId, {
            taskId: d.id,
            trackIndex: 0,
            percent: tr?.percent ?? d.overallPercent ?? 0,
            done: tr?.status === "completed" || d.overallPercent >= 100,
          });
        }
      }
      d.trackUrls?.forEach((tu, idx) => {
        const match = /^resolve:song:(\d+)$/.exec(tu);
        if (!match) return;
        const tr = d.tracks[idx];
        if (tr?.status === "cancelled") return;
        map.set(Number(match[1]), {
          taskId: d.id,
          trackIndex: idx,
          percent: tr?.percent ?? 0,
          done: tr?.status === "completed",
        });
      });
    }
    return map;
  }, [activeDownloads]);

  const failedArtistDownloads = useMemo(() => {
    if (!selectedTab) return [];
    const normArtist = selectedTab.trim().toLowerCase();
    return Object.values(activeDownloads).filter(
      (d) =>
        d.artistName.trim().toLowerCase() === normArtist &&
        d.status === "failed",
    );
  }, [activeDownloads, selectedTab]);

  const { failedByAlbum, unmatchedFailedDownloads } = useMemo(() => {
    const albumKeys = new Set(albums.map((a) => normalizeAlbumTitle(a.title)));
    const byAlbum = new Map<string, DownloadProgress[]>();
    const unmatched: DownloadProgress[] = [];
    for (const failed of failedArtistDownloads) {
      const key = normalizeAlbumTitle(failed.albumTitle);
      if (key && albumKeys.has(key)) {
        const list = byAlbum.get(key) ?? [];
        list.push(failed);
        byAlbum.set(key, list);
      } else {
        unmatched.push(failed);
      }
    }
    return { failedByAlbum: byAlbum, unmatchedFailedDownloads: unmatched };
  }, [albums, failedArtistDownloads]);

  // A running download of a linked album opens that album's missing rows.
  // getState() instead of closure values → no stale reads, honest deps.
  useEffect(() => {
    if (!selectedTab || !missingReady) return;
    const { shown, toggle } = useMissingTracksStore.getState();
    for (const d of Object.values(activeDownloads)) {
      if (!RUNNING.has(d.status)) continue;
      const album = matchDownloadToLibraryAlbum(
        d,
        albums,
        missingSources,
        missingReady,
      );
      if (album !== undefined && !shown.has(album)) toggle(album);
    }
  }, [activeDownloads, albums, missingSources, missingReady, selectedTab]);

  // Nothing missing any more: the album closes its list of missing songs.
  useEffect(() => {
    if (!missingReady) return;
    const { shown, toggle } = useMissingTracksStore.getState();
    for (const title of shown) {
      const source = sourceOfAlbum(missingSources, title);
      if (!source || source.missing > 0) continue;
      const busy = Object.values(activeDownloads).some(
        (d) =>
          RUNNING.has(d.status) &&
          matchDownloadToLibraryAlbum(
            d,
            albums,
            missingSources,
            missingReady,
          ) === title,
      );
      if (!busy) toggle(title);
    }
  }, [activeDownloads, albums, missingSources, missingReady]);

  return {
    anyRunningDownloads,
    activeArtistDownloads,
    downloadsByExistingAlbum,
    upgradingBySongId,
    failedArtistDownloads,
    failedByAlbum,
    unmatchedFailedDownloads,
  };
}
