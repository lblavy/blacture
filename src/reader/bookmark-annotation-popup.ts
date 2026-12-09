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

export function positionSelectionToolbar(
  tools: HTMLElement,
  header: HTMLElement,
  range: Range,
) {
  const rects = Array.from(range.getClientRects?.() ?? []);
  const viewport = viewportBounds();
  const top = Math.max(viewport.top, header.getBoundingClientRect().bottom);
  const visible = rects.filter(
    (rect) =>
      rect.width > 0 &&
      rect.bottom > top &&
      rect.top < viewport.bottom &&
      rect.right > viewport.left &&
      rect.left < viewport.right,
  );
  const last = visible.at(-1);
  tools.toggleAttribute("data-anchored", last !== undefined);
  if (!last) return;
  const position = selectionToolbarPosition(
    last,
    tools.getBoundingClientRect(),
    viewport,
    top,
  );
  tools.style.left = `${position.left}px`;
  tools.style.top = `${position.top}px`;
}
