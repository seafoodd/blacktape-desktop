import { useEffect, useMemo } from "react";
import { useStore } from "zustand";
import { createAlbumLinkingStore } from "@/features/library/model/albumLinkingStore.ts";

export function useAlbumLinking(artist: string, album: string) {
  const store = useMemo(
    () => createAlbumLinkingStore(artist, album),
    [artist, album],
  );
  useEffect(() => {
    void store.getState().open();
    return () => store.getState().invalidate();
  }, [store]);
  const state = useStore(store);
  return { ...state, retry: state.open };
}
