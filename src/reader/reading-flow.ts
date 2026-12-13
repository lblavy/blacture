import { legacyOpeningContext, loadFragmentView } from "../fragment-preview";
import {
  listenReadingScroll,
  readingScrollOffset,
  readingViewport,
  scrollReadingBy,
  type ReadingViewport,
} from "./viewport";

type ConfigureFragment = (fragment: DocumentFragment) => void;
type Direction = -1 | 1;
type FragmentView = Awaited<ReturnType<typeof loadFragmentView>> & {
  index: number;
  id: string;
};

interface FlowSession {
  key: string;
  order: readonly string[];
  configure: ConfigureFragment;
  controller: AbortController;
  mounted: FragmentView[];
  ready: boolean;
  loadingDirection: Direction | undefined;
  queuedDirection: Direction | undefined;
  lastVisible?: string;
  explicitPosition?: boolean;
}

const limit = 5;
const loadDistance = 160;
const beforeProperty = "--reader-flow-before";
const afterProperty = "--reader-flow-after";

function visible(view: FragmentView, { top, bottom }: ReadingViewport) {
  const bounds = view.element.getBoundingClientRect();
  return bounds.bottom > top && bounds.top < bottom;
}

function edge(session: FlowSession, direction: Direction) {
  return direction > 0 ? session.mounted.at(-1)! : session.mounted[0]!;
}

function headingOnly(element: HTMLElement) {
  const title = element.querySelector("h1, h2, h3, h4, h5, h6");
  return (
    Boolean(title) &&
    !element.querySelector("img, table, hr") &&
    element.textContent.trim() === title?.textContent?.trim()
  );
}

function visiblePassage(
  session: FlowSession,
  { top, bottom }: ReadingViewport,
) {
  const line = (top + bottom) / 2;
  let closest: FragmentView | undefined;
  let nearest = Infinity;
  for (const view of session.mounted) {
    const bounds = view.element.getBoundingClientRect();
    if (bounds.bottom <= top || bounds.top >= bottom) continue;
    const distance = Math.max(bounds.top - line, line - bounds.bottom, 0);
    if (distance < nearest) {
      closest = view;
      nearest = distance;
    }
  }
  return closest;
}

async function settlePrependImages(element: HTMLElement) {
  for (const image of element.querySelectorAll<HTMLImageElement>("img")) {
    if (image.complete || typeof image.decode !== "function") continue;
    if (image.hasAttribute("width") && image.hasAttribute("height")) continue;
    await image.decode().catch(() => undefined);
  }
}

