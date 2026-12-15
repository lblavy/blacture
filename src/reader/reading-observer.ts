import type { ReadingUnit } from "../domain/progress";
import { excludedReadingRegions } from "../reading-index";
import {
  readingBandMidpoints,
  watchTraversal,
  type ReadingBounds as Bounds,
  type TraversalSample,
} from "./reading-traversal";
import {
  listenReadingScroll,
  readingScrollPane,
  readingViewport,
} from "./viewport";

export type { TraversalSample } from "./reading-traversal";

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
  const coverage = readingBandMidpoints(box, top, bottom);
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
  region?: Element;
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
      ...(fragmentId === undefined ? {} : { fragmentId, region: contents }),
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

function nearbyRegions(viewport: Bounds) {
  const margin = viewport.bottom - viewport.top;
  const measured = new Map<Element, boolean>();
  return (region: Element) => {
    const known = measured.get(region);
    if (known !== undefined) return known;
    const { top, bottom } = region.getBoundingClientRect();
    const nearby =
      bottom > viewport.top - margin && top < viewport.bottom + margin;
    measured.set(region, nearby);
    return nearby;
  };
}

function* measuredTargets(
  elements: Map<string, ObservedElement>,
  viewport: Bounds,
) {
  const withinRange = nearbyRegions(viewport);
  for (const [id, { element, disclosures, fragmentId, region }] of elements) {
    if (
      (!region || withinRange(region)) &&
      disclosures.every(({ open }) => open)
    )
      yield {
        id,
        element,
        box: element.getBoundingClientRect(),
        ...(fragmentId === undefined ? {} : { fragmentId }),
      };
  }
}

function canRead(toolbar: HTMLElement) {
  return (
    document.visibilityState === "visible" &&
    document.hasFocus() &&
    !toolbar.inert &&
    !toolbar.querySelector(":scope > details[open]")
  );
}

export const readerLayoutChanged = "readerlayoutchange";

export function watchReading(
  contents: HTMLElement,
  toolbar: HTMLElement,
  units: readonly ReadingUnit[],
  onSample: (sample: ReadingSample) => void,
  mountedUnits?: MountedUnits,
  header = toolbar,
  onTraversal?: (samples: readonly TraversalSample[]) => void,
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

  function viewport() {
    return readingViewport(contents, header);
  }

  function eligible() {
    return (
      canRead(toolbar) &&
      !contents.closest("[data-comparison-resizing]") &&
      !readingScrollPane(contents)?.hasAttribute(
        "data-reader-scroll-inactive",
      ) &&
      !overlays.some(({ open, hidden }) => open && !hidden)
    );
  }

  const traversal =
    onTraversal &&
    watchTraversal({
      contents,
      viewport,
      measure: (bounds) => measuredTargets(elements, bounds),
      eligible,
      report: onTraversal,
      signal: listeners.signal,
    });

  function resetContext() {
    reset();
    traversal?.invalidate();
  }

  function suspendContext() {
    resetContext();
    traversal?.flush();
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
    if (!eligible()) {
      reset();
      return;
    }
    const bounds = viewport();
    const chosen = readingCandidate(measuredTargets(elements, bounds), bounds);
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

  for (const event of ["resize", "blur", "focus", "pageshow"]) {
    window.addEventListener(event, resetContext, {
      signal: listeners.signal,
      passive: true,
    });
  }
  listenReadingScroll(contents, reset, listeners.signal);
  window.addEventListener("pagehide", suspendContext, {
    signal: listeners.signal,
  });
  document.addEventListener("visibilitychange", suspendContext, {
    signal: listeners.signal,
  });
  contents.addEventListener("toggle", resetContext, {
    signal: listeners.signal,
    capture: true,
  });
  contents.addEventListener(readerLayoutChanged, resetContext, {
    signal: listeners.signal,
  });
  toolbar.addEventListener("toggle", resetContext, {
    signal: listeners.signal,
    capture: true,
  });
  for (const overlay of overlays)
    overlay.addEventListener("toggle", resetContext, {
      signal: listeners.signal,
    });
  const observer = mountedUnits ? new MutationObserver(refresh) : undefined;
  observer?.observe(contents, { childList: true });
  const timer = window.setInterval(sample, sampleInterval);
  return () => {
    listeners.abort();
    observer?.disconnect();
    window.clearInterval(timer);
    traversal?.close();
  };
}
