import {
  listenReadingScroll,
  readingScrollOffset,
  readingScrollPane,
} from "./viewport";

export interface TraversalSample {
  id: string;
  coverage: number;
  fragmentId?: string;
}

export interface ReadingBounds {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

interface TraversalTarget extends Omit<TraversalSample, "coverage"> {
  element: HTMLElement;
  box: ReadingBounds;
}

interface TraversalFrame {
  offset: number;
  viewport: ReadingBounds;
  targets: Map<string, TraversalTarget>;
}

interface ScrollIntent {
  direction: number;
  expires: number;
  frame: TraversalFrame;
  released?: true;
}

const motionInterval = 250;
const reportInterval = 500;
const intentLifetime = 230;
const touchReleaseLifetime = 40;
const baselineDelay = 60;
const scrollKeys = new Map([
  ["ArrowDown", 1],
  ["ArrowUp", -1],
  ["PageDown", 1],
  ["PageUp", -1],
]);

export function readingBandMidpoints(
  box: ReadingBounds,
  top: number,
  bottom: number,
) {
  const slice = (box.bottom - box.top) / 4;
  let coverage = 0;
  for (let band = 0; band < 4; band++) {
    const midpoint = box.top + (band + 0.5) * slice;
    if (top <= midpoint && midpoint <= bottom) coverage |= 1 << band;
  }
  return coverage;
}

function coverageInView(box: ReadingBounds, viewport: ReadingBounds) {
  const width = box.right - box.left;
  const viewportWidth = viewport.right - viewport.left;
  const visibleWidth =
    Math.min(box.right, viewport.right) - Math.max(box.left, viewport.left);
  if (
    box.bottom <= box.top ||
    width <= 0 ||
    viewportWidth <= 0 ||
    visibleWidth < Math.min(width, viewportWidth) / 2
  )
    return 0;
  return readingBandMidpoints(box, viewport.top, viewport.bottom);
}

function sameDocumentBounds(
  previous: TraversalTarget,
  next: TraversalTarget,
  delta: number,
) {
  return (
    previous.element === next.element &&
    Math.abs(previous.box.top - next.box.top - delta) <= 1 &&
    Math.abs(previous.box.bottom - next.box.bottom - delta) <= 1
  );
}

function keyDirection(event: KeyboardEvent) {
  const target = event.target;
  if (
    event.ctrlKey ||
    event.altKey ||
    event.metaKey ||
    (target instanceof Element &&
      target.closest(
        "input, textarea, select, button, summary, a, [contenteditable], [role=separator]",
      ))
  )
    return 0;
  if (event.key === " ") return event.shiftKey ? -1 : 1;
  return scrollKeys.get(event.key) ?? 0;
}

function wheelDistance(event: WheelEvent, height: number) {
  if (event.ctrlKey || Math.abs(event.deltaX) > Math.abs(event.deltaY))
    return 0;
  if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) return event.deltaY * 16;
  if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE)
    return event.deltaY * height;
  return event.deltaY;
}