export function createReadingFlow(
  container: HTMLElement,
  toolbar: HTMLElement,
  onVisible: (fragmentId: string) => void,
) {
  const listeners = new AbortController();
  let current: FlowSession | undefined;
  let frame: number | undefined;
  let lastOffset = readingScrollOffset(container);
  let intended: Direction | undefined;
  let touchY: number | undefined;

  function clear() {
    if (frame !== undefined) window.cancelAnimationFrame(frame);
    frame = undefined;
    current?.controller.abort();
    for (const view of current?.mounted ?? []) view.dispose();
    current = undefined;
    intended = undefined;
    touchY = undefined;
    container.style.removeProperty(beforeProperty);
    container.style.removeProperty(afterProperty);
    lastOffset = readingScrollOffset(container);
  }

  function get(id: string) {
    return current?.mounted.find((view) => view.id === id)?.element;
  }

  function recordPosition(fragment?: string) {
    lastOffset = readingScrollOffset(container);
    if (current && fragment) {
      current.lastVisible = fragment;
      current.explicitPosition = true;
    }
  }

  function room(session: FlowSession, direction: Direction) {
    return (
      session.mounted.length < limit ||
      !visible(
        edge(session, direction > 0 ? -1 : 1),
        readingViewport(container, toolbar),
      )
    );
  }

  function updateRunways(session: FlowSession) {
    if (session.mounted.length < limit) return;
    const first = edge(session, -1);
    const last = edge(session, 1);
    const leading = first.element.getBoundingClientRect();
    const trailing = last.element.getBoundingClientRect();
    const { top, bottom } = readingViewport(container, toolbar);
    const viewport = bottom - top;
    // At the limit, a window of short passages needs space for an end to leave the viewport.
    const before =
      first.index > 0
        ? Math.ceil(viewport - (trailing.top - leading.top) + 1)
        : 0;
    const after =
      last.index < session.order.length - 1
        ? Math.ceil(viewport - (trailing.bottom - leading.bottom) + 1)
        : 0;
    container.style.setProperty(beforeProperty, `${Math.max(0, before)}px`);
    container.style.setProperty(afterProperty, `${Math.max(0, after)}px`);
  }

  async function load(session: FlowSession, id: string, index: number) {
    const view = await loadFragmentView(
      session.key,
      id,
      session.controller.signal,
      session.configure,
      legacyOpeningContext(session.order, index),
    );
    if (session.controller.signal.aborted) {
      view.dispose();
      return;
    }
    return { ...view, id, index };
  }

  function keepLocation(
    anchor: FragmentView | undefined,
    offset: number | undefined,
  ) {
    if (anchor && offset !== undefined) {
      const difference = anchor.element.getBoundingClientRect().top - offset;
      if (difference) scrollReadingBy(container, difference);
    }
    lastOffset = readingScrollOffset(container);
  }

  function preserveLocation(session: FlowSession, change: () => void) {
    const viewport = readingViewport(container, toolbar);
    const anchor = session.mounted.find((candidate) =>
      visible(candidate, viewport),
    );
    const offset = anchor?.element.getBoundingClientRect().top;
    change();
    keepLocation(anchor, offset);
  }

  function insert(
    session: FlowSession,
    view: FragmentView,
    direction: Direction,
  ) {
    preserveLocation(session, () => {
      const full = session.mounted.length === limit;
      if (direction > 0) {
        if (full) session.mounted.shift()?.dispose();
        session.mounted.push(view);
        container.append(view.element);
      } else {
        if (full) session.mounted.pop()?.dispose();
        session.mounted.unshift(view);
        container.prepend(view.element);
      }
      updateRunways(session);
    });
  }

  async function extend(session: FlowSession, direction: Direction) {
    const index = edge(session, direction).index + direction;
    const id = session.order[index];
    if (id === undefined) return false;
    if (!room(session, direction)) {
      // Font size and pane width can change the layout without resizing the window.
      preserveLocation(session, () => updateRunways(session));
      return false;
    }

    try {
      const view = await load(session, id, index);
      if (!view) return false;
      if (direction < 0 && !session.queuedDirection)
        await settlePrependImages(view.element);
      if (
        session.queuedDirection ||
        session.controller.signal.aborted ||
        !room(session, direction)
      ) {
        view.dispose();
        return false;
      }
      insert(session, view, direction);
      return true;
    } catch {
      // A failed neighbor leaves the open passage readable. Explicit navigation can show the error.
      return false;
    }
  }

  async function fillReadingArea(
    session: FlowSession,
    direction: Direction,
    opening = false,
  ) {
    while (
      !session.controller.signal.aborted &&
      !session.queuedDirection &&
      (!opening || session.mounted.length < limit) &&
      needsNeighbor(session, direction)
    ) {
      if (!(await extend(session, direction))) return;
    }
  }

  async function fillAfterMovement(session: FlowSession, direction: Direction) {
    if (session.loadingDirection) {
      session.queuedDirection =
        session.loadingDirection === direction ? undefined : direction;
      return;
    }
    let next: Direction | undefined = direction;
    while (next && !session.controller.signal.aborted) {
      session.loadingDirection = next;
      session.queuedDirection = undefined;
      await fillReadingArea(session, next);
      next = session.queuedDirection;
    }
    session.loadingDirection = undefined;
  }

  async function open(
    key: string,
    id: string,
    order: readonly string[],
    configure: ConfigureFragment,
  ) {
    const mounted = current?.key === key ? get(id) : undefined;
    if (mounted) return mounted;
    clear();
    const index = order.indexOf(id);
    if (index < 0) return;

    const session: FlowSession = {
      key,
      order,
      configure,
      controller: new AbortController(),
      mounted: [],
      ready: false,
      loadingDirection: undefined,
      queuedDirection: undefined,
    };
    current = session;
    try {
      const view = await load(session, id, index);
      if (!view) return;
      session.mounted.push(view);
      container.append(view.element);
      await fillReadingArea(session, 1, true);
      if (session.controller.signal.aborted) return;
      session.ready = true;
      return view.element;
    } catch (error) {
      if (session.controller.signal.aborted) return;
      clear();
      throw error;
    }
  }

  function needsNeighbor(session: FlowSession, direction: Direction) {
    const element = edge(session, direction).element;
    const bounds = element.getBoundingClientRect();
    const { top, bottom } = readingViewport(container, toolbar);
    if (direction < 0)
      return bounds.width > 0 && top - bounds.top <= loadDistance;
    return (
      (bounds.width > 0 && bounds.bottom <= bottom + loadDistance) ||
      element.dataset.legacyOpening === "true" ||
      headingOnly(element)
    );
  }

  function publishPassage(session: FlowSession) {
    const passage = visiblePassage(
      session,
      readingViewport(container, toolbar),
    );
    if (passage && passage.id !== session.lastVisible) {
      session.lastVisible = passage.id;
      onVisible(passage.id);
    }
  }

  function scrolled() {
    frame = undefined;
    const offset = readingScrollOffset(container);
    const delta = offset - lastOffset;
    lastOffset = offset;
    const direction = delta ? (delta > 0 ? 1 : -1) : intended;
    intended = undefined;
    const session = current;
    if (!session?.ready || !direction) return;
    if (delta) {
      session.explicitPosition = false;
      publishPassage(session);
    }
    if (current === session) void fillAfterMovement(session, direction);
  }

  function queueFrame() {
    frame ??= window.requestAnimationFrame(scrolled);
  }

  function recordIntent(amount: number) {
    if (!amount) return;
    intended = amount > 0 ? 1 : -1;
    queueFrame();
  }

  function onReadingSurface(event: Event) {
    return (
      event.target instanceof Node &&
      (container.parentElement ?? container).contains(event.target)
    );
  }

  const options = { passive: true, signal: listeners.signal };
  listenReadingScroll(container, queueFrame, listeners.signal);
  window.addEventListener(
    "wheel",
    (event) => {
      if (!event.ctrlKey && onReadingSurface(event)) recordIntent(event.deltaY);
    },
    options,
  );
  window.addEventListener(
    "touchstart",
    (event) => {
      touchY =
        onReadingSurface(event) && event.touches.length === 1
          ? event.touches[0]?.clientY
          : undefined;
    },
    options,
  );
  window.addEventListener(
    "touchmove",
    (event) => {
      if (touchY === undefined || event.touches.length !== 1) return;
      const y = event.touches[0]!.clientY;
      if (Math.abs(touchY - y) < 6) return;
      recordIntent(touchY - y);
      touchY = y;
    },
    options,
  );
  function reflow() {
    const session = current;
    if (!session?.ready) return;
    preserveLocation(session, () => updateRunways(session));
    recordIntent(1);
  }

  window.addEventListener("resize", reflow, options);

  function dispose() {
    listeners.abort();
    clear();
  }

  async function fillRestoredViewport(direction: Direction) {
    const session = current;
    if (!session?.ready) return false;
    const before = edge(session, direction);
    lastOffset = readingScrollOffset(container);
    await fillAfterMovement(session, direction);
    return current === session && before !== edge(session, direction);
  }

  async function includeFollowing(id: string) {
    const session = current;
    if (!session?.ready || get(id) || session.loadingDirection) return;
    const target = session.order.indexOf(id);
    if (target <= edge(session, 1).index) return;
    const allowed = Math.min(target, edge(session, 1).index + limit - 1);
    session.loadingDirection = 1;
    try {
      while (current === session && edge(session, 1).index < allowed) {
        if (!(await extend(session, 1))) break;
      }
    } finally {
      session.loadingDirection = undefined;
    }
  }

  return {
    open,
    clear,
    dispose,
    get,
    recordPosition,
    reflow,
    fillRestoredViewport,
    includeFollowing,
    hasExplicitPosition: () => current?.explicitPosition === true,
  };
}
