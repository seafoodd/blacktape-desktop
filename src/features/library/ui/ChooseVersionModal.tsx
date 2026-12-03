import { coverSrc } from "@/shared/lib/remote/cover";
import { useMemo, useState } from "react";
import { useModalStore } from "@/shared/store/modalStore.ts";
import { type AlbumCandidate } from "@/shared/lib/library/libraryIndex.ts";
import { explainFailure } from "@/features/library/model/downloadFailure.ts";
import { sameUrl } from "@/shared/lib/remote/urlKey.ts";
import FindAlternativeModal from "@/features/library/ui/FindAlternativeModal.tsx";
import {
  sourceOfAlbum,
  useMissingTracksStore,
} from "@/features/library/model/missingTracksStore.ts";
import { ExpectedQualityBadge } from "@/features/download-quality/ui/ExpectedQualityBadge.tsx";
import { candidateMeta } from "@/features/library/ui/missing-track-row/missingTrackRow.ts";
import { useAlbumLinking } from "@/features/library/model/useAlbumLinking.ts";
import {
  formatEditionSubtext,
  partitionEditions,
} from "@/shared/lib/remote/albumPreview.ts";
import styles from "./album-source-modal.module.css";
import { recommendAlbumVersion } from "@/features/library/model/recommendAlbumVersion.ts";

interface ChooseVersionModalProps {
  albumArtist: string;
  /** Title of the library album. */
  album: string;
  /** Page url of the album that is linked now: left out of the list (a change of link needs another one). */
  excludeUrl?: string;
  /** A song of the album has no stream on the linked platform: the text says so and offers to find just that song. */
  failedSong?: {
    artist: string;
    title: string;
    platform: string;
    trackNumber: number | null;
    /** The error of the failed download; unknown for a song marked earlier as having no stream. */
    message?: string;
    retry?: () => void;
  };
}

