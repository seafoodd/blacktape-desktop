import { useEffect, useState } from "react";
import { coverSrc } from "@/shared/lib/remote/cover";
import placeholderAlbumImage from "@/assets/images/album_cover_placeholder_dark.jpg";

/** Album art with a one-shot fallback. The old `e.currentTarget.src !== placeholder`
 *  check compared an absolute URL to an import path and could loop on error. */
export function AlbumCover({
  url,
  alt,
  className,
}: {
  url?: string | null;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [url]); // retry when the cover URL changes

  return (
    <img
      loading="lazy"
      decoding="async"
      draggable={false}
      referrerPolicy="no-referrer"
      className={className}
      alt={alt}
      src={!failed && url ? coverSrc(url, 200) : placeholderAlbumImage}
      onError={() => setFailed(true)}
    />
  );
}