export function watchTraversal({
  contents,
  viewport,
  measure,
  eligible,
  report,
  signal,
}: {
  contents: HTMLElement;
  viewport(): ReadingBounds;
  measure(viewport: ReadingBounds): Iterable<TraversalTarget>;
  eligible(): boolean;
  report(samples: readonly TraversalSample[]): void;
  signal: AbortSignal;
}) {
  let intent: ScrollIntent | undefined;
  let touchY: number | undefined;
  let baselineTimer: number | undefined;
  let motionTimer: number | undefined;
  let reportTimer: number | undefined;
  let nextReport = 0;
  let motionDistance = 0;
  let skimming = false;
  const tentative = new Map<string, TraversalSample>();
  const pending = new Map<string, TraversalSample>();
  let lastFrame = eligible() ? capture(viewport()) : undefined;

  function cancelBaseline() {
    if (baselineTimer !== undefined) window.clearTimeout(baselineTimer);
    baselineTimer = undefined;
  }

  function rememberBaseline() {
    baselineTimer = undefined;
    if (eligible()) lastFrame = capture(viewport());
  }

  function invalidate() {
    intent = undefined;
    lastFrame = undefined;
    cancelBaseline();
    baselineTimer = window.setTimeout(rememberBaseline, baselineDelay);
  }

  function resolveMotion() {
    if (motionTimer !== undefined) window.clearTimeout(motionTimer);
    motionTimer = undefined;
    motionDistance = 0;
    skimming = false;
    for (const sample of tentative.values()) {
      const previous = pending.get(sample.id)?.coverage ?? 0;
      pending.set(sample.id, {
        ...sample,
        coverage: previous | sample.coverage,
      });
    }
    tentative.clear();
  }

  function publish() {
    if (reportTimer !== undefined) window.clearTimeout(reportTimer);
    reportTimer = undefined;
    if (!pending.size) return;
    const samples = [...pending.values()];
    pending.clear();
    nextReport = performance.now() + reportInterval;
    report(samples);
  }

  function afterMotion() {
    resolveMotion();
    if (!pending.size || reportTimer !== undefined) return;
    const delay = nextReport - performance.now();
    if (delay <= 0) publish();
    else reportTimer = window.setTimeout(publish, delay);
  }

  function flush() {
    resolveMotion();
    publish();
  }

  function capture(bounds: ReadingBounds): TraversalFrame {
    const targets = new Map<string, TraversalTarget>();
    for (const target of measure(bounds)) targets.set(target.id, target);
    return { offset: readingScrollOffset(contents), viewport: bounds, targets };
  }

  function inputFrame(direction: number, time: number, bounds: ReadingBounds) {
    if (intent?.direction === direction && time <= intent.expires)
      return intent.frame;
    // A passive input can reach the renderer after the compositor has scrolled.
    if (
      lastFrame &&
      Math.sign(readingScrollOffset(contents) - lastFrame.offset) === direction
    )
      return lastFrame;
    return capture(bounds);
  }

  function start(distance: number, bounds = viewport()) {
    if (
      !distance ||
      Math.abs(distance) > bounds.bottom - bounds.top ||
      !eligible() ||
      skimming
    ) {
      invalidate();
      return;
    }
    const direction = Math.sign(distance);
    const time = performance.now();
    cancelBaseline();
    const frame = inputFrame(direction, time, bounds);
    lastFrame = frame;
    intent = { direction, expires: time + intentLifetime, frame };
  }

  function addCoverage(target: TraversalTarget, coverage: number) {
    if (!coverage) return;
    const { id, fragmentId } = target;
    const existing = tentative.get(id)?.coverage ?? 0;
    tentative.set(id, {
      id,
      coverage: existing | coverage,
      ...(fragmentId === undefined ? {} : { fragmentId }),
    });
  }

  function recordMovement(delta: number, range: number) {
    motionTimer ??= window.setTimeout(afterMotion, motionInterval);
    motionDistance += Math.abs(delta);
    if (motionDistance <= range) return true;
    // Let short steps accumulate in one batch before treating the views as read.
    // This also filters a fast sweep made of individually small scroll events.
    tentative.clear();
    skimming = true;
    invalidate();
    return false;
  }

  function accumulate(
    before: TraversalFrame,
    after: TraversalFrame,
    delta: number,
  ) {
    for (const [id, current] of after.targets) {
      const previous = before.targets.get(id);
      if (!previous || !sameDocumentBounds(previous, current, delta)) continue;
      addCoverage(
        current,
        coverageInView(previous.box, before.viewport) |
          coverageInView(current.box, after.viewport),
      );
    }
  }

  function scrolled() {
    if (!intent || performance.now() > intent.expires || !eligible()) {
      invalidate();
      return;
    }
    const delta = readingScrollOffset(contents) - intent.frame.offset;
    if (!delta) return;
    const bounds = viewport();
    const before = intent.frame;
    const range = Math.min(
      before.viewport.bottom - before.viewport.top,
      bounds.bottom - bounds.top,
    );
    if (Math.sign(delta) !== intent.direction || Math.abs(delta) > range) {
      invalidate();
      return;
    }
    if (!recordMovement(delta, range)) return;
    const after = capture(bounds);
    intent.frame = after;
    lastFrame = after;
    accumulate(before, after, delta);
    if (intent.released) intent = undefined;
  }

  function onReadingSurface(event: Event) {
    const surface =
      readingScrollPane(contents) ?? contents.parentElement ?? contents;
    return event.target instanceof Node && surface.contains(event.target);
  }

  const options = { passive: true, signal };
  listenReadingScroll(contents, scrolled, signal);
  window.addEventListener(
    "wheel",
    (event) => {
      const bounds = viewport();
      start(
        onReadingSurface(event)
          ? wheelDistance(event, bounds.bottom - bounds.top)
          : 0,
        bounds,
      );
    },
    options,
  );
  window.addEventListener(
    "keydown",
    (event) => {
      if (!readingScrollPane(contents) || onReadingSurface(event))
        start(keyDirection(event));
    },
    options,
  );
  window.addEventListener(
    "touchstart",
    (event) => {
      intent = undefined;
      touchY =
        onReadingSurface(event) && event.touches.length === 1
          ? event.touches[0]?.clientY
          : undefined;
      if (touchY !== undefined && eligible()) {
        cancelBaseline();
        lastFrame = capture(viewport());
      } else invalidate();
    },
    options,
  );
  window.addEventListener(
    "touchmove",
    (event) => {
      const y =
        event.touches.length === 1 ? event.touches[0]?.clientY : undefined;
      start(touchY === undefined || y === undefined ? 0 : touchY - y);
      touchY = touchY === undefined ? undefined : y;
    },
    options,
  );
  window.addEventListener(
    "touchend",
    () => {
      if (touchY !== undefined && intent) {
        // The final movement and lift can reach the same browser frame.
        intent.expires = Math.min(
          intent.expires,
          performance.now() + touchReleaseLifetime,
        );
        intent.released = true;
      }
      touchY = undefined;
    },
    options,
  );
  window.addEventListener(
    "touchcancel",
    () => {
      touchY = undefined;
      invalidate();
    },
    options,
  );
  window.addEventListener("click", invalidate, options);
  return {
    invalidate,
    flush,
    close() {
      cancelBaseline();
      flush();
    },
  };
}
