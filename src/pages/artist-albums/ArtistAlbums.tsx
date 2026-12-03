import { useEffect, useRef, useState, type MouseEvent } from "react";
import clsx from "clsx";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import styles from "./artist-albums.module.css";
import { OverlayScroller } from "@/shared/ui/overlay-scroller/OverlayScroller.tsx";

import { useDownloadStore } from "@/shared/store/downloadStore.ts";
import {
  ItemType,
  useLibraryStore,
  type DownloadProgress,
} from "@/shared/store/libraryStore.ts";
import { useAudioStore } from "@/shared/store/audioStore.ts";
import { useModalStore } from "@/shared/store/modalStore.ts";
import type { Album, Song } from "@/shared/types.ts";
import { getArtistAlbums } from "@/shared/lib/audio.ts";
import { decodeHtmlEntities } from "@/shared/lib/ui/html.ts";
import {
  ContextMenu,
  type ContextMenuPosition,
  type MenuItemOption,
} from "@/shared/ui/context-menu";
import {
  EMPTY_SELECTION,
  nextSelection,
  pruneSelection,
  selectGroup,
  selectionForContextMenu,
  type SelectionState,
} from "@/shared/lib/ui/selection.ts";
import { useSongContextMenu } from "@/shared/hooks/useSongContextMenu.tsx";
import { SONG_DRAG_MIME, encodeSongDrag } from "@/shared/lib/ui/dragSongs.ts";
import { setDragGhost } from "./dragGhost.ts";
import { openQualityMenu } from "@/features/download-quality/ui/QualityModal.tsx";
import {
  listTrash,
  TRASH_CHANGED_EVENT,
  type TrashItem,
} from "@/shared/lib/library/trash.ts";
import { getMissingTracks } from "@/shared/lib/library/libraryIndex.ts";
import {
  missingDownloadParams,
  playableMissingTracks,
  sourceOfAlbum,
  useMissingTracksStore,
  withoutUnavailable,
} from "@/features/library/model/missingTracksStore.ts";
import { missingAlbumMenuItems } from "@/features/library/ui/missing-track-row/missingTrackRow.ts";
import { EmptyLibraryHub } from "@/features/library/ui/EmptyLibraryHub.tsx";
import { shouldShowEmptyHub } from "@/features/library/ui/emptyLibraryHubHelper.ts";
import { AddToPlaylistModal } from "@/features/library/ui/playlists/AddToPlaylistModal.tsx";
import CancelDownloadModal from "@/features/library/ui/CancelDownloadModal.tsx";
import DeleteSongModal from "@/features/library/ui/DeleteSongModal.tsx";
import ChooseVersionModal from "@/features/library/ui/ChooseVersionModal.tsx";
import EditAlbumModal from "@/features/library/ui/EditAlbumModal.tsx";
import {
  groupMissingSelection,
  libraryAlbumRenderKey,
  normalizeAlbumTitle,
  prepareAlbumDeletion,
  unifiedAlbumKey,
} from "./artistAlbumsDownloads.ts";
import {
  albumPicks,
  picksOf,
  playFromRow,
  playPicks,
  queuePicks,
  songPicks,
  useAlbumRows,
} from "./useAlbumRows.ts";
import { useArtistDownloads } from "./useArtistDownloads.ts";
import { AlbumBlock } from "./AlbumBlock.tsx";
import { DownloadingAlbumBlock } from "./DownloadingAlbumBlock.tsx";

const NO_DOWNLOADS: DownloadProgress[] = [];

