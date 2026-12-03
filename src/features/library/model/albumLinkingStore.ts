import { createStore } from "zustand/vanilla";
import {
  getCanonicalRelease,
  getReleaseGroupReleases,
} from "@/shared/lib/audio.ts";
import { getAlbumPreview } from "@/shared/lib/remote/albumPreview.ts";
import {
  findAlbumCandidates,
  type AlbumCandidate,
} from "@/shared/lib/library/libraryIndex.ts";
import type { ReleaseEditionOption } from "@/shared/types/canonical.ts";
import { useMissingTracksStore } from "@/features/library/model/missingTracksStore.ts";

interface LinkPreview {
  title: string;
  tracks: {
    title: string;
    disc_number?: number | null;
    track_number?: number | null;
  }[];
}
interface AlbumLinkingState {
  candidates: AlbumCandidate[] | null;
  warnings: string[];
  selected: AlbumCandidate | null;
  editions: ReleaseEditionOption[];
  preview: LinkPreview | null;
  busy: boolean;
  linking: boolean;
  error: string | null;
  open: () => Promise<void>;
  inspect: (candidate: AlbumCandidate, loadEditions?: boolean) => Promise<void>;
  confirm: () => Promise<boolean>;
  invalidate: () => void;
}

/** One browsing session per modal. Only confirm writes a link; browsing never starts audio downloads. */
export function createAlbumLinkingStore(artist: string, album: string) {
  let generation = 0;
  return createStore<AlbumLinkingState>((set, get) => ({
    candidates: null,
    warnings: [],
    selected: null,
    editions: [],
    preview: null,
    busy: false,
    linking: false,
    error: null,
    invalidate: () => {
      ++generation;
    },
    open: async () => {
      const token = ++generation;
      set({
        candidates: null,
        warnings: [],
        error: null,
        selected: null,
        preview: null,
        editions: [],
        busy: false,
      });
      try {
        const result = await findAlbumCandidates(artist, album);
        if (token === generation)
          set({ candidates: result.candidates, warnings: result.warnings });
      } catch (e) {
        if (token === generation) set({ candidates: [], error: String(e) });
      }
    },
    inspect: async (candidate, loadEditions = true) => {
      const token = ++generation;
      set({
        selected: candidate,
        preview: null,
        busy: true,
        error: null,
        ...(loadEditions ? { editions: [] } : {}),
      });
      try {
        if (candidate.url.startsWith("canonical:")) {
          const release = await getCanonicalRelease(
            candidate.url.slice("canonical:".length),
          );
          if (token !== generation) return;
          const id = release.mbid ?? release.id;
          const current: ReleaseEditionOption = {
            id,
            title: release.title,
            edition_label: "Selected edition",
            year: release.release_year ?? null,
            track_count: release.total_tracks,
            disc_count: release.total_discs,
            format: null,
            is_default: false,
            source_kind: "musicbrainz",
            url: `canonical:${id}`,
          };
          set({
            selected: { ...candidate, url: current.url! },
            preview: {
              title: release.title,
              tracks: release.discs.flatMap((d) => d.tracks),
            },
            editions: loadEditions ? [current] : get().editions,
          });
          if (loadEditions && release.release_group_id) {
            try {
              const options = await getReleaseGroupReleases(
                release.release_group_id,
              );
              if (token !== generation) return;
              set({
                editions: options.some((e) => e.id === id)
                  ? options
                  : [current, ...options],
              });
            } catch (e) {
              if (token === generation)
                set((s) => ({
                  warnings: [
                    ...s.warnings,
                    `Other editions could not be loaded: ${String(e)}`,
                  ],
                }));
            }
          }
        } else {
          const data = await getAlbumPreview(candidate.platform, candidate.url);
          if (token === generation)
            set({ preview: { title: data.title, tracks: data.tracks } });
        }
      } catch (e) {
        if (token === generation) set({ error: String(e), preview: null });
      } finally {
        if (token === generation) set({ busy: false });
      }
    },
    confirm: async () => {
      const { selected, preview, busy, linking } = get();
      if (!selected || !preview || busy || linking) return false;
      const token = generation;
      set({ linking: true, error: null });
      try {
        await useMissingTracksStore
          .getState()
          .link(artist, album, selected.platform, selected.url);
        return token === generation;
      } catch (e) {
        if (token === generation) set({ error: String(e) });
        return false;
      } finally {
        if (token === generation) set({ linking: false });
      }
    },
  }));
}
