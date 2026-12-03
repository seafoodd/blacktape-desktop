import { Fragment, type MouseEvent } from "react";
import clsx from "clsx";
import styles from "./artist-albums.module.css";
import type { DownloadProgress } from "@/shared/store/libraryStore.ts";
import { torrentStatusMessage } from "@/features/library/model/downloadStatusMessage.ts";
import { decodeHtmlEntities } from "@/shared/lib/ui/html.ts";
import { CancelDownloadButton } from "@/shared/ui/cancel-download-button/CancelDownloadButton.tsx";
import { DownloadingTrackRow } from "./DownloadingTrackRow.tsx";
import { downloadingAlbumMetaLine } from "./artistAlbumsDownloads.ts";
import { AlbumCover } from "./AlbumCover.tsx";

export function DownloadingAlbumBlock({
  download,
  onContextMenu,
}: {
  download: DownloadProgress;
  onContextMenu: (e: MouseEvent) => void;
}) {
  const metaLine = downloadingAlbumMetaLine(download);
  const tracks = download.tracks ?? [];
  const hasMultiDiscs = new Set(tracks.map((t) => t.discNumber ?? 1)).size >= 2;
  let lastDisc = 0; // render-local, sequential map below — same as before

  return (
    <section
      className={styles.albumBlock}
      data-album-title={download.albumTitle}
      onContextMenu={onContextMenu}
    >
      <div className={styles.albumBlockLeft}>
        <AlbumCover
          url={download.coverUrl}
          alt={download.albumTitle}
          className={styles.playlistImage}
        />
      </div>
      <div className={styles.albumBlockRight}>
        <div className={styles.albumTitleRow}>
          <h2 className={clsx(styles.albumTitle, "truncate")}>
            {decodeHtmlEntities(download.albumTitle)}
          </h2>
          {metaLine && (
            <span className={clsx(styles.albumMeta, "truncate")}>
              {metaLine}
            </span>
          )}
          <span className={styles.albumTransfer}>
            <span
              className={styles.albumUpgradingBadge}
              title="Downloading album"
            >
              <span
                className={styles.albumUpgradingSpinner}
                aria-hidden="true"
              />
              <span role="status">
                {torrentStatusMessage(download.message) ??
                  `Downloading ${download.overallPercent}%`}
              </span>
            </span>
            <CancelDownloadButton taskId={download.id} />
          </span>
        </div>
        <ul className={styles.songs}>
          {tracks.length > 0 ? (
            tracks.map((track, trackIdx) => {
              const disc = track.discNumber ?? 1;
              const showDiscHeader = hasMultiDiscs && disc !== lastDisc;
              if (showDiscHeader) lastDisc = disc;
              const trackUrl = track.url ?? download.trackUrls?.[trackIdx];
              return (
                <Fragment key={`dl-track-${trackIdx}-${track.title}`}>
                  {showDiscHeader && (
                    <li className={styles.discHeader} role="presentation">
                      <span className={styles.discHeaderTitle}>
                        DISC {disc}
                      </span>
                    </li>
                  )}
                  <DownloadingTrackRow
                    taskId={download.id}
                    trackIndex={trackIdx}
                    title={track.title}
                    trackNumber={track.trackNumber || trackIdx + 1}
                    percent={track.percent}
                    status={track.status}
                    platform={download.platform}
                    albumUrl={download.url}
                    artistName={download.artistName}
                    albumTitle={download.albumTitle}
                    coverUrl={download.coverUrl}
                    playUrl={trackUrl}
                  />
                </Fragment>
              );
            })
          ) : (
            <li className={clsx(styles.song, styles.downloadingSong)}>
              <div className={styles.songLeft}>
                <div className={styles.songTrackNumber}>01</div>
                <div className={clsx(styles.songTitle, "truncate")}>
                  {download.message || "Preparing download..."}
                </div>
              </div>
              <div className={styles.songRight}>
                <div className={styles.trackPercentage}>
                  <span className={styles.percentPending}>
                    {download.overallPercent}%
                  </span>
                </div>
              </div>
            </li>
          )}
        </ul>
      </div>
    </section>
  );
}