/** Shared "Re-download / Upgrade" flow for a set of library songs (was duplicated 3×). */
function openSongsUpgrade(
  songs: Song[],
  artist: string | null,
  batchLabel: string,
) {
  if (songs.length === 0) return;
  const ids = songs.map((s) => s.id);
  const single = songs.length === 1 ? songs[0] : null;
  const url = single
    ? `resolve:song:${single.id}`
    : `resolve:batch:${ids.join(",")}`;
  const trackUrls = songs.map((s) => `resolve:song:${s.id}`);

  openQualityMenu(
    {
      platform: "youtube",
      downloadType: ItemType.Album,
      url,
      artistName: artist ?? "",
      title: batchLabel,
      trackUrls,
    },
    {
      start: (format, overrides) => {
        void useDownloadStore.getState().startDownload({
          platform: "youtube",
          downloadType: single ? ItemType.Track : ItemType.Album,
          url,
          artistName: artist || songs[0]?.album_artist || "",
          title: single ? single.title : batchLabel,
          coverUrl: songs[0]?.cover_url ?? undefined,
          trackUrls: single ? undefined : trackUrls,
          replaceSongId: single?.id,
          placement: single
            ? {
                album: single.album,
                album_artist: single.album_artist,
                title: single.title,
                track_number: single.track_number ?? null,
              }
            : undefined,
          format,
          overrides,
        });
      },
    },
  );
}

function openAlbumUpgrade(album: Album, artist: string) {
  const url = `resolve:album:${encodeURIComponent(artist)}::${encodeURIComponent(album.title)}`;
  const trackUrls = album.songs.map((s) => `resolve:song:${s.id}`);
  openQualityMenu(
    {
      platform: "youtube",
      downloadType: ItemType.Album,
      url,
      artistName: artist,
      title: album.title,
      trackUrls,
    },
    {
      start: (format, overrides) => {
        void useDownloadStore.getState().startDownload({
          platform: "youtube",
          downloadType: ItemType.Album,
          url,
          artistName: artist,
          title: album.title,
          coverUrl: album.songs[0]?.cover_url ?? undefined,
          trackUrls,
          format,
          overrides,
        });
      },
    },
  );
}

function useTrashItems(): TrashItem[] {
  const [trashed, setTrashed] = useState<TrashItem[]>([]);
  useEffect(() => {
    let alive = true;
    const load = () =>
      void listTrash()
        .then((items) => alive && setTrashed(items))
        .catch(() => {});
    load();
    const unlisten = listen(TRASH_CHANGED_EVENT, load);
    return () => {
      alive = false;
      void unlisten.then((fn) => fn());
    };
  }, []);
  return trashed;
}

