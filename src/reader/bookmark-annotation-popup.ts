import { readingScrollPane } from "./viewport";

const margin = 8;

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(value, max));
}

export function selectionToolbarPosition(
  selection: DOMRectReadOnly,
  tools: { width: number; height: number },
  viewport: DOMRectReadOnly,
  headerBottom: number,
) {
  const firstLine = Math.max(viewport.top, headerBottom) + margin;
  const lastLine = viewport.bottom - tools.height - margin;
  const below = selection.bottom + margin;
  const above = selection.top - tools.height - margin;
  const preferred = below <= lastLine ? below : above;
  return {
    left: clamp(
      selection.left + (selection.width - tools.width) / 2,
      viewport.left + margin,
      viewport.right - tools.width - margin,
    ),
    top: clamp(preferred, firstLine, lastLine),
  };
}

function viewportBounds() {
  const view = window.visualViewport;
  return view
    ? new DOMRect(view.offsetLeft, view.offsetTop, view.width, view.height)
    : new DOMRect(0, 0, window.innerWidth, window.innerHeight);
}

function rangeClip(
  viewport: DOMRectReadOnly,
  top: number,
  contents?: HTMLElement,
) {
  const bounds =
    (contents && readingScrollPane(contents)?.getBoundingClientRect()) ??
    viewport;
  return {
    top: Math.max(top, bounds.top),
    bottom: Math.min(viewport.bottom, bounds.bottom),
    left: Math.max(viewport.left, bounds.left),
    right: Math.min(viewport.right, bounds.right),
  };
}

export function positionSelectionToolbar(
  tools: HTMLElement,
  header: HTMLElement,
  range: Range,
  contents?: HTMLElement,
) {
  const rects = Array.from(range.getClientRects?.() ?? []);
  const viewport = viewportBounds();
  const top = Math.max(viewport.top, header.getBoundingClientRect().bottom);
  const clip = rangeClip(viewport, top, contents);
  const visible = rects.filter(
    (rect) =>
      rect.width > 0 &&
      rect.bottom > clip.top &&
      rect.top < clip.bottom &&
      rect.right > clip.left &&
      rect.left < clip.right,
  );
  const last = visible.at(-1);
  tools.toggleAttribute("data-anchored", last !== undefined);
  if (!last) return false;
  const position = selectionToolbarPosition(
    last,
    tools.getBoundingClientRect(),
    viewport,
    top,
  );
  tools.style.left = `${position.left}px`;
  tools.style.top = `${position.top}px`;
  return true;
}
