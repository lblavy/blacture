import type { ReadingUnit } from "../domain/progress";
import { excludedReadingRegions } from "../reading-index";

interface Bounds {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

interface Target {
  id: string;
  box: Bounds;
}

interface Candidate {
  id: string;
  coverage: number;
}

export interface ReadingSample extends Candidate {
  elapsedMs: number;
  fragmentId?: string;
}

const sampleInterval = 1000;
const bandCount = 4;
const fullCoverage = (1 << bandCount) - 1;

function visibleBands(box: Bounds, top: number, bottom: number) {
  const height = box.bottom - box.top;
  const slice = height / bandCount;
  let coverage = 0;
  for (let band = 0; band < bandCount; band++) {
    const midpoint = box.top + (band + 0.5) * slice;
    if (top <= midpoint && midpoint <= bottom) coverage |= 1 << band;
  }
  const centralBand = Math.floor(((top + bottom) / 2 - box.top) / slice);
  return coverage || 1 << centralBand;
}

function visibleTarget({ box }: Target, viewport: Bounds) {
  const top = Math.max(box.top, viewport.top);
  const bottom = Math.min(box.bottom, viewport.bottom);
  const height = box.bottom - box.top;
  const width = box.right - box.left;
  const viewportHeight = viewport.bottom - viewport.top;
  const viewportWidth = viewport.right - viewport.left;
  const visibleWidth =
    Math.min(box.right, viewport.right) - Math.max(box.left, viewport.left);
  if (height <= 0 || width <= 0 || viewportHeight <= 0 || viewportWidth <= 0)
    return;
  if (bottom - top < Math.min(height, viewportHeight) / 2) return;
  if (visibleWidth < Math.min(width, viewportWidth) / 2) return;
  return {
    distance: Math.abs(
      (top + bottom) / 2 - (viewport.top + viewport.bottom) / 2,
    ),
    coverage:
      height <= viewportHeight ? fullCoverage : visibleBands(box, top, bottom),
  };
}

export function readingCandidate(
  targets: Iterable<Target>,
  viewport: Bounds,
): Candidate | undefined {
  let chosen: Candidate | undefined;
  let nearest = Infinity;
  for (const target of targets) {
    const visible = visibleTarget(target, viewport);
    if (visible && visible.distance < nearest) {
      nearest = visible.distance;
      chosen = { id: target.id, coverage: visible.coverage };
    }
  }
  return chosen;
}

interface ObservedElement {
  element: HTMLElement;
  disclosures: HTMLDetailsElement[];
  fragmentId?: string;
}

type MountedUnits = (fragmentId: string) => readonly ReadingUnit[];

function collectElements(
  contents: Element,
  units: readonly ReadingUnit[],
  elements: Map<string, ObservedElement>,
  fragmentId?: string,
) {
  const relevant = new Set(units.map(({ id }) => id));
  for (const element of contents.querySelectorAll<HTMLElement>(
    "[data-block-id]",
  )) {
    const id = element.dataset.blockId!;
    if (!relevant.has(id)) continue;
    const disclosures = Array.from(element.querySelectorAll("details")).filter(
      (detail) => !detail.closest(excludedReadingRegions),
    );
    if (element instanceof HTMLDetailsElement) disclosures.unshift(element);
    elements.set(id, {
      element,
      disclosures,
      ...(fragmentId === undefined ? {} : { fragmentId }),
    });
  }
}

function observeElements(
  contents: HTMLElement,
  units: readonly ReadingUnit[] | MountedUnits,
) {
  const elements = new Map<string, ObservedElement>();
  if (typeof units !== "function") {
    collectElements(contents, units, elements);
    return elements;
  }
  for (const wrapper of contents.children) {
    const fragment = wrapper.getAttribute("data-reader-fragment");
    if (fragment !== null)
      collectElements(wrapper, units(fragment), elements, fragment);
  }
  return elements;
}

function* measuredTargets(elements: Map<string, ObservedElement>) {
  for (const [id, { element, disclosures }] of elements) {
    if (disclosures.every(({ open }) => open))
      yield { id, box: element.getBoundingClientRect() };
  }
}

function canRead(toolbar: HTMLElement) {
  return (
    document.visibilityState === "visible" &&
    document.hasFocus() &&
    !toolbar.querySelector(":scope > details[open]")
  );
}

export function watchReading(
  contents: HTMLElement,
  toolbar: HTMLElement,
  units: readonly ReadingUnit[],
  onSample: (sample: ReadingSample) => void,
  mountedUnits?: MountedUnits,
  header = toolbar,
) {
  const source = mountedUnits ?? units;
  const overlays = Array.from(
    document.querySelectorAll<HTMLDetailsElement | HTMLDialogElement>(
      "#notifications, #settings-dialog",
    ),
  );
  let elements = observeElements(contents, source);
  const listeners = new AbortController();
  let previous: (Candidate & { time: number }) | undefined;

  function reset() {
    previous = undefined;
  }

  function refresh() {
    const next = observeElements(contents, source);
    if (
      previous &&
      next.get(previous.id)?.element !== elements.get(previous.id)?.element
    )
      reset();
    elements = next;
  }

  function sample() {
    if (
      !canRead(toolbar) ||
      overlays.some(({ open, hidden }) => open && !hidden)
    ) {
      reset();
      return;
    }
    const viewport = {
      top: Math.max(0, header.getBoundingClientRect().bottom),
      bottom: window.innerHeight,
      left: 0,
      right: window.innerWidth,
    };
    const chosen = readingCandidate(measuredTargets(elements), viewport);
    if (!chosen) {
      reset();
      return;
    }
    const time = performance.now();
    const stable =
      previous?.id === chosen.id && previous.coverage === chosen.coverage;
    const gap = stable ? time - previous!.time : 0;
    const elapsedMs =
      gap <= sampleInterval * 1.5 ? Math.min(gap, sampleInterval) : 0;
    previous = { ...chosen, time };
    const fragmentId = elements.get(chosen.id)?.fragmentId;
    onSample({
      ...chosen,
      elapsedMs,
      ...(fragmentId === undefined ? {} : { fragmentId }),
    });
  }

  for (const event of [
    "scroll",
    "resize",
    "blur",
    "focus",
    "pagehide",
    "pageshow",
  ]) {
    window.addEventListener(event, reset, {
      signal: listeners.signal,
      passive: true,
    });
  }
  document.addEventListener("visibilitychange", reset, {
    signal: listeners.signal,
  });
  contents.addEventListener("toggle", reset, {
    signal: listeners.signal,
    capture: true,
  });
  toolbar.addEventListener("toggle", reset, {
    signal: listeners.signal,
    capture: true,
  });
  for (const overlay of overlays)
    overlay.addEventListener("toggle", reset, { signal: listeners.signal });
  const observer = mountedUnits ? new MutationObserver(refresh) : undefined;
  observer?.observe(contents, { childList: true });
  const timer = window.setInterval(sample, sampleInterval);
  return () => {
    listeners.abort();
    observer?.disconnect();
    window.clearInterval(timer);
  };
}
