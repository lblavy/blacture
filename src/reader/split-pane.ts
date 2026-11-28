interface ReaderSplitControls {
  reader: HTMLElement;
  toolbar: HTMLElement;
  layout: HTMLElement;
  handle: HTMLElement;
  siteHeader: HTMLElement;
}

interface Drag {
  pointerId: number;
  originX: number;
  originWidth: number;
}

const widthPreference = "blacture.reader-outline-width";
const defaultWidth = 288;
const minimumWidth = 176;
const maximumWidth = 560;
const readingSpace = 368;
const keyboardStep = 16;

function readWidth() {
  try {
    const saved = Number(window.localStorage.getItem(widthPreference));
    return Number.isFinite(saved) && saved > 0 ? saved : defaultWidth;
  } catch {
    return defaultWidth;
  }
}

function saveWidth(width: number) {
  try {
    window.localStorage.setItem(widthPreference, String(width));
  } catch {
    // Resizing remains usable with browser storage disabled or full.
  }
}

function setPixels(target: HTMLElement, property: string, value: number) {
  const pixels = `${value}px`;
  if (target.style.getPropertyValue(property) !== pixels)
    target.style.setProperty(property, pixels);
}

function setAriaNumber(handle: HTMLElement, attribute: string, value: number) {
  const text = String(value);
  if (handle.getAttribute(attribute) !== text)
    handle.setAttribute(attribute, text);
}

export function mountReaderSplit({
  reader,
  toolbar,
  layout,
  handle,
  siteHeader,
}: ReaderSplitControls) {
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  let preferredWidth = readWidth();
  let width = defaultWidth;
  let limit = maximumWidth;
  let drag: Drag | undefined;
  let frame: number | undefined;

  function applyWidth(candidate: number) {
    width = Math.max(minimumWidth, Math.min(limit, Math.round(candidate)));
    setPixels(layout, "--reader-outline-width", width);
    setAriaNumber(handle, "aria-valuenow", width);
    setAriaNumber(handle, "aria-valuemax", limit);
  }

  function measure() {
    const { height, bottom } = toolbar.getBoundingClientRect();
    setPixels(reader, "--reader-toolbar-height", height);
    setPixels(reader, "--reader-toolbar-bottom", Math.max(0, bottom));
    const available = layout.clientWidth;
    if (!available) return;
    limit = Math.max(
      minimumWidth,
      Math.min(maximumWidth, available - readingSpace),
    );
    applyWidth(drag ? width : preferredWidth);
  }

  function scheduleMeasurement() {
    if (frame !== undefined) return;
    frame = window.requestAnimationFrame(() => {
      frame = undefined;
      measure();
    });
  }

  function rememberWidth() {
    preferredWidth = width;
    saveWidth(width);
  }

  function keyboardWidth(key: string) {
    switch (key) {
      case "ArrowLeft":
        return width - keyboardStep;
      case "ArrowRight":
        return width + keyboardStep;
      case "Home":
        return minimumWidth;
      case "End":
        return limit;
      default:
        return undefined;
    }
  }

  handle.addEventListener(
    "keydown",
    (event) => {
      const next = keyboardWidth(event.key);
      if (next === undefined) return;
      event.preventDefault();
      const previous = width;
      applyWidth(next);
      if (width !== previous) rememberWidth();
    },
    options,
  );

  handle.addEventListener(
    "pointerdown",
    (event) => {
      if (event.button !== 0 || drag) return;
      handle.setPointerCapture(event.pointerId);
      drag = {
        pointerId: event.pointerId,
        originX: event.clientX,
        originWidth: width,
      };
      handle.setAttribute("data-dragging", "");
      handle.focus({ preventScroll: true });
      event.preventDefault();
    },
    options,
  );

  handle.addEventListener(
    "pointermove",
    (event) => {
      if (drag?.pointerId === event.pointerId)
        applyWidth(drag.originWidth + event.clientX - drag.originX);
    },
    options,
  );

  function finishDrag(event: PointerEvent) {
    if (drag?.pointerId !== event.pointerId) return;
    const { originWidth, originX } = drag;
    const shift = event.clientX - originX;
    drag = undefined;
    handle.removeAttribute("data-dragging");
    if (event.type === "pointerup" && shift) {
      applyWidth(originWidth + shift);
      if (width !== originWidth) rememberWidth();
    } else applyWidth(preferredWidth);
    if (handle.hasPointerCapture(event.pointerId))
      handle.releasePointerCapture(event.pointerId);
  }

  handle.addEventListener("pointerup", finishDrag, options);
  handle.addEventListener("pointercancel", finishDrag, options);
  handle.addEventListener("lostpointercapture", finishDrag, options);

  handle.setAttribute("aria-valuemin", String(minimumWidth));
  applyWidth(preferredWidth);
  measure();
  const observer =
    typeof ResizeObserver === "function"
      ? new ResizeObserver(scheduleMeasurement)
      : undefined;
  observer?.observe(toolbar);
  observer?.observe(layout);
  observer?.observe(siteHeader);
  window.addEventListener("resize", scheduleMeasurement, options);
  window.addEventListener("scroll", scheduleMeasurement, {
    ...options,
    passive: true,
  });

  return () => {
    listeners.abort();
    handle.removeAttribute("data-dragging");
    observer?.disconnect();
    if (frame !== undefined) window.cancelAnimationFrame(frame);
  };
}
