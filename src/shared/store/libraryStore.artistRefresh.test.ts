import { beforeEach, describe, expect, it, vi } from "vitest";
import { useLibraryStore } from "@/shared/store/libraryStore.ts";
import type { Album } from "@/shared/types.ts";
const { fetchAlbums } = vi.hoisted(() => ({ fetchAlbums: vi.fn() }));
vi.mock("@/shared/lib/audio.ts", () => ({
  getArtistAlbums: fetchAlbums,
  getArtists: vi.fn(),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));
const album = (title: string) =>
  ({ title, songs: [], album_artist: title, cover_url: null }) as Album;
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
describe("artist refresh and navigation share one request guard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useLibraryStore.getState().cancelTabLoad();
    useLibraryStore.setState({
      selectedTab: "Elysium",
      albums: [album("old")],
    });
  });
  it("clears old albums immediately and rejects an earlier download refresh after navigating", async () => {
    const old = deferred<Album[]>();
    const next = deferred<Album[]>();
    fetchAlbums
      .mockReturnValueOnce(old.promise)
      .mockReturnValueOnce(next.promise);
    const refresh = useLibraryStore.getState().refreshAlbums();
    expect(useLibraryStore.getState().albums).toEqual([album("old")]);
    const navigation = useLibraryStore.getState().setSelectedTab("C418");
    expect(useLibraryStore.getState()).toMatchObject({
      selectedTab: "C418",
      albums: [],
      artistAlbumsStatus: "loading",
    });
    old.resolve([album("Dance For The Celestial Beings")]);
    await refresh;
    expect(useLibraryStore.getState().artistAlbumsStatus).toBe("loading");
    next.resolve([album("0x10c")]);
    await navigation;
    expect(useLibraryStore.getState().selectedTab).toBe("C418");
    expect(useLibraryStore.getState().artistAlbumsStatus).toBe("ready");
    expect(useLibraryStore.getState().albums.map((a) => a.title)).toEqual([
      "0x10c",
    ]);
  });
  it("ignores stale failures and refreshes superseded by another refresh", async () => {
    const old = deferred<Album[]>();
    const newer = deferred<Album[]>();
    fetchAlbums
      .mockReturnValueOnce(old.promise)
      .mockReturnValueOnce(newer.promise);
    const first = useLibraryStore.getState().refreshAlbums();
    const second = useLibraryStore.getState().refreshAlbums();
    newer.resolve([album("new")]);
    await second;
    old.reject(new Error("stale failure"));
    await first;
    expect(useLibraryStore.getState().artistAlbumsStatus).toBe("ready");
    expect(useLibraryStore.getState().albums.map((a) => a.title)).toEqual([
      "new",
    ]);
  });
  it("preserves existing albums on a refresh failure and accepts an empty result after retrying", async () => {
    fetchAlbums
      .mockRejectedValueOnce(new Error("Could not read the library"))
      .mockResolvedValueOnce([]);

    await useLibraryStore.getState().refreshAlbums();
    expect(useLibraryStore.getState()).toMatchObject({
      albums: [album("old")],
      artistAlbumsStatus: "error",
    });

    const retry = useLibraryStore.getState().refreshAlbums();
    expect(useLibraryStore.getState().artistAlbumsStatus).toBe("loading");
    await retry;
    expect(useLibraryStore.getState()).toMatchObject({
      albums: [],
      artistAlbumsStatus: "ready",
    });
  });
});