/** Looks for the platform album of a library album that has no stored source and links the one the user picks. */
const ChooseVersionModal = ({
  albumArtist,
  album,
  excludeUrl,
  failedSong,
}: ChooseVersionModalProps) => {
  const closeModal = useModalStore((state) => state.closeModal);
  const openModal = useModalStore((state) => state.openModal);
  const flow = useAlbumLinking(albumArtist, album);
  const { linking, error } = flow;
  const candidates = useMemo(
    () =>
      flow.candidates?.filter(
        (c) => !excludeUrl || !sameUrl(c.url, excludeUrl),
      ) ?? null,
    [flow.candidates, excludeUrl],
  );

  const recommended = useMemo(
    () => recommendAlbumVersion(candidates ?? [], album, albumArtist),
    [candidates, album, albumArtist],
  );
  const [showAllEditions, setShowAllEditions] = useState(false);
  const selectedId = flow.selected?.url.replace(/^canonical:/, "");
  const { visibleMb, hiddenMbCount } = partitionEditions(
    flow.editions,
    selectedId,
    showAllEditions,
  );
  // the platform album the library album is linked to now (Change linked album)
  const linked = useMissingTracksStore((s) => sourceOfAlbum(s.sources, album));

  const explained = failedSong
    ? explainFailure(
        failedSong.message ?? "no output file",
        failedSong.platform,
      )
    : null;

  const handlePick = (candidate: AlbumCandidate) => {
    setShowAllEditions(false);
    void flow.inspect(candidate);
  };

  if (flow.selected) {
    const selected = flow.selected;
    const isCanonical = selected.url.startsWith("canonical:");
    const edition = flow.editions.find((item) => item.id === selectedId);
    const cover = flow.preview?.coverUrl ?? selected.cover_url;
    const discs = flow.preview?.discs ?? [];
    const trackCount = discs.reduce(
      (count, disc) => count + disc.tracks.length,
      0,
    );

    return (
      <div className={styles.container}>
        <button
          type="button"
          className={styles.backButton}
          disabled={linking}
          onClick={flow.back}
        >
          ← Back to results
        </button>
        <h2 className={styles.title}>
          {isCanonical ? "Choose edition" : "Preview version"}
        </h2>
        <div className={styles.selection}>
          {visibleMb.length > 0 && (
            <label>
              Edition
              <select
                disabled={linking || flow.busy}
                value={selectedId}
                onChange={(event) => {
                  void flow.inspect(
                    { ...selected, url: `canonical:${event.target.value}` },
                    false,
                  );
                }}
              >
                {visibleMb.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.edition_label} · {formatEditionSubtext(option)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {edition && (
            <span className={styles.meta}>
              {edition.disc_count} {edition.disc_count === 1 ? "disc" : "discs"}
            </span>
          )}
          {(hiddenMbCount > 0 || showAllEditions) && (
            <button
              type="button"
              className={styles.backButton}
              disabled={linking}
              onClick={() => setShowAllEditions(!showAllEditions)}
            >
              {showAllEditions
                ? "Show fewer releases"
                : `Show all releases (+${hiddenMbCount})`}
            </button>
          )}
        </div>
        <div className={styles.albumSummary}>
          {cover ? (
            <img
              className={styles.previewCover}
              src={coverSrc(cover, 128)}
              alt=""
            />
          ) : (
            <div className={styles.previewCover} />
          )}
          <div className={styles.info}>
            <strong className={styles.name}>
              {flow.preview?.title ?? selected.title}
            </strong>
            <span className={styles.meta}>{selected.artist}</span>
            <span className={styles.meta}>
              {selected.url.startsWith("canonical:")
                ? "MusicBrainz"
                : candidateMeta(selected)}
              {flow.preview &&
                ` · ${trackCount} ${trackCount === 1 ? "track" : "tracks"}`}
            </span>
          </div>
        </div>
        {flow.busy && <span role="status">Loading edition…</span>}
        {error && (
          <span className={styles.error} role="alert">
            {error}
          </span>
        )}
        {flow.editionWarning && (
          <span className={styles.error} role="status">
            {flow.editionWarning}
          </span>
        )}
        {flow.preview && (
          <div
            className={styles.tracklist}
            tabIndex={0}
            role="region"
            aria-label="Edition tracks"
          >
            {discs.map((disc) => (
              <section key={disc.number}>
                <h3 className={styles.discHeading}>
                  Disc {disc.number}
                  {disc.title && ` · ${disc.title}`}
                </h3>
                <ol className={styles.discTracks}>
                  {disc.tracks.map((track, index) => (
                    <li key={index} className={styles.trackRow}>
                      <span>{track.track_number ?? index + 1}</span>
                      <span>{track.title}</span>
                    </li>
                  ))}
                </ol>
              </section>
            ))}
          </div>
        )}
        <p className={styles.linkNote}>
          Existing tracks remain unchanged. No audio will be downloaded.
        </p>
        <div className={styles.buttons}>
          {((error && !flow.preview) || flow.editionWarning) && (
            <button
              type="button"
              className={styles.cancelButton}
              disabled={linking || flow.busy}
              onClick={() =>
                void flow.inspect(selected, !!flow.editionWarning || !edition)
              }
            >
              Retry
            </button>
          )}
          <button
            type="button"
            className={styles.cancelButton}
            onClick={closeModal}
            disabled={linking}
          >
            Cancel
          </button>
          <button
            type="button"
            className={styles.retryButton}
            disabled={linking || flow.busy || !flow.preview}
            onClick={async () => {
              if (await flow.confirm()) closeModal();
            }}
          >
            {linking ? "Linking…" : "Link this edition"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={`${styles.container} ${styles.chooser}`}>
      <h2 className={styles.title}>Choose album version</h2>
      <span className={styles.text}>
        {candidates === null
          ? "Finding available versions…"
          : candidates.length > 0
            ? `${album} · ${albumArtist}`
            : error
              ? "Could not find album versions."
              : "No matching versions found."}
      </span>
      {linked && (
        <span className={styles.linked}>
          <span className={styles.linkedLabel}>Current version:</span>{" "}
          {linked.source_url.startsWith("canonical:") ? (
            "Album edition"
          ) : (
            <>
              {candidateMeta({
                platform: linked.platform,
                year: null,
              })}
              <ExpectedQualityBadge
                platform={linked.platform}
                url={linked.source_url}
              />
            </>
          )}
        </span>
      )}
      {failedSong && (
        <span className={styles.problem}>
          <strong>"{failedSong.title}" could not be downloaded.</strong>{" "}
          {explained?.reason} {explained?.hint}
        </span>
      )}
      {candidates && candidates.length > 0 && (
        <div className={styles.list}>
          {[
            {
              label: "Album editions",
              versions: candidates.filter((item) =>
                item.url.startsWith("canonical:"),
              ),
            },
            {
              label: "Platform versions",
              versions: candidates.filter(
                (item) => !item.url.startsWith("canonical:"),
              ),
            },
          ].map(
            ({ label, versions }) =>
              versions.length > 0 && (
                <section key={label} className={styles.versionGroup}>
                  <h3>{label}</h3>
                  {versions.map((candidate) => (
                    <button
                      type="button"
                      key={candidate.url}
                      className={styles.candidate}
                      disabled={linking}
                      onClick={() => handlePick(candidate)}
                    >
                      {candidate.cover_url ? (
                        <img
                          className={styles.cover}
                          src={coverSrc(candidate.cover_url, 48)}
                          alt=""
                        />
                      ) : (
                        <div className={styles.cover} />
                      )}
                      <div className={styles.info}>
                        <div className={styles.nameRow}>
                          <span className={styles.name}>{candidate.title}</span>

                          {recommended === candidate && (
                            <span className={styles.recommendedBadge}>
                              Recommended
                            </span>
                          )}
                        </div>
                        <span className={styles.meta}>{candidate.artist}</span>
                        <span className={styles.metaRow}>
                          <span className={styles.meta}>
                            {candidate.url.startsWith("canonical:")
                              ? [candidate.year, "Browse editions"]
                                  .filter(Boolean)
                                  .join(" · ")
                              : candidateMeta(candidate)}
                          </span>
                          {!candidate.url.startsWith("canonical:") && (
                            <ExpectedQualityBadge
                              platform={candidate.platform}
                              url={candidate.url}
                            />
                          )}
                        </span>
                      </div>
                      <span className={styles.chevron} aria-hidden="true">
                        ›
                      </span>
                    </button>
                  ))}
                </section>
              ),
          )}
        </div>
      )}
      {error && <span className={styles.error}>{error}</span>}
      {flow.warnings.map((warning) => (
        <span key={warning} className={styles.error}>
          {warning}
        </span>
      ))}
      <div className={styles.buttons}>
        {(error || flow.warnings.length > 0) && (
          <button
            className={styles.cancelButton}
            disabled={linking}
            onClick={flow.retry}
          >
            Retry
          </button>
        )}
        {failedSong?.retry && explained?.kind !== "no-stream" && (
          <button
            className={styles.retryButton}
            disabled={linking}
            onClick={() => {
              failedSong.retry?.();
              closeModal();
            }}
          >
            Try again
          </button>
        )}
        {failedSong && (
          <button
            className={styles.alternativeButton}
            disabled={linking}
            onClick={() =>
              openModal(
                <FindAlternativeModal
                  artist={failedSong.artist}
                  title={failedSong.title}
                  excludePlatform={failedSong.platform.toLowerCase()}
                  placement={{
                    album,
                    album_artist: albumArtist,
                    title: failedSong.title,
                    track_number: failedSong.trackNumber,
                  }}
                />,
              )
            }
          >
            Only this song from another platform
          </button>
        )}
        <button
          className={styles.cancelButton}
          onClick={closeModal}
          disabled={linking}
        >
          Cancel
        </button>
      </div>
    </div>
  );
};

export default ChooseVersionModal;
