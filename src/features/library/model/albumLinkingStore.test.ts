import { beforeEach, expect, it, vi } from "vitest";
import { createAlbumLinkingStore } from "@/features/library/model/albumLinkingStore.ts";
const { canonical, editions, search, link } = vi.hoisted(() => ({
  canonical: vi.fn(),
  editions: vi.fn(),
  search: vi.fn(),
  link: vi.fn(),
}));
vi.mock("@/shared/lib/audio.ts", () => ({
  getCanonicalRelease: canonical,
  getReleaseGroupReleases: editions,
}));
vi.mock("@/shared/lib/remote/albumPreview.ts", () => ({
  getAlbumPreview: vi.fn(),
}));
vi.mock("@/shared/lib/library/libraryIndex.ts", () => ({
  findAlbumCandidates: search,
}));
vi.mock("@/features/library/model/missingTracksStore.ts", () => ({
  useMissingTracksStore: { getState: () => ({ link }) },
}));
const candidate = {
  platform: "youtube" as const,
  url: "canonical:rg:group",
  title: "Album",
  artist: "Artist",
  cover_url: null,
  year: 1995,
  score: 1,
};
const release = (id: string) => ({
  id,
  mbid: id,
  release_group_id: "group",
  title: "Album",
  total_tracks: 1,
  total_discs: 1,
  discs: [
    {
      disc_number: 1,
      tracks: [{ title: "Song", disc_number: 1, track_number: 1 }],
    },
  ],
});
beforeEach(() => {
  vi.resetAllMocks();
  editions.mockResolvedValue([]);
  link.mockResolvedValue(undefined);
});
it("preserves partial search warnings, pins concrete editions and only links on confirmation", async () => {
  search.mockResolvedValue({
    candidates: [candidate],
    warnings: ["Bandcamp unavailable"],
  });
  canonical.mockResolvedValue(release("specific"));
  const store = createAlbumLinkingStore("Artist", "Existing album");
  await store.getState().open();
  await store.getState().inspect(candidate);
  expect(store.getState().warnings).toEqual(["Bandcamp unavailable"]);
  expect(store.getState().editions[0].id).toBe("specific");
  expect(link).not.toHaveBeenCalled();
  expect(await store.getState().confirm()).toBe(true);
  expect(link).toHaveBeenCalledWith(
    "Artist",
    "Existing album",
    "youtube",
    "canonical:specific",
  );
});
it("keeps a valid preview when optional edition enumeration fails", async () => {
  canonical.mockResolvedValue(release("specific"));
  editions.mockRejectedValue("503");
  const store = createAlbumLinkingStore("Artist", "Album");
  await store.getState().inspect(candidate);
  expect(store.getState().preview?.discs[0]?.tracks).toHaveLength(1);
  expect(store.getState().editionWarning).toContain("503");
  expect(await store.getState().confirm()).toBe(true);
});
it("keeps MusicBrainz discs separate and ignores a late edition after returning to candidates", async () => {
  search.mockResolvedValue({ candidates: [candidate], warnings: [] });
  let finishEdition!: (value: ReturnType<typeof release>) => void;
  canonical
    .mockResolvedValueOnce({
      ...release("first"),
      total_discs: 2,
      total_tracks: 2,
      discs: [
        ...release("first").discs,
        { disc_number: 2, tracks: [{ title: "Encore", track_number: 1 }] },
      ],
    })
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finishEdition = resolve;
      }),
    );
  const store = createAlbumLinkingStore("Artist", "Album");
  await store.getState().open();
  await store.getState().inspect(candidate);
  expect(
    store
      .getState()
      .preview?.discs.map(({ number, tracks }) => [
        number,
        tracks[0].track_number,
      ]),
  ).toEqual([
    [1, 1],
    [2, 1],
  ]);
  const pending = store
    .getState()
    .inspect({ ...candidate, url: "canonical:other" }, false);
  store.getState().back();
  finishEdition(release("other"));
  await pending;
  expect(store.getState()).toMatchObject({
    candidates: [candidate],
    selected: null,
    preview: null,
    busy: false,
  });
  expect(link).not.toHaveBeenCalled();
});
it("ignores late previews and never closes a replacement modal after an old link completes", async () => {
  let resolveOld!: (value: ReturnType<typeof release>) => void;
  canonical
    .mockReturnValueOnce(
      new Promise((resolve) => {
        resolveOld = resolve;
      }),
    )
    .mockResolvedValueOnce(release("new"));
  const store = createAlbumLinkingStore("Artist", "Album");
  const old = store.getState().inspect(candidate);
  await store.getState().inspect({ ...candidate, url: "canonical:new" });
  resolveOld(release("old"));
  await old;
  expect(store.getState().selected?.url).toBe("canonical:new");
  let resolveLink!: () => void;
  link.mockReturnValue(
    new Promise<void>((resolve) => {
      resolveLink = resolve;
    }),
  );
  const confirm = store.getState().confirm();
  store.getState().invalidate();
  resolveLink();
  expect(await confirm).toBe(false);
});
