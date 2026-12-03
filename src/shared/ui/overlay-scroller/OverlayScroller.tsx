import { type HTMLAttributes, type ReactNode, useEffect, useRef } from "react";
import clsx from "clsx";
import styles from "./overlay-scroller.module.css";

interface OverlayScrollerProps extends Pick<
  HTMLAttributes<HTMLElement>,
  "onClick" | "onScroll" | "onContextMenu"
> {
  as?: "div" | "ul";
  children: ReactNode;
  className?: string;
  frameClassName?: string;
  label: string;
  viewportRef?: (element: HTMLElement | null) => void;
}

export function OverlayScroller({
  as: ScrollElement = "div",
  children,
  className,
  frameClassName,
  label,
  viewportRef,
  onClick,
  onScroll,
  onContextMenu,
}: OverlayScrollerProps) {
  const scrollerRef = useRef<HTMLElement | null>(null);
  const thumbRef = useRef<HTMLDivElement>(null);
  const drag = useRef({ y: 0, scrollTop: 0 });

  useEffect(() => {
    const scroller = scrollerRef.current;
    const thumb = thumbRef.current;
    if (!scroller || !thumb) return;

    const updateThumb = () => {
      const { clientHeight, scrollHeight, scrollTop } = scroller;
      const scrollRange = scrollHeight - clientHeight;
      thumb.hidden = scrollRange <= 0 || clientHeight === 0;
      if (thumb.hidden) return;

      const height = Math.min(
        clientHeight,
        Math.max(24, (clientHeight * clientHeight) / scrollHeight),
      );
      thumb.style.height = `${height}px`;
      thumb.style.top = `${(scrollTop / scrollRange) * (clientHeight - height)}px`;
    };

    const observer = new ResizeObserver(updateThumb);
    observer.observe(scroller);
    for (const child of scroller.children) observer.observe(child);
    scroller.addEventListener("scroll", updateThumb, { passive: true });
    updateThumb();
    return () => {
      observer.disconnect();
      scroller.removeEventListener("scroll", updateThumb);
    };
  }, [children]);

  return (
    <div className={clsx(styles.scrollFrame, frameClassName)}>
      <ScrollElement
        ref={(element: HTMLElement | null) => {
          scrollerRef.current = element;
          viewportRef?.(element);
        }}
        onClick={onClick}
        onScroll={onScroll}
        onContextMenu={onContextMenu}
        className={clsx(styles.viewport, className)}
        role={ScrollElement === "div" ? "region" : undefined}
        aria-label={label}
        tabIndex={0}
      >
        {children}
      </ScrollElement>
      <div
        ref={thumbRef}
        className={styles.scrollThumb}
        aria-hidden="true"
        hidden
        onPointerDown={(event) => {
          const scroller = scrollerRef.current;
          if (!scroller || event.button !== 0 || !event.isPrimary) return;
          event.preventDefault();
          drag.current = { y: event.clientY, scrollTop: scroller.scrollTop };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          const scroller = scrollerRef.current;
          const thumb = event.currentTarget;
          if (!scroller || !thumb.hasPointerCapture(event.pointerId)) return;
          const travel =
            scroller.clientHeight - thumb.getBoundingClientRect().height;
          if (travel <= 0) return;

          const scrollRange = scroller.scrollHeight - scroller.clientHeight;
          const offset =
            ((event.clientY - drag.current.y) / travel) * scrollRange;
          scroller.scrollTo({
            top: drag.current.scrollTop + offset,
            behavior: "instant",
          });
        }}
      />
    </div>
  );
}
