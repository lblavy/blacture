export interface ReadingViewport {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export function readingScrollPane(contents: HTMLElement) {
  return contents.closest<HTMLElement>("[data-reader-scroll-pane]");
}

export function readingViewport(
  contents: HTMLElement,
  header?: HTMLElement,
  bottom = window.innerHeight,
): ReadingViewport {
  const top = Math.max(0, header?.getBoundingClientRect().bottom ?? 0);
  const pane = readingScrollPane(contents);
  if (!pane) return { top, bottom, left: 0, right: window.innerWidth };

  const bounds = pane.getBoundingClientRect();
  const paneTop = bounds.top + pane.clientTop;
  const paneLeft = bounds.left + pane.clientLeft;
  return {
    top: Math.max(top, paneTop),
    bottom: Math.min(bottom, paneTop + pane.clientHeight),
    left: Math.max(0, paneLeft),
    right: Math.min(window.innerWidth, paneLeft + pane.clientWidth),
  };
}

export function readingScrollOffset(contents: HTMLElement) {
  return readingScrollPane(contents)?.scrollTop ?? window.scrollY;
}

export function scrollReadingBy(contents: HTMLElement, top: number) {
  const pane = readingScrollPane(contents);
  if (pane) pane.scrollTop += top;
  else window.scrollBy({ top, behavior: "instant" });
}

export function listenReadingScroll(
  contents: HTMLElement,
  onScroll: () => void,
  signal: AbortSignal,
) {
  window.addEventListener(
    "scroll",
    ({ target, currentTarget }) => {
      const pane = readingScrollPane(contents);
      if (
        pane ? target === pane : target === currentTarget || target === document
      )
        onScroll();
    },
    { capture: true, passive: true, signal },
  );
}
