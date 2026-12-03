import { coverSrc } from "@/shared/lib/remote/cover";
import { useState } from "react";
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
import { PlatformBadge } from "@/shared/ui/platform-badge/PlatformBadge.tsx";
import { candidateMeta } from "@/features/library/ui/missing-track-row/missingTrackRow.ts";
import { useAlbumLinking } from "@/features/library/model/useAlbumLinking.ts";
import {
  formatEditionSubtext,
  partitionEditions,
} from "@/shared/lib/remote/albumPreview.ts";
import styles from "./find-missing-modal.module.css";

interface FindMissingModalProps {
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
const FindMissingModal = ({
  albumArtist,
  album,
  excludeUrl,
  failedSong,
}: FindMissingModalProps) => {
  const closeModal = useModalStore((state) => state.closeModal);
  const openModal = useModalStore((state) => state.openModal);
  const flow = useAlbumLinking(albumArtist, album);
  const { linking, error } = flow;
  const candidates =
    flow.candidates?.filter(
      (c) => !excludeUrl || !sameUrl(c.url, excludeUrl),
    ) ?? null;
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

  const handlePick = async (candidate: AlbumCandidate) => {
    await flow.inspect(candidate);
  };

  return (
    <div className={styles.container}>
      <h2 className={styles.title}>Find missing songs</h2>
      <span className={styles.text}>
        {candidates === null
          ? `Looking for "${album}" on the platforms...`
          : candidates.length > 0
            ? failedSong
              ? `Pick another version of "${album}":`
              : `Which one is "${album}"?`
            : error
              ? "Album sources could not be searched."
              : "No matching album was found."}
      </span>
      {linked && (
        <span className={styles.linked}>
          <span className={styles.linkedLabel}>Linked now:</span>{" "}
          {linked.source_url.startsWith("canonical:") ? (
            <PlatformBadge platform={linked.platform} canonical />
          ) : (
            <>
              {candidateMeta({ platform: linked.platform, year: null })}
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
          {candidates.map((candidate) => (
            <button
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
                <span className={styles.name}>{candidate.title}</span>
                <span className={styles.meta}>{candidate.artist}</span>
                <span className={styles.metaRow}>
                  <span className={styles.meta}>
                    {candidate.url.startsWith("canonical:")
                      ? candidate.year
                        ? `MusicBrainz · ${candidate.year}`
                        : "MusicBrainz"
                      : candidateMeta(candidate)}
                  </span>
                  {candidate.url.startsWith("canonical:") ? (
                    <PlatformBadge platform={candidate.platform} canonical />
                  ) : (
                    <ExpectedQualityBadge
                      platform={candidate.platform}
                      url={candidate.url}
                    />
                  )}
                </span>
              </div>
            </button>
          ))}
        </div>
      )}
      {error && <span className={styles.error}>{error}</span>}
      {flow.warnings.map((warning) => (
        <span key={warning} className={styles.error}>
          {warning}
        </span>
      ))}
      {flow.selected && (
        <div className={styles.selection}>
          <strong>{flow.selected.title}</strong>
          {visibleMb.length > 0 && (
            <label>
              Edition
              <select
                disabled={linking || flow.busy}
                value={selectedId}
                onChange={(e) => {
                  const edition = flow.editions.find(
                    (item) => item.id === e.target.value,
                  );
                  if (edition && flow.selected)
                    void flow.inspect(
                      { ...flow.selected, url: `canonical:${edition.id}` },
                      false,
                    );
                }}
              >
                {visibleMb.map((edition) => (
                  <option key={edition.id} value={edition.id}>
                    {edition.edition_label} · {formatEditionSubtext(edition)} ·{" "}
                    {edition.disc_count} disc(s)
                  </option>
                ))}
              </select>
            </label>
          )}
          {(hiddenMbCount > 0 || showAllEditions) && (
            <button onClick={() => setShowAllEditions(!showAllEditions)}>
              {showAllEditions
                ? "Show fewer releases"
                : `Show all releases (+${hiddenMbCount})`}
            </button>
          )}
          {flow.busy && <span>Loading edition…</span>}
          {flow.preview && (
            <div className={styles.tracklist}>
              {flow.preview.tracks.map((track, index) => (
                <div key={index}>
                  {track.disc_number ?? 1}.{track.track_number ?? index + 1} ·{" "}
                  {track.title}
                </div>
              ))}
            </div>
          )}
          <span>
            Link to “{album}”. Existing songs stay unchanged; linking does not
            download audio.
          </span>
        </div>
      )}
      <div className={styles.buttons}>
        {flow.selected && (
          <button
            className={styles.retryButton}
            disabled={linking || flow.busy || !flow.preview}
            onClick={async () => {
              if (await flow.confirm()) closeModal();
            }}
          >
            {linking ? "Linking…" : "Link this edition"}
          </button>
        )}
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

export default FindMissingModal;
