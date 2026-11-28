import { loadFragmentView } from "../fragment-preview";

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
  loading: boolean;
  lastVisible?: string;
}

const limit = 5;
const loadDistance = 160;

function visible(view: FragmentView, top: number) {
  const bounds = view.element.getBoundingClientRect();
  return bounds.bottom > top && bounds.top < window.innerHeight;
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

function pageFitsOnScreen() {
  const { clientHeight, scrollHeight } = document.documentElement;
  return clientHeight > 0 && scrollHeight <= clientHeight;
}

function visiblePassage(session: FlowSession, top: number) {
  const focused = document.activeElement;
  if (focused instanceof HTMLElement) {
    const selected = session.mounted.find(({ element }) =>
      element.contains(focused),
    );
    const bounds = focused.getBoundingClientRect();
    if (selected && bounds.bottom > top && bounds.top < window.innerHeight)
      return selected;
  }
  return session.mounted.find((view) => visible(view, top));
}

export function createReadingFlow(
  container: HTMLElement,
  toolbar: HTMLElement,
  onVisible: (fragmentId: string) => void,
) {
  const listeners = new AbortController();
  let current: FlowSession | undefined;
  let frame: number | undefined;
  let lastOffset = window.scrollY;

  function clear() {
    if (frame !== undefined) window.cancelAnimationFrame(frame);
    frame = undefined;
    current?.controller.abort();
    for (const view of current?.mounted ?? []) view.dispose();
    current = undefined;
    lastOffset = window.scrollY;
  }

  function get(id: string) {
    return current?.mounted.find((view) => view.id === id)?.element;
  }

  function recordPosition() {
    lastOffset = window.scrollY;
  }

  function viewportTop() {
    return Math.max(0, toolbar.getBoundingClientRect().bottom);
  }

  function room(session: FlowSession, direction: Direction) {
    return (
      session.mounted.length < limit ||
      !visible(edge(session, direction > 0 ? -1 : 1), viewportTop())
    );
  }

  async function load(session: FlowSession, id: string, index: number) {
    const otherOpeningFragment = session.order[index === 0 ? 1 : 0];
    const legacyOpening =
      index < 2 && otherOpeningFragment
        ? ({
            kind: index === 0 ? "opening" : "closing",
            siblingId: otherOpeningFragment,
          } as const)
        : undefined;
    const view = await loadFragmentView(
      session.key,
      id,
      session.controller.signal,
      session.configure,
      legacyOpening,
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
      if (difference) window.scrollBy({ top: difference, behavior: "instant" });
    }
    lastOffset = window.scrollY;
  }

  function insert(
    session: FlowSession,
    view: FragmentView,
    direction: Direction,
  ) {
    const anchor = session.mounted.find((candidate) =>
      visible(candidate, viewportTop()),
    );
    const offset = anchor?.element.getBoundingClientRect().top;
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
    keepLocation(anchor, offset);
  }

  async function extend(session: FlowSession, direction: Direction) {
    if (session.loading || !room(session, direction)) return;
    const index = edge(session, direction).index + direction;
    const id = session.order[index];
    if (id === undefined) return;

    session.loading = true;
    try {
      const view = await load(session, id, index);
      if (!view) return;
      if (room(session, direction)) insert(session, view, direction);
      else view.dispose();
    } catch {
      // A failed neighbor leaves the open passage readable. Explicit navigation can show the error.
    } finally {
      session.loading = false;
    }
  }

  async function fillReadingArea(session: FlowSession) {
    while (
      !session.controller.signal.aborted &&
      session.mounted.length < limit
    ) {
      const previous = edge(session, 1);
      if (
        previous.element.dataset.legacyOpening !== "true" &&
        !headingOnly(previous.element) &&
        !pageFitsOnScreen()
      )
        return;
      await extend(session, 1);
      if (edge(session, 1) === previous) return;
    }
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
      loading: false,
    };
    current = session;
    try {
      const view = await load(session, id, index);
      if (!view) return;
      session.mounted.push(view);
      container.append(view.element);
      await fillReadingArea(session);
      if (session.controller.signal.aborted) return;
      session.ready = true;
      return view.element;
    } catch (error) {
      if (session.controller.signal.aborted) return;
      clear();
      throw error;
    }
  }

  function nearEdge(session: FlowSession, direction: Direction, top: number) {
    const bounds = edge(session, direction).element.getBoundingClientRect();
    return direction > 0
      ? bounds.bottom - window.innerHeight <= loadDistance
      : top - bounds.top <= loadDistance;
  }

  function scrolled() {
    frame = undefined;
    const offset = window.scrollY;
    const delta = offset - lastOffset;
    lastOffset = offset;
    const session = current;
    if (!session?.ready || !delta) return;
    const top = viewportTop();
    const passage = visiblePassage(session, top);
    if (passage && passage.id !== session.lastVisible) {
      session.lastVisible = passage.id;
      onVisible(passage.id);
    }
    if (current !== session) return;
    const direction = delta > 0 ? 1 : -1;
    if (nearEdge(session, direction, top)) {
      void extend(session, direction).then(async () => {
        if (direction > 0 && current === session)
          await fillReadingArea(session);
      });
    }
  }

  window.addEventListener(
    "scroll",
    () => {
      frame ??= window.requestAnimationFrame(scrolled);
    },
    { passive: true, signal: listeners.signal },
  );

  function dispose() {
    listeners.abort();
    clear();
  }

  return { open, clear, dispose, get, recordPosition };
}
