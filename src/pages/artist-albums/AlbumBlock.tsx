import { Fragment, type DragEvent, type MouseEvent } from "react";
import clsx from "clsx";
import { MdWarningAmber } from "react-icons/md";
import styles from "./artist-albums.module.css";
import type { Album, Song } from "@/shared/types.ts";
import type { DownloadProgress } from "@/shared/store/libraryStore.ts";
import type { ContextMenuPosition } from "@/shared/ui/context-menu";
import {
  sourceOfAlbum,
  useMissingTracksStore,
} from "@/features/library/model/missingTracksStore.ts";
import type { TrashItem } from "@/shared/lib/library/trash.ts";
import { torrentStatusMessage } from "@/features/library/model/downloadStatusMessage.ts";
import { CancelDownloadButton } from "@/shared/ui/cancel-download-button/CancelDownloadButton.tsx";
import SongListItem from "@/features/library/ui/song-list-item/SongListItem.tsx";
import MissingTrackRow from "@/features/library/ui/missing-track-row/MissingTrackRow.tsx";
import { DownloadingTrackRow } from "./DownloadingTrackRow.tsx";
import {
  albumHasTrackGaps,
  findTrashItem,
  missingTrackDownloading,
  missingTrackIndex,
  missingTrackPercent,
} from "@/features/library/ui/missing-track-row/missingTrackRow.ts";
import { albumMetaLine } from "./albumMeta.ts";
import { albumHasMultipleDiscs, rowDiscNumber } from "./artistAlbumsDisc.ts";
import {
  extraDownloadingTracksForAlbum,
  findMissingTrackDownload,
} from "./artistAlbumsDownloads.ts";
import type { SongUpgrade } from "./useArtistDownloads.ts";
import type { AlbumView } from "./useAlbumRows.ts";
import { AlbumCover } from "./AlbumCover.tsx";

type MissingSource = NonNullable<ReturnType<typeof sourceOfAlbum>>;

export type AlbumBlockProps = {
  album: Album;
  view: AlbumView;
  orderedIds: number[];
  selectedIds: Set<number>;
  albumDownloads: DownloadProgress[];
  upgradingBySongId: Map<number, SongUpgrade>;
  albumErrors: DownloadProgress[];
  errorsExpanded: boolean;
  onToggleErrors: () => void;
  onDismissError: (id: string) => void;
  missingReady: boolean;
  missingSource: MissingSource | undefined;
  rawMissingCount: number;
  missingShown: boolean;
  onToggleMissing: () => void;
  onFindMissing: () => void;
  trashed: TrashItem[];
  onAlbumContextMenu: (e: MouseEvent) => void;
  onSelectAlbum: (e: MouseEvent) => void;
  onPlayAlbum: () => void;
  onAlbumDragStart: (e: DragEvent) => void;
  onSelectRow: (id: number, e: MouseEvent) => void;
  onPlayRow: (id: number) => void;
  onSongMenu: (song: Song, position: ContextMenuPosition) => void;
  onMissingMenu: (id: number, e: MouseEvent) => boolean;
};

