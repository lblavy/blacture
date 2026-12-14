type SplitLayout = "side" | "stack";

interface SplitControls {
  panes: HTMLElement;
  divider: HTMLElement;
  capturePosition(): () => void;
  adjusting(active: boolean): void;
  settled(): void;
}

interface Drag {
  pointer: number;
  origin: number;
  startShare: number;
  available: number;
  restorePosition(): void;
  latest: number;
  frame: number | undefined;
}

const defaultShare = 50;
const minimumShare = 20;
const narrowMinimumShare = 40;
const preferredPaneSize = 128;
const keyboardStep = 5;

function storageKey(layout: SplitLayout) {
  return `blacture.reader-comparison-${layout}-share`;
}

function readShare(layout: SplitLayout) {
  try {
    const saved = Number(window.localStorage.getItem(storageKey(layout)));
    if (saved >= minimumShare && saved <= 100 - minimumShare) return saved;
  } catch {
    // The reading controls are available even if local preferences cannot load.
  }
  return defaultShare;
}

function saveShare(layout: SplitLayout, share: number) {
  try {
    window.localStorage.setItem(storageKey(layout), String(share));
  } catch {
    // The current layout remains usable without local storage.
  }
}

export function mountComparisonSplit({
  panes,
  divider,
  capturePosition,
  adjusting,
  settled,
}: SplitControls) {
  const preferred = { side: readShare("side"), stack: readShare("stack") };
  let layout: SplitLayout | undefined;
  let current = defaultShare;
  let minimum = minimumShare;
  let drag: Drag | undefined;

  function availableSpace() {
    const style = getComputedStyle(panes);
    if (layout === "side")
      return (
        panes.clientWidth -
        divider.offsetWidth -
        (parseFloat(style.paddingLeft) || 0) -
        (parseFloat(style.paddingRight) || 0)
      );
    return (
      panes.clientHeight -
      divider.offsetHeight -
      (parseFloat(style.paddingTop) || 0) -
      (parseFloat(style.paddingBottom) || 0)
    );
  }

  function measureMinimum(available: number) {
    minimum =
      available > 0
        ? Math.min(
            narrowMinimumShare,
            Math.max(
              minimumShare,
              Math.ceil((preferredPaneSize / available) * 100),
            ),
          )
        : minimumShare;
    divider.setAttribute("aria-valuemin", String(minimum));
    divider.setAttribute("aria-valuemax", String(100 - minimum));
  }

  function apply(candidate: number, restore?: () => void) {
    const value = Math.max(
      minimum,
      Math.min(100 - minimum, Math.round(candidate * 10) / 10),
    );
    const restorePosition =
      value !== current ? (restore ?? capturePosition()) : undefined;
    current = value;
    panes.style.setProperty("--reader-primary-share", `${value}fr`);
    panes.style.setProperty("--reader-consultation-share", `${100 - value}fr`);
    divider.setAttribute("aria-valuenow", String(value));
    restorePosition?.();
  }

  function refreshBounds() {
    if (!layout || drag) return;
    measureMinimum(availableSpace());
    apply(preferred[layout]);
    settled();
  }

  function store() {
    if (!layout) return;
    preferred[layout] = current;
    saveShare(layout, current);
  }

  function position(event: PointerEvent) {
    return layout === "side" ? event.clientX : event.clientY;
  }

  function move(pending: Drag, coordinate: number) {
    const shift = coordinate - pending.origin;
    apply(
      pending.startShare + (shift / pending.available) * 100,
      pending.restorePosition,
    );
  }

  function clearDrag() {
    const pending = drag;
    if (!pending) return;
    drag = undefined;
    if (pending.frame !== undefined) window.cancelAnimationFrame(pending.frame);
    if (divider.hasPointerCapture(pending.pointer))
      divider.releasePointerCapture(pending.pointer);
    adjusting(false);
  }

  divider.addEventListener("pointerdown", (event) => {
    if (!layout || drag || event.button !== 0) return;
    const available = availableSpace();
    if (available <= 0) return;
    const origin = position(event);
    divider.setPointerCapture(event.pointerId);
    drag = {
      pointer: event.pointerId,
      origin,
      startShare: current,
      available,
      restorePosition: capturePosition(),
      latest: origin,
      frame: undefined,
    };
    adjusting(true);
    divider.focus({ preventScroll: true });
    event.preventDefault();
  });

  divider.addEventListener("pointermove", (event) => {
    const pending = drag;
    if (!pending || event.pointerId !== pending.pointer) return;
    pending.latest = position(event);
    pending.frame ??= window.requestAnimationFrame(() => {
      pending.frame = undefined;
      move(pending, pending.latest);
    });
  });

  function finishDrag(event: PointerEvent) {
    const pending = drag;
    if (!pending || event.pointerId !== pending.pointer) return;
    if (event.type === "pointerup") {
      move(pending, position(event));
      if (current !== pending.startShare) store();
    } else apply(pending.startShare, pending.restorePosition);
    clearDrag();
    refreshBounds();
  }

  divider.addEventListener("pointerup", finishDrag);
  divider.addEventListener("pointercancel", finishDrag);
  divider.addEventListener("lostpointercapture", finishDrag);

  function keyboardShare(key: string) {
    if (key === "Home") return minimum;
    if (key === "End") return 100 - minimum;
    if (key === (layout === "side" ? "ArrowLeft" : "ArrowUp"))
      return current - keyboardStep;
    if (key === (layout === "side" ? "ArrowRight" : "ArrowDown"))
      return current + keyboardStep;
    return undefined;
  }

  divider.addEventListener("keydown", (event) => {
    if (!layout || drag) return;
    const candidate = keyboardShare(event.key);
    if (candidate === undefined) return;
    event.preventDefault();
    const previous = current;
    apply(candidate);
    if (current !== previous) {
      store();
      settled();
    }
  });

  if (typeof ResizeObserver === "function")
    new ResizeObserver(refreshBounds).observe(panes);

  return (next: SplitLayout | undefined) => {
    if (next === layout) return;
    clearDrag();
    layout = next;
    divider.hidden = !layout;
    if (!layout) return;
    const orientation = layout === "side" ? "vertical" : "horizontal";
    divider.setAttribute("aria-orientation", orientation);
    measureMinimum(availableSpace());
    const share = preferred[layout];
    // The comparison session already restores both positions when changing mode.
    apply(share, () => {});
  };
}