const ArtistAlbums = () => {
  // Granular selectors: the page no longer re-renders on audio position ticks,
  // modal state, or unrelated library/download fields.
  const cancelDownload = useDownloadStore((s) => s.cancelDownload);
  const dismissDownload = useDownloadStore((s) => s.dismissDownload);
  const selectedTab = useLibraryStore((s) => s.selectedTab);
  const tabCount = useLibraryStore((s) => s.tabs.length);
  const albums = useLibraryStore((s) => s.albums);
  const artistAlbumsStatus = useLibraryStore((s) => s.artistAlbumsStatus);
  const refreshAlbums = useLibraryStore((s) => s.refreshAlbums);
  const scrollToAlbum = useLibraryStore((s) => s.scrollToAlbum);
  const setScrollToAlbum = useLibraryStore((s) => s.setScrollToAlbum);
  const startPlayback = useAudioStore((s) => s.startPlayback);
  const openModal = useModalStore((s) => s.openModal);

  const missingArtist = useMissingTracksStore((s) => s.artist);
  const missingSources = useMissingTracksStore((s) => s.sources);
  const missingShown = useMissingTracksStore((s) => s.shown);
  const missingTracks = useMissingTracksStore((s) => s.tracks);
  const pendingUrls = useMissingTracksStore((s) => s.pendingUrls);
  const unavailable = useMissingTracksStore((s) => s.unavailable);
  const downloadMissingMany = useMissingTracksStore((s) => s.downloadMany);
  const loadMissingSources = useMissingTracksStore((s) => s.loadSources);
  const toggleMissing = useMissingTracksStore((s) => s.toggle);
  const unlinkMissing = useMissingTracksStore((s) => s.unlink);
  const downloadMissing = useMissingTracksStore((s) => s.downloadMissing);

  // The store describes one artist at a time: until it switched to the selected one, show none of its data.
  const missingReady = missingArtist === selectedTab;
  const trashed = useTrashItems();
  const containerRef = useRef<HTMLElement | null>(null);

  const sourceOf = (title: string) => {
    const source = missingReady
      ? sourceOfAlbum(missingSources, title)
      : undefined;
    return source
      ? withoutUnavailable(source, missingTracks[title], unavailable)
      : undefined;
  };
  const isMissingShown = (title: string) =>
    missingReady && missingShown.has(title);

  // Sources follow the library: a download or delete changes the albums list, which re-reads them.
  useEffect(() => {
    if (selectedTab) void loadMissingSources(selectedTab);
  }, [selectedTab, albums, loadMissingSources]);

  const model = useAlbumRows({
    albums,
    missingReady,
    missingShown,
    missingTracks,
  });
  const downloads = useArtistDownloads({
    selectedTab,
    albums,
    missingSources,
    missingReady,
  });

  /* ---------- selection ---------- */

  const [selection, setSelection] = useState<SelectionState>(EMPTY_SELECTION);
  const [menu, setMenu] = useState<{
    position: ContextMenuPosition;
    items: MenuItemOption[];
  } | null>(null);
  const [expandedErrorAlbums, setExpandedErrorAlbums] = useState<
    Record<string, boolean>
  >({});

  // Keep only rows that still exist (after delete, refresh or switching artist).
  useEffect(() => {
    setSelection((prev) => pruneSelection(prev, model.orderedIds));
  }, [model.orderedIds]);

  // Switching artist clears the selection immediately (was: one stale frame).
  useEffect(() => {
    setSelection(EMPTY_SELECTION);
  }, [selectedTab]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !useModalStore.getState().isOpen)
        setSelection(EMPTY_SELECTION);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleSelectRow = (id: number, e: MouseEvent) => {
    setSelection((prev) =>
      nextSelection(prev, model.orderedIds, id, {
        ctrl: e.ctrlKey || e.metaKey,
        shift: e.shiftKey,
      }),
    );
  };

  /** Click on an album's cover or title selects all its rows (Ctrl/Cmd adds). */
  const handleSelectAlbum = (album: Album, e: MouseEvent) => {
    e.stopPropagation(); // the page background would clear the selection
    const ids =
      model.viewByAlbum.get(album)?.rows.map((r) => r.id) ??
      album.songs.map((s) => s.id);
    setSelection((prev) => selectGroup(prev, ids, e.ctrlKey || e.metaKey));
  };

  /* ---------- playback ---------- */

  const handlePlaySong = (songId: number) => {
    const index = model.allSongs.findIndex((s) => s.id === songId);
    if (index === -1) return;
    startPlayback(
      model.allSongs.map((s) => s.id),
      index,
      "library",
    ).catch((e) => console.error("startPlayback error: ", e));
  };

  /** With missing songs shown the queue goes through them, otherwise it is the songs. */
  const handlePlayRow = (id: number) => {
    if (model.missingById.size > 0) void playFromRow(model, id);
    else handlePlaySong(id);
  };

  /** Double click on an album's cover or title plays the album. */
  const handlePlayAlbum = (album: Album) => {
    if (model.viewByAlbum.get(album)?.missing) {
      void playPicks(albumPicks(model, album));
      return;
    }
    const ids = album.songs.map((s) => s.id);
    if (ids.length === 0) return;
    startPlayback(ids, 0, "library").catch((e) =>
      console.error("Play Album error: ", e),
    );
  };

  /** Dragging an album's cover or title carries its downloaded tracks. */
  const handleAlbumDragStart = (album: Album, e: React.DragEvent) => {
    const ids = album.songs.map((s) => s.id);
    e.dataTransfer.setData(SONG_DRAG_MIME, encodeSongDrag(ids));
    e.dataTransfer.effectAllowed = "copy";
    setDragGhost(
      e,
      album.title,
      `${ids.length} ${ids.length === 1 ? "track" : "tracks"} · Drop to add`,
    );
  };

  /* ---------- context menus ---------- */

  const { getContextMenuItems } = useSongContextMenu({
    onPlay: (song) => handlePlayRow(song.id),
    playbackContext: "library",
    allowDelete: true,
  });

  const openMenu = (e: MouseEvent, items: MenuItemOption[]) => {
    e.preventDefault();
    e.stopPropagation();
    setMenu({ position: { x: e.clientX, y: e.clientY }, items });
  };

  /** Menu for several selected (downloaded) songs. */
  const multiSongMenuItems = (songs: Song[]): MenuItemOption[] => {
    const ids = songs.map((s) => s.id);
    const label = `${songs.length} tracks`;
    return [
      {
        label: `Play ${label}`,
        action: () => {
          startPlayback(ids, 0, "library").catch((e) =>
            console.error("Play selection error: ", e),
          );
        },
      },
      {
        label: "Play Next",
        action: () => void queuePicks(songPicks(songs), true),
      },
      {
        label: "Add to Queue",
        action: () => void queuePicks(songPicks(songs), false),
      },
      { separator: true, label: "" },
      {
        label: "Add to Playlist...",
        action: () => openModal(<AddToPlaylistModal songIds={ids} />),
      },
      {
        label: `Re-download / Upgrade ${label}…`,
        action: () => openSongsUpgrade(songs, selectedTab, label),
      },
      { separator: true, label: "" },
      {
        label: `Delete ${label}...`,
        danger: true,
        action: () => openModal(<DeleteSongModal songs={songs} />),
      },
    ];
  };

  /**
   * Menu for a selection that contains missing songs. Play / Play Next / Add to Queue
   * take the selected rows in list order (downloaded from the library, missing streamed).
   * Download touches only missing rows; playlist / upgrade / delete only downloaded ones.
   */
  const mixedMenuItems = (state: SelectionState): MenuItemOption[] => {
    const picks = picksOf(model, (id) => state.selected.has(id));
    const songs = picks.flatMap((p) => (p.kind === "song" ? [p.song] : []));
    const missing = picks.flatMap((p) => (p.kind === "missing" ? [p] : []));
    const groups = [
      ...groupMissingSelection(
        missing,
        (url) => !pendingUrls.has(url) && !unavailable.has(url),
      ),
    ];
    const downloadableCount = groups.reduce(
      (count, [, tracks]) => count + tracks.length,
      0,
    );

    const items: MenuItemOption[] = [
      { label: "Play", action: () => void playPicks(picks) },
    ];
    if (downloadableCount > 0) {
      const label = `Download ${downloadableCount} missing song${downloadableCount === 1 ? "" : "s"}`;
      const chooseAlbumQuality = (position: number) => {
        const group = groups[position];
        if (!group) return;
        const [album, selection] = group;
        const tracks = selection.map(({ track }) => track);
        const urls = tracks.map((track) => track.url);
        openQualityMenu(missingDownloadParams(selection[0].missing, urls), {
          scopeTracks: tracks,
          displayTitle:
            groups.length > 1
              ? `${album} · Album ${position + 1} of ${groups.length}`
              : undefined,
          start: (format, overrides) => {
            void downloadMissing(
              album,
              format,
              overrides,
              urls,
              tracks.map((track) => track.index),
            );
            chooseAlbumQuality(position + 1);
          },
        });
      };
      items.push(
        {
          label,
          action: () => {
            for (const [album, selection] of groups)
              void downloadMissingMany(
                album,
                selection.map(({ track }) => track),
              );
          },
        },
        { label: `${label} as…`, action: () => chooseAlbumQuality(0) },
      );
    }
    items.push(
      { label: "Play Next", action: () => void queuePicks(picks, true) },
      { label: "Add to Queue", action: () => void queuePicks(picks, false) },
    );
    if (songs.length > 0) {
      const ids = songs.map((s) => s.id);
      const noun = `${songs.length} downloaded track${songs.length === 1 ? "" : "s"}`;
      items.push(
        { separator: true, label: "" },
        {
          label: "Add to Playlist...",
          action: () => openModal(<AddToPlaylistModal songIds={ids} />),
        },
        {
          label: `Re-download / Upgrade ${noun}…`,
          action: () => openSongsUpgrade(songs, selectedTab, noun),
        },
        { separator: true, label: "" },
        {
          label: `Delete ${noun}...`,
          danger: true,
          action: () => openModal(<DeleteSongModal songs={songs} />),
        },
      );
    }
    return items;
  };

  const handleOpenSongMenu = (song: Song, position: ContextMenuPosition) => {
    const next = selectionForContextMenu(selection, song.id);
    setSelection(next);
    const selectedSongs = model.allSongs.filter((s) => next.selected.has(s.id));
    const hasMissing = [...next.selected].some((id) =>
      model.missingById.has(id),
    );
    setMenu({
      position,
      items: hasMissing
        ? mixedMenuItems(next)
        : selectedSongs.length > 1
          ? multiSongMenuItems(selectedSongs)
          : getContextMenuItems(song),
    });
  };

  /** Right click on a missing row: multi-selection gets the combined menu,
   *  a single row keeps its own remote menu (return false). */
  const handleMissingMenu = (id: number, e: MouseEvent): boolean => {
    const next = selectionForContextMenu(selection, id);
    setSelection(next);
    if (next.selected.size < 2) return false;
    e.preventDefault();
    e.stopPropagation();
    setMenu({
      position: { x: e.clientX, y: e.clientY },
      items: mixedMenuItems(next),
    });
    return true;
  };

  const albumMenuItems = (album: Album): MenuItemOption[] => {
    const ids = album.songs.map((s) => s.id);
    const view = model.viewByAlbum.get(album);
    return [
      { label: "Play Album", action: () => handlePlayAlbum(album) },
      {
        label: "Add Album to Queue",
        action: () =>
          void queuePicks(
            view?.missing ? albumPicks(model, album) : songPicks(album.songs),
            false,
          ),
      },
      {
        label: "Add Album to Playlist...",
        action: () => openModal(<AddToPlaylistModal songIds={ids} />),
      },
      ...(album.songs.length > 0
        ? [
            {
              label: "Re-download / Upgrade album…",
              action: () =>
                openAlbumUpgrade(album, selectedTab ?? album.album_artist),
            },
          ]
        : []),
      ...missingAlbumMenuItems(
        sourceOf(album.title),
        isMissingShown(album.title),
        {
          toggle: () => toggleMissing(album.title),
          download: () => void downloadMissing(album.title),
          downloadAs: async () => {
            if (!selectedTab) return;
            const missing = await getMissingTracks(
              selectedTab,
              album.title,
            ).catch(() => null);
            if (!missing) return;
            const { unavailable, pendingUrls } =
              useMissingTracksStore.getState();
            const tracks = playableMissingTracks(missing).filter(
              (track) =>
                !unavailable.has(track.url) && !pendingUrls.has(track.url),
            );
            const urls = tracks.map((track) => track.url);
            if (urls.length === 0) return;
            openQualityMenu(missingDownloadParams(missing, urls), {
              scopeTracks: tracks,
              start: (format, overrides) =>
                void downloadMissing(
                  album.title,
                  format,
                  overrides,
                  urls,
                  tracks.map((track) => track.index),
                ),
            });
          },
          find: () =>
            openModal(
              <ChooseVersionModal
                albumArtist={selectedTab}
                album={album.title}
              />,
            ),
          unlink: () => void unlinkMissing(selectedTab, album.title),
        },
      ),
      { separator: true, label: "" },
      {
        label: "Edit Album...",
        action: () => openModal(<EditAlbumModal album={album} />),
      },
      {
        label: "Show Album in Explorer",
        action: () => {
          if (album.songs[0]) {
            revealItemInDir(album.songs[0].path).catch((e) =>
              console.error("revealItemInDir error: ", e),
            );
          }
        },
      },
      { separator: true, label: "" },
      {
        label: "Delete Album...",
        danger: true,
        action: () =>
          openModal(
            <DeleteSongModal
              songs={album.songs}
              albumTitle={album.title}
              beforeDelete={() =>
                prepareAlbumDeletion(
                  album,
                  selectedTab ?? album.songs[0]?.album_artist ?? "",
                  Object.values(useDownloadStore.getState().activeDownloads),
                  missingSources[album.title]?.source_url,
                  (taskId) => invoke("cancel_download", { taskId }),
                  getArtistAlbums,
                )
              }
            />,
          ),
      },
    ];
  };

  /* ---------- scroll-to-album ---------- */

  // Scroll smoothly to a requested album (e.g. clicking album name in PlayerControls).
  useEffect(() => {
    if (!scrollToAlbum || !containerRef.current) return;
    const target = scrollToAlbum.trim().toLowerCase();
    if (!target) {
      setScrollToAlbum(null);
      return;
    }
    const sections =
      containerRef.current.querySelectorAll<HTMLElement>("[data-album-title]");
    const match = Array.from(sections).find(
      (el) => (el.dataset.albumTitle ?? "").trim().toLowerCase() === target,
    );
    if (match) {
      match.scrollIntoView({ behavior: "smooth", block: "center" });
      setScrollToAlbum(null);
    }
  }, [scrollToAlbum, albums, selectedTab, setScrollToAlbum]);

  /* ---------- render ---------- */

  if (
    shouldShowEmptyHub(
      tabCount,
      albums.length,
      selectedTab,
      downloads.anyRunningDownloads,
    )
  ) {
    return <EmptyLibraryHub />;
  }

  if (!selectedTab) {
    return (
      <div className={styles.container}>
        <div className={styles.selectArtistPrompt}>
          <h2>Select an artist</h2>
          <p>Choose an artist from your library to view their music.</p>
        </div>
      </div>
    );
  }

  const hasArtistContent =
    albums.length > 0 ||
    downloads.activeArtistDownloads.length > 0 ||
    downloads.failedArtistDownloads.length > 0;

  // Stable keys shared with library blocks so track 1 saving does not remount the card.
  const seenAlbumKeys = new Set(
    albums.map((a) => unifiedAlbumKey(selectedTab, a.title)),
  );
  const downloadingBlocks = downloads.activeArtistDownloads.map((download) => {
    const baseKey = unifiedAlbumKey(selectedTab, download.albumTitle);
    const key = seenAlbumKeys.has(baseKey)
      ? `${baseKey}::${download.id}`
      : baseKey;
    seenAlbumKeys.add(baseKey);
    return { download, key };
  });

  return (
    <OverlayScroller
      viewportRef={(element) => {
        containerRef.current = element;
      }}
      className={styles.container}
      label="Artist albums"
      onClick={(e) => {
        // A click outside the song rows clears the selection.
        if (
          !(e.target instanceof Element) ||
          !e.target.closest("[data-song-row]")
        ) {
          setSelection(EMPTY_SELECTION);
        }
      }}
    >
      <h1 className={clsx(styles.artistName, "truncate")}>{selectedTab}</h1>

      {artistAlbumsStatus === "loading" && !hasArtistContent && (
        <div key={selectedTab} role="status">
          <span className="sr-only">Loading albums…</span>
          <div
            className={clsx(styles.albumBlock, styles.albumSkeleton)}
            aria-hidden="true"
          >
            <div className={styles.albumBlockLeft}>
              <div className={styles.albumCover} />
            </div>
            <div className={styles.albumBlockRight}>
              <span className={styles.skeletonTitle} />
              <div className={styles.skeletonTracks}>
                <span />
                <span />
                <span />
                <span />
              </div>
            </div>
          </div>
        </div>
      )}

      {artistAlbumsStatus === "error" && (
        <div className={styles.downloadErrorBanner}>
          <span role="alert">Couldn’t load albums.</span>
          <button
            type="button"
            className={styles.errorBannerAction}
            onClick={() => void refreshAlbums()}
          >
            Retry
          </button>
        </div>
      )}

      {artistAlbumsStatus === "ready" && !hasArtistContent && (
        <div className={styles.selectArtistPrompt}>
          <h2>No albums found</h2>
          <p>
            This artist has no albums in your library, or their music is still
            being scanned.
          </p>
        </div>
      )}

      {downloads.unmatchedFailedDownloads.map((failed) => (
        <div
          key={failed.id}
          className={styles.downloadErrorBanner}
          role="alert"
        >
          <span>
            <strong>
              {decodeHtmlEntities(failed.albumTitle || "Download")}:
            </strong>{" "}
            {failed.message || "Download failed."}
          </span>
          <button
            type="button"
            className={styles.errorBannerAction}
            onClick={() => dismissDownload(failed.id)}
            aria-label="Dismiss error"
          >
            Dismiss
          </button>
        </div>
      ))}

      <div className={styles.albums}>
        {downloadingBlocks.map(({ download, key }) => (
          <DownloadingAlbumBlock
            key={key}
            download={download}
            onContextMenu={(e) =>
              openMenu(e, [
                {
                  label: "Cancel Download",
                  danger: true,
                  action: () =>
                    openModal(
                      <CancelDownloadModal
                        title={decodeHtmlEntities(download.albumTitle)}
                        artist={download.artistName}
                        onConfirm={() => cancelDownload(download.id)}
                      />,
                    ),
                },
              ])
            }
          />
        ))}

        {albums.map((album, index) => {
          const errKey = normalizeAlbumTitle(album.title);
          return (
            <AlbumBlock
              // Stable unified key matches downloading blocks (seamless track-1 transition).
              key={libraryAlbumRenderKey(album)}
              album={album}
              view={model.views[index]}
              orderedIds={model.orderedIds}
              selectedIds={selection.selected}
              albumDownloads={
                downloads.downloadsByExistingAlbum.get(album.title) ??
                NO_DOWNLOADS
              }
              upgradingBySongId={downloads.upgradingBySongId}
              albumErrors={downloads.failedByAlbum.get(errKey) ?? NO_DOWNLOADS}
              errorsExpanded={Boolean(expandedErrorAlbums[errKey])}
              onToggleErrors={() =>
                setExpandedErrorAlbums((prev) => ({
                  ...prev,
                  [errKey]: !prev[errKey],
                }))
              }
              onDismissError={dismissDownload}
              missingReady={missingReady}
              missingSource={sourceOf(album.title)}
              rawMissingCount={
                sourceOfAlbum(missingSources, album.title)?.missing ?? 0
              }
              missingShown={isMissingShown(album.title)}
              onToggleMissing={() => toggleMissing(album.title)}
              onFindMissing={() =>
                openModal(
                  <ChooseVersionModal
                    albumArtist={selectedTab}
                    album={album.title}
                  />,
                )
              }
              trashed={trashed}
              onAlbumContextMenu={(e) => openMenu(e, albumMenuItems(album))}
              onSelectAlbum={(e) => handleSelectAlbum(album, e)}
              onPlayAlbum={() => handlePlayAlbum(album)}
              onAlbumDragStart={(e) => handleAlbumDragStart(album, e)}
              onSelectRow={handleSelectRow}
              onPlayRow={handlePlayRow}
              onSongMenu={handleOpenSongMenu}
              onMissingMenu={handleMissingMenu}
            />
          );
        })}
      </div>

      {menu && (
        <ContextMenu
          position={menu.position}
          items={menu.items}
          onClose={() => setMenu(null)}
        />
      )}
    </OverlayScroller>
  );
};

export default ArtistAlbums;