export function AlbumBlock(props: AlbumBlockProps) {
  const {
    album,
    view,
    orderedIds,
    selectedIds,
    albumDownloads,
    upgradingBySongId,
    albumErrors,
    errorsExpanded,
    trashed,
  } = props;
  const { missing, rows } = view;

  // Read the two per-row maps here instead of drilling them through the page.
  const unavailable = useMissingTracksStore((s) => s.unavailable);
  const missingFailures = useMissingTracksStore((s) => s.failures);

  const metaLine = albumMetaLine(album.songs);
  const hasGaps = albumHasTrackGaps(album.songs);
  const hasMultiDiscs = albumHasMultipleDiscs(
    album.songs,
    missing ? missing.tracks : undefined,
  );
  const extraTracks = extraDownloadingTracksForAlbum(
    album.songs,
    missing ? missing.tracks.map((t) => t.title) : [],
    albumDownloads,
  );
  const hasExtraMultiDiscs =
    hasMultiDiscs || new Set(extraTracks.map((t) => t.discNumber)).size >= 2;

  const cancelTaskIds = [
    ...albumDownloads.map((task) => task.id),
    ...album.songs.flatMap((song) => {
      const upgrade = upgradingBySongId.get(song.id);
      return upgrade ? [upgrade.taskId] : [];
    }),
  ];

  let lastDisc = 0; // render-local; the two maps below run in order
  const selectedAt = (i: number) => {
    const r = rows[i];
    return !!r && selectedIds.has(r.id);
  };

  return (
    <section
      className={styles.albumBlock}
      data-album-title={album.title}
      onContextMenu={props.onAlbumContextMenu}
    >
      <div
        className={clsx(styles.albumBlockLeft, styles.albumHeader)}
        onClick={props.onSelectAlbum}
        onDoubleClick={props.onPlayAlbum}
        draggable
        onDragStart={props.onAlbumDragStart}
      >
        <AlbumCover
          url={album.cover_url}
          alt={album.title}
          className={styles.playlistImage}
        />
      </div>
      <div className={styles.albumBlockRight}>
        <div className={styles.albumTitleRow}>
          <h2
            className={clsx(styles.albumTitle, styles.albumHeader, "truncate")}
            onClick={props.onSelectAlbum}
            onDoubleClick={props.onPlayAlbum}
            draggable
            onDragStart={props.onAlbumDragStart}
          >
            {album.title}
          </h2>
          {metaLine && (
            <span className={clsx(styles.albumMeta, "truncate")}>
              {metaLine}
            </span>
          )}
          <span className={styles.albumTransfer}>
            <TransferBadge
              songs={album.songs}
              downloads={albumDownloads}
              upgradingBySongId={upgradingBySongId}
            />
            <CancelDownloadButton taskIds={cancelTaskIds} />
          </span>
          {albumErrors.length > 0 && (
            <button
              type="button"
              className={styles.albumErrorPill}
              aria-expanded={errorsExpanded}
              onClick={props.onToggleErrors}
            >
              ! {albumErrors.length}{" "}
              {albumErrors.length === 1 ? "error" : "errors"} ·{" "}
              {errorsExpanded ? "Hide ▴" : "Details ▾"}
            </button>
          )}
          <MissingSongsButton
            ready={props.missingReady}
            source={props.missingSource}
            rawCount={props.rawMissingCount}
            shown={props.missingShown}
            hasGaps={hasGaps}
            onToggle={props.onToggleMissing}
            onFind={props.onFindMissing}
          />
        </div>

        {albumErrors.length > 0 && errorsExpanded && (
          <div className={styles.albumErrorList} role="alert">
            {albumErrors.map((failed) => (
              <div key={failed.id} className={styles.albumErrorItem}>
                <span className="truncate">
                  {failed.message || "Download failed."}
                </span>
                <button
                  type="button"
                  className={styles.downloadErrorDismiss}
                  onClick={() => props.onDismissError(failed.id)}
                  aria-label="Dismiss error"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}

        <ul className={styles.songs}>
          {rows.map(({ row, id }, i) => {
            const download =
              row.kind === "missing"
                ? albumDownloads.find((task) =>
                    missingTrackDownloading(task, row.track),
                  )
                : undefined;
            const cancelTarget =
              row.kind === "missing"
                ? findMissingTrackDownload(albumDownloads, row.track)
                : undefined;
            const disc = rowDiscNumber(row);
            const showDiscHeader = hasMultiDiscs && disc !== lastDisc;
            if (showDiscHeader) lastDisc = disc;
            const prevRow = rows[i - 1]?.row;
            const nextRow = rows[i + 1]?.row;
            const sameDiscAbove =
              !hasMultiDiscs ||
              Boolean(prevRow && rowDiscNumber(prevRow) === disc);
            const sameDiscBelow =
              !hasMultiDiscs ||
              Boolean(nextRow && rowDiscNumber(nextRow) === disc);

            return (
              <Fragment
                key={
                  row.kind === "song"
                    ? row.song.id
                    : `missing-${row.track.index}-${row.track.url}`
                }
              >
                {showDiscHeader && (
                  <li className={styles.discHeader} role="presentation">
                    <span className={styles.discHeaderTitle}>DISC {disc}</span>
                  </li>
                )}
                {row.kind === "song" ? (
                  <SongListItem
                    selectedAbove={sameDiscAbove && selectedAt(i - 1)}
                    selectedBelow={sameDiscBelow && selectedAt(i + 1)}
                    dragIds={
                      selectedIds.has(row.song.id)
                        ? orderedIds.filter((x) => x > 0 && selectedIds.has(x))
                        : [row.song.id]
                    }
                    song={row.song}
                    onPlay={props.onPlayRow}
                    onSelect={(song, e) => props.onSelectRow(song.id, e)}
                    onOpenMenu={props.onSongMenu}
                    selected={selectedIds.has(row.song.id)}
                    upgradeProgress={upgradingBySongId.get(row.song.id)}
                  />
                ) : (
                  missing && (
                    <MissingTrackRow
                      album={album.title}
                      missing={missing}
                      track={row.track}
                      percent={missingTrackPercent(download, row.track)}
                      downloading={missingTrackDownloading(download, row.track)}
                      downloadTaskId={cancelTarget?.id}
                      downloadTrackIndex={missingTrackIndex(
                        cancelTarget,
                        row.track,
                      )}
                      ghost={row.track.url === ""}
                      unavailable={unavailable.has(row.track.url)}
                      failure={missingFailures[row.track.url]}
                      trashId={
                        findTrashItem(trashed, album.title, row.track)?.id
                      }
                      selected={selectedIds.has(id)}
                      selectedAbove={sameDiscAbove && selectedAt(i - 1)}
                      selectedBelow={sameDiscBelow && selectedAt(i + 1)}
                      onPlay={() => props.onPlayRow(id)}
                      onSelect={(e) => props.onSelectRow(id, e)}
                      onMenu={(e) => props.onMissingMenu(id, e)}
                    />
                  )
                )}
              </Fragment>
            );
          })}
          {extraTracks.map((tr, trIdx) => {
            const showExtraDisc =
              hasExtraMultiDiscs && tr.discNumber !== lastDisc;
            if (showExtraDisc) lastDisc = tr.discNumber;
            return (
              <Fragment
                key={`integrated-dl-${album.title}-${trIdx}-${tr.title}`}
              >
                {showExtraDisc && (
                  <li className={styles.discHeader} role="presentation">
                    <span className={styles.discHeaderTitle}>
                      DISC {tr.discNumber}
                    </span>
                  </li>
                )}
                <DownloadingTrackRow
                  taskId={tr.taskId}
                  trackIndex={tr.trackIndex}
                  title={tr.title}
                  trackNumber={tr.trackNumber}
                  percent={tr.percent}
                  status={tr.status}
                  platform={tr.platform}
                  albumUrl={tr.albumUrl}
                  artistName={tr.artistName}
                  albumTitle={tr.albumTitle}
                  coverUrl={tr.coverUrl}
                  playUrl={tr.url}
                />
              </Fragment>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

/** Torrent status > per-song upgrades > whole-album download progress. */
function TransferBadge({
  songs,
  downloads,
  upgradingBySongId,
}: {
  songs: Song[];
  downloads: DownloadProgress[];
  upgradingBySongId: Map<number, SongUpgrade>;
}) {
  const torrentMessage = downloads
    .map((d) => torrentStatusMessage(d.message))
    .find(Boolean);
  if (torrentMessage) {
    return (
      <span className={styles.albumUpgradingBadge} role="status">
        <span className={styles.albumUpgradingSpinner} aria-hidden="true" />
        <span>{torrentMessage}</span>
      </span>
    );
  }

  const activeSongs = songs
    .map((s) => upgradingBySongId.get(s.id))
    .filter((v) => v !== undefined);
  if (activeSongs.length > 0) {
    const pct = Math.round(
      activeSongs.reduce((acc, s) => acc + s.percent, 0) / activeSongs.length,
    );
    return (
      <span
        className={styles.albumUpgradingBadge}
        title={`Upgrading ${activeSongs.length} track(s)`}
      >
        <span className={styles.albumUpgradingSpinner} aria-hidden="true" />
        <span>Upgrading{pct > 0 ? ` ${pct}%` : "…"}</span>
      </span>
    );
  }

  if (downloads.length > 0) {
    const pct = Math.round(
      downloads.reduce((acc, d) => acc + (d.overallPercent ?? 0), 0) /
        downloads.length,
    );
    return (
      <span
        className={styles.albumUpgradingBadge}
        title="Downloading tracks into this album"
      >
        <span className={styles.albumUpgradingSpinner} aria-hidden="true" />
        <span role="status">{`Downloading ${pct}%`}</span>
      </span>
    );
  }
  return null;
}

function MissingSongsButton({
  ready,
  source,
  rawCount,
  shown,
  hasGaps,
  onToggle,
  onFind,
}: {
  ready: boolean;
  source: MissingSource | undefined;
  rawCount: number;
  shown: boolean;
  hasGaps: boolean;
  onToggle: () => void;
  onFind: () => void;
}) {
  if (source) {
    // songs with no stream are not counted, but still listed: keep the button for them
    if (rawCount === 0 && !shown) return null;
    const noun = (n: number) => `${n} ${n === 1 ? "song" : "songs"}`;
    const label =
      source.missing > 0
        ? `${shown ? "Hide" : "Show"} ${source.missing} missing ${source.missing === 1 ? "song" : "songs"}`
        : shown
          ? "Hide missing songs"
          : `Show ${noun(rawCount)} with no stream`;
    return (
      <button
        type="button"
        className={clsx(
          styles.missingButton,
          styles.missingToggle,
          shown && styles.missingButtonOn,
          source.owned * 2 < source.total && styles.missingMostly,
        )}
        title={label}
        aria-pressed={shown}
        onClick={onToggle}
      >
        <span>{label}</span>
      </button>
    );
  }
  if (!ready || !hasGaps) return null;
  return (
    <button
      type="button"
      className={styles.missingButton}
      title="Some songs may be missing. Find them on the platforms"
      onClick={onFind}
    >
      <MdWarningAmber size={16} />
    </button>
  );
}
