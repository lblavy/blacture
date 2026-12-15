import type { ReadingPosition } from "../domain/progress";
import type { ReadingTabPosition } from "../domain/reading-tabs";
import { setStatusMessage } from "../status-message";
import { readManifest, type Manifest } from "../storage";
import { mountComparisonSplit } from "./comparison-split";
import type { CrossBookPane, startReader } from "./index";
import { createPassageHistory } from "./passage-history";
import { createReadingFlow } from "./reading-flow";
import { readerLayoutChanged } from "./reading-observer";
import {
  clickedLink,
  externalUrl,
  focusPosition,
  getDestination,
  isPlainClick,
  openContainingDetails,
  prepareReferences,
} from "./references";
import { captureTabPosition, restoreTabPosition } from "./tab-position";

type Layout = "single" | "side" | "stack";
type SplitLayout = Exclude<Layout, "single">;
type View = "primary" | "secondary";

interface ComparisonControls {
  layout: HTMLElement;
  header: HTMLElement;
  primary: HTMLElement;
  primaryContents: HTMLElement;
  primarySheet: HTMLElement;
  panes: HTMLElement;
  divider: HTMLElement;
  secondary: HTMLElement;
  secondaryContents: HTMLElement;
  secondarySheet: HTMLElement;
  title: HTMLElement;
  status: HTMLElement;
  switchView: HTMLButtonElement;
  resume: HTMLButtonElement;
  layoutMenu: HTMLDetailsElement;
  viewControls: HTMLElement;
  primaryTab: HTMLButtonElement;
  secondaryTab: HTMLButtonElement;
  mainTools: readonly (HTMLDetailsElement | HTMLButtonElement)[];
}

interface ComparisonSession {
  primaryManifest: Manifest;
  primaryTitles: Map<string, string>;
  secondaryManifest: Manifest;
  secondaryOrder: string[];
  secondaryTitles: Map<string, string>;
  crossBook: boolean;
  primary: ReadingTabPosition;
  secondary: ReadingTabPosition;
  secondaryAnchor: string | undefined;
  visible: string;
  history: ReturnType<typeof createPassageHistory>;
  searchOrigin?: ReadingTabPosition;
  searchResult?: ReadingTabPosition;
}

interface ComparisonPage {
  manifest: Manifest;
  position: ReadingTabPosition;
  anchor?: string | undefined;
}

interface CrossBookLifecycle {
  startCrossBook: () => boolean;
  finishCrossBook: (
    destination?: ReadingTabPosition,
    readerChanging?: boolean,
  ) => Promise<void> | void;
}

function isLayout(value: string | undefined): value is Layout {
  return value === "single" || value === "side" || value === "stack";
}

function fragmentTitles(manifest: Manifest) {
  return new Map(
    manifest.sections.flatMap(({ title, fragmentIds }) =>
      fragmentIds.map((fragment) => [fragment, title] as const),
    ),
  );
}

function createSession(
  primary: ComparisonPage,
  secondary = primary,
): ComparisonSession {
  const crossBook =
    primary.position.editionKey !== secondary.position.editionKey;
  const primaryTitles = fragmentTitles(primary.manifest);
  return {
    primaryManifest: primary.manifest,
    primaryTitles,
    secondaryManifest: secondary.manifest,
    secondaryOrder: secondary.manifest.sections.flatMap(
      (section) => section.fragmentIds,
    ),
    secondaryTitles: crossBook
      ? fragmentTitles(secondary.manifest)
      : primaryTitles,
    crossBook,
    primary: primary.position,
    secondary: secondary.position,
    secondaryAnchor: undefined,
    visible: secondary.position.fragmentId,
    history: createPassageHistory(),
  };
}

function passagePosition(
  editionKey: string,
  fragmentId: string,
): ReadingTabPosition {
  return {
    editionKey,
    fragmentId,
    blockHeight: 0,
    offsetPx: 0,
    offsetRatio: 0,
  };
}

async function readComparisonPage(
  position: ReadingTabPosition,
  signal: AbortSignal,
  anchor?: string,
) {
  const manifest = await readManifest(position.editionKey, signal);
  if (!manifest) return;
  const order = manifest.sections.flatMap((section) => section.fragmentIds);
  const first = order[0];
  if (first === undefined) return;
  if (order.includes(position.fragmentId))
    return { manifest, position, anchor };
  return { manifest, position: passagePosition(position.editionKey, first) };
}

function savedReference(view: HTMLElement, anchor?: string, block?: string) {
  if (anchor) {
    const id = `consultation-${anchor}`;
    const node = Array.from(
      view.querySelectorAll<HTMLElement>("[id], [data-reader-reference]"),
    ).find(
      (element) =>
        element.id === id || element.dataset.readerReference === anchor,
    );
    if (node) return { node, target: { anchor: node.id || anchor } };
  }
  if (!block) return;
  const node = Array.from(
    view.querySelectorAll<HTMLElement>("[data-block-id]"),
  ).find((element) => element.dataset.blockId === block);
  return node ? { node, target: { block } } : undefined;
}

export function mountReadingComparison(
  controls: ComparisonControls,
  reader: ReturnType<typeof startReader>,
  lifecycle?: CrossBookLifecycle,
) {
  let session: ComparisonSession | undefined;
  let active: View = "primary";
  let layout: Layout = "single";
  let operation = 0;
  let loadingSecondary = false;
  let pendingCrossBook: AbortController | undefined;
  const hiddenTools = new Map<HTMLElement, HTMLElement["hidden"]>();
  const flow = createReadingFlow(
    controls.secondaryContents,
    controls.header,
    onSecondaryVisible,
  );
  const setSplit = mountComparisonSplit({
    panes: controls.panes,
    divider: controls.divider,
    capturePosition: captureResizePositions,
    adjusting(active) {
      controls.panes.toggleAttribute("data-comparison-resizing", active);
      resetReadingMeasurement();
    },
    settled() {
      reader.reflowComparisonViewport();
      flow.reflow();
    },
  });

  function resetReadingMeasurement() {
    controls.primaryContents.dispatchEvent(new Event(readerLayoutChanged));
  }

  function captureResizePositions() {
    const current = session;
    const restorePrimary = reader.captureComparisonResizePosition();
    const request = operation;
    const secondary =
      current && !loadingSecondary ? captureSecondary(current) : undefined;
    return () => {
      if (!current || current !== session) return;
      restorePrimary?.();
      if (secondary && request === operation) {
        const view = flow.get(secondary.fragmentId);
        if (view) restoreTabPosition(view, controls.header, secondary);
        flow.recordPosition();
      }
      resetReadingMeasurement();
    };
  }

  function onSecondaryVisible(fragment: string) {
    if (!session) return;
    session.visible = fragment;
    displayTitles();
    publishTarget();
  }

  function shown(view: View) {
    return layout !== "single" || active === view;
  }

  function captureSecondary(current: ComparisonSession) {
    if (!shown("secondary") || !flow.get(current.visible))
      return current.secondary;
    return captureTabPosition(
      controls.secondaryContents,
      controls.header,
      current.secondary.editionKey,
      current.visible,
      flow.hasExplicitPosition(),
    );
  }

  function remember(current: ComparisonSession) {
    if (shown("primary"))
      current.primary =
        reader.comparisonSnapshot()?.position ?? current.primary;
    current.secondary = captureSecondary(current);
  }

  function displayTitles() {
    if (!session) return;
    const primaryBook = session.primaryManifest.title;
    const secondaryBook = session.secondaryManifest.title;
    const primary =
      session.primaryTitles.get(session.primary.fragmentId) || primaryBook;
    const secondary =
      session.secondaryTitles.get(session.visible) || secondaryBook;
    controls.title.textContent = secondary;
    setViewTitle(
      controls.primaryTab,
      primary,
      "Lecture",
      session.crossBook ? primaryBook : undefined,
    );
    setViewTitle(
      controls.secondaryTab,
      secondary,
      "Consultation",
      session.crossBook ? secondaryBook : undefined,
    );
    const other = active === "primary" ? secondary : primary;
    controls.switchView.setAttribute("aria-label", `Afficher ${other}`);
    controls.switchView.title = `Afficher ${other}`;
  }

  function setViewTitle(
    button: HTMLButtonElement,
    title: string,
    role: string,
    book?: string,
  ) {
    button.textContent = book ?? title;
    button.title = book ? `${book} · ${title}` : title;
    button.setAttribute(
      "aria-label",
      book ? button.title : `${role} · ${title}`,
    );
  }

  function publishTarget() {
    const current = session;
    controls.resume.disabled =
      !current ||
      (active === "primary"
        ? !current.crossBook
        : loadingSecondary || !flow.get(current.visible));
    if (!current || active === "primary") {
      reader.setComparisonOutline();
      reader.setComparisonHistory();
      return;
    }
    reader.setComparisonOutline({
      fragmentId: current.visible,
      ...(current.crossBook
        ? {
            editionKey: current.secondary.editionKey,
            manifest: current.secondaryManifest,
          }
        : {}),
      jump: (fragment) => void jump(fragment),
    });
    reader.setComparisonHistory({
      back: () => followHistory(-1),
      forward: () => followHistory(1),
      canBack: !loadingSecondary && current.history.canMove(-1),
      canForward: !loadingSecondary && current.history.canMove(1),
    });
  }

  function setViewState() {
    controls.layout.dataset.comparisonLayout = layout;
    controls.layout.dataset.comparisonView = active;
    setSplit(layout === "single" ? undefined : layout);
    reflectLayout(layout);
    controls.primary.dataset.comparisonActive = String(active === "primary");
    controls.secondary.dataset.comparisonActive = String(
      active === "secondary",
    );
    controls.primary.toggleAttribute(
      "data-reader-scroll-inactive",
      active !== "primary",
    );
    controls.primaryTab.setAttribute(
      "aria-pressed",
      String(active === "primary"),
    );
    controls.secondaryTab.setAttribute(
      "aria-pressed",
      String(active === "secondary"),
    );
    displayTitles();
    if (session?.crossBook)
      reader.setCrossBookTools(
        comparisonTools(session),
        active === "secondary",
      );
    publishTarget();
    resetReadingMeasurement();
  }

  function reflectLayout(value: Layout | "normal") {
    const crossBook = session?.crossBook === true;
    controls.layoutMenu.dataset.layout = value;
    controls.layoutMenu.toggleAttribute(
      "data-cross-book-comparison",
      crossBook,
    );
    controls.layout.toggleAttribute("data-cross-book-comparison", crossBook);
    controls.switchView.hidden = crossBook;
    labelButton(
      controls.resume,
      crossBook ? "Ouvrir ce passage dans son onglet" : "Reprendre ici",
    );
    for (const button of controls.layoutMenu.querySelectorAll<HTMLButtonElement>(
      "[data-comparison-option]",
    )) {
      const option = button.dataset.comparisonOption;
      button.setAttribute("aria-pressed", String(option === value));
      if (option === "single") button.hidden = crossBook;
      if (option === "normal")
        labelButton(button, crossBook ? "Fermer la comparaison" : "Normal");
    }
  }

  function labelButton(button: HTMLButtonElement, label: string) {
    button.setAttribute("aria-label", label);
    button.title = label;
  }

  function hideCrossBookTools() {
    for (const tool of controls.mainTools) {
      if (tool instanceof HTMLDetailsElement) tool.open = false;
      else {
        hiddenTools.set(tool, tool.hidden);
        tool.hidden = true;
      }
    }
  }

  function restoreCrossBookTools() {
    for (const [tool, wasHidden] of hiddenTools) tool.hidden = wasHidden;
    hiddenTools.clear();
  }

  function configure(current: ComparisonSession, fragment: DocumentFragment) {
    prepareReferences(
      fragment,
      current.secondary.editionKey,
      current.secondaryManifest.destinations,
    );
    // Both views can show the same fragment, with different DOM identifiers.
    for (const element of fragment.querySelectorAll<HTMLElement>("[id]"))
      element.id = `consultation-${element.id}`;
  }

  function placeSecondary(
    view: HTMLElement,
    position: ReadingTabPosition,
    anchor: string | undefined,
    focus: boolean,
  ) {
    const reference = savedReference(view, anchor, position.blockId);
    if (reference) openContainingDetails(reference.node);
    if (restoreTabPosition(view, controls.header, position)) return true;
    const heading =
      view.querySelector<HTMLElement>("h1,h2,h3,h4,h5,h6") ?? view;
    if (focus) {
      focusPosition(view, heading, {
        book: position.editionKey,
        ...reference?.target,
      });
    } else
      (reference?.node ?? heading).scrollIntoView?.({
        block: reference ? "center" : "start",
      });
    return reference !== undefined;
  }

  async function restoreSecondaryViewport(
    view: HTMLElement,
    position: ReadingTabPosition,
    anchor: string | undefined,
    request: number,
    keepFocus: boolean | undefined,
  ) {
    const focus = !keepFocus && active === "secondary";
    if (!placeSecondary(view, position, anchor, focus)) return;
    const grew = await flow.fillRestoredViewport(
      position.offsetPx < 0 ? -1 : 1,
    );
    if (grew && request === operation)
      placeSecondary(view, position, anchor, focus);
  }

  async function showSecondary(
    position: ReadingTabPosition,
    anchor?: string,
    keepFocus?: true,
  ) {
    const current = session;
    if (!current) return false;
    const request = ++operation;
    loadingSecondary = true;
    publishTarget();
    try {
      const view = await flow.open(
        position.editionKey,
        position.fragmentId,
        current.secondaryOrder,
        (fragment) => configure(current, fragment),
      );
      if (!view || request !== operation || session !== current) return false;
      current.visible = position.fragmentId;
      current.secondary = position;
      current.secondaryAnchor = anchor;
      if (shown("secondary")) {
        await restoreSecondaryViewport(
          view,
          position,
          anchor,
          request,
          keepFocus,
        );
        if (request !== operation) return false;
        flow.recordPosition(position.fragmentId);
        flow.reflow();
        current.secondary = captureSecondary(current);
        current.secondaryAnchor = undefined;
      }
      setStatusMessage(controls.status, "");
      displayTitles();
      return true;
    } catch {
      if (request === operation)
        setStatusMessage(
          controls.status,
          "Impossible d’ouvrir ce passage.",
          true,
        );
      return false;
    } finally {
      if (request === operation) {
        loadingSecondary = false;
        publishTarget();
      }
    }
  }

  async function jump(fragment: string, anchor?: string, blockId?: string) {
    const current = session;
    if (!current || !current.secondaryTitles.has(fragment)) return;
    const origin = captureSecondary(current);
    const position = {
      ...passagePosition(current.secondary.editionKey, fragment),
      blockId,
    };
    if ((await showSecondary(position, anchor)) && current === session) {
      current.history.record(
        { position: origin, trail: [] },
        { position: current.secondary, trail: [] },
      );
      publishTarget();
    }
  }

  function comparisonTools(current: ComparisonSession): CrossBookPane {
    const key = current.secondary.editionKey;
    async function show(position: ReadingPosition, keepFocus: boolean) {
      if (session !== current) return;
      const { fragmentId, anchor, blockId } = position;
      if (keepFocus) {
        current.searchOrigin ??= captureSecondary(current);
        if (current.visible !== fragmentId || !flow.get(fragmentId)) {
          const opened = await showSecondary(
            passagePosition(key, fragmentId),
            undefined,
            true,
          );
          if (!opened) return;
        }
      } else await jump(fragmentId, anchor, blockId);
      if (session === current) return flow.get(fragmentId);
      return undefined;
    }
    return {
      key,
      manifest: current.secondaryManifest,
      contents: controls.secondaryContents,
      column: controls.secondary,
      sheet: controls.secondarySheet,
      current: () => current.visible,
      preferCurrent: flow.hasExplicitPosition,
      show,
      includeFollowing: flow.includeFollowing,
      positionChanged: (fragment) => flow.recordPosition(fragment),
      searchResult(fragment) {
        flow.recordPosition(fragment);
        current.searchResult = captureSecondary(current);
      },
      commitSearch() {
        const { searchOrigin, searchResult } = current;
        delete current.searchOrigin;
        delete current.searchResult;
        if (!searchOrigin || !searchResult || current !== session) return;
        current.history.record(
          { position: searchOrigin, trail: [] },
          { position: searchResult, trail: [] },
        );
        publishTarget();
      },
      typographyChanged() {
        flow.recordPosition();
        controls.secondaryContents.dispatchEvent(
          new Event(readerLayoutChanged),
        );
      },
    };
  }

  function followHistory(direction: -1 | 1) {
    const current = session;
    if (!current || loadingSecondary) return;
    const entry = current.history.move(direction, {
      position: captureSecondary(current),
      trail: [],
    });
    if (entry) void showSecondary(entry.position);
  }

  function restoreVisible(current: ComparisonSession) {
    if (shown("primary")) void reader.restoreComparisonPrimary(current.primary);
    if (shown("secondary") && !loadingSecondary)
      void showSecondary(current.secondary, current.secondaryAnchor);
  }

  function select(view: View) {
    const current = session;
    if (!current || active === view) return;
    remember(current);
    active = view;
    setViewState();
    if (layout === "single") restoreVisible(current);
  }

  function changeLayout(value: Layout) {
    const current = session;
    if (
      !current ||
      layout === value ||
      (current.crossBook && value === "single")
    )
      return;
    remember(current);
    layout = value;
    setViewState();
    restoreVisible(current);
  }

  function start(value: Layout) {
    const snapshot = reader.comparisonSnapshot();
    if (!snapshot) return;
    const current = createSession(snapshot);
    reveal(current, value);
    restoreVisible(current);
  }

  function reveal(current: ComparisonSession, value: Layout) {
    session = current;
    layout = value;
    active = current.crossBook ? "primary" : "secondary";
    controls.primary.setAttribute("data-reader-scroll-pane", "");
    controls.secondary.hidden = false;
    controls.viewControls.hidden = false;
    if (current.crossBook) hideCrossBookTools();
    setViewState();
  }

  async function openCrossBook(
    position: ReadingTabPosition,
    value: SplitLayout,
    signal?: AbortSignal,
    anchor?: string,
  ) {
    const source = reader.comparisonSnapshot()?.position.editionKey;
    if (!source || source === position.editionKey || session?.crossBook)
      return false;
    cancelCrossBookOpening();
    const request = new AbortController();
    pendingCrossBook = request;
    const opening = signal
      ? AbortSignal.any([signal, request.signal])
      : request.signal;
    try {
      const target = await readComparisonPage(position, opening, anchor);
      return target
        ? await showCrossBook(source, target, value, opening)
        : false;
    } catch {
      return false;
    } finally {
      if (pendingCrossBook === request) pendingCrossBook = undefined;
    }
  }

  function cancelCrossBookOpening() {
    pendingCrossBook?.abort();
  }

  function crossBookSource(source: string, signal: AbortSignal) {
    const snapshot = reader.comparisonSnapshot();
    return !signal.aborted && snapshot?.position.editionKey === source
      ? snapshot
      : undefined;
  }

  async function showCrossBook(
    source: string,
    target: ComparisonPage,
    value: SplitLayout,
    signal: AbortSignal,
  ) {
    if (signal.aborted) return false;
    if (session) await close();
    const primary = crossBookSource(source, signal);
    if (!primary || !lifecycle?.startCrossBook()) return false;
    const current = createSession(primary, target);
    reveal(current, value);
    const [opened] = await Promise.all([
      showSecondary(current.secondary, target.anchor),
      reader.restoreComparisonPrimary(current.primary),
    ]).catch(() => [false]);
    if (session !== current) return false;
    if (opened && !signal.aborted) return true;
    await close();
    return false;
  }

  async function close(restore = true, destination?: ReadingTabPosition) {
    const current = session;
    if (!current) return;
    if (restore) remember(current);
    session = undefined;
    operation++;
    loadingSecondary = false;
    flow.clear();
    controls.secondary.hidden = true;
    controls.viewControls.hidden = true;
    controls.layoutMenu.open = false;
    setSplit(undefined);
    reflectLayout("normal");
    delete controls.layout.dataset.comparisonLayout;
    delete controls.layout.dataset.comparisonView;
    delete controls.primary.dataset.comparisonActive;
    delete controls.secondary.dataset.comparisonActive;
    controls.primary.removeAttribute("data-reader-scroll-pane");
    controls.primary.removeAttribute("data-reader-scroll-inactive");
    setStatusMessage(controls.status, "");
    if (current.crossBook) {
      restoreCrossBookTools();
      reader.setCrossBookTools();
      copyTypography();
    }
    publishTarget();
    resetReadingMeasurement();
    if (current.crossBook)
      await lifecycle?.finishCrossBook(destination, !restore);
    else if (restore) await reader.restoreComparisonPrimary(current.primary);
  }

  function copyTypography() {
    if (session?.crossBook) return;
    for (const name of ["data-font-family", "data-line-spacing"]) {
      const value = controls.primaryContents.getAttribute(name);
      if (value) controls.secondaryContents.setAttribute(name, value);
    }
    controls.secondaryContents.style.setProperty(
      "--reader-font-size",
      controls.primaryContents.style.getPropertyValue("--reader-font-size"),
    );
    controls.secondarySheet.style.setProperty(
      "--reader-sheet-max-width",
      controls.primarySheet.style.getPropertyValue("--reader-sheet-max-width"),
    );
  }

  controls.switchView.addEventListener("click", () =>
    select(active === "primary" ? "secondary" : "primary"),
  );
  controls.primaryTab.addEventListener("click", () => select("primary"));
  controls.secondaryTab.addEventListener("click", () => select("secondary"));
  controls.resume.addEventListener("click", async () => {
    const current = session;
    if (!current || controls.resume.disabled) return;
    const position =
      active === "primary"
        ? reader.comparisonSnapshot()?.position
        : captureSecondary(current);
    if (!position) return;
    if (current.crossBook) return close(true, position);
    await close();
    await reader.adoptComparisonPosition(position);
  });
  controls.layoutMenu.addEventListener("click", ({ target }) => {
    const button =
      target instanceof Element
        ? target.closest<HTMLElement>("[data-comparison-option]")
        : null;
    const value = button?.dataset.comparisonOption;
    if (value === "normal") {
      cancelCrossBookOpening();
      void close();
    } else if (!isLayout(value)) return;
    else if (session) changeLayout(value);
    else {
      cancelCrossBookOpening();
      start(value);
    }
    controls.layoutMenu.open = false;
    controls.layoutMenu
      .querySelector("summary")
      ?.focus({ preventScroll: true });
  });
  for (const [pane, view] of [
    [controls.primary, "primary"],
    [controls.secondary, "secondary"],
  ] as const) {
    for (const event of ["pointerdown", "wheel", "focusin"])
      pane.addEventListener(event, () => select(view), { passive: true });
  }
  for (const tool of controls.mainTools) {
    if (tool instanceof HTMLDetailsElement)
      tool.addEventListener("toggle", () => {
        const keepView = tool.hasAttribute("data-keep-comparison-view");
        tool.removeAttribute("data-keep-comparison-view");
        if (tool.open && !keepView && !session?.crossBook) select("primary");
      });
    else
      tool.addEventListener("click", () => select("primary"), {
        capture: true,
      });
  }
  controls.secondaryContents.addEventListener("click", (event) => {
    const link = clickedLink(event);
    if (!link || !isPlainClick(event) || !session) return;
    event.preventDefault();
    if (link.dataset.targetAnchor !== undefined) {
      const destination = getDestination(
        session.secondaryManifest.destinations,
        link.dataset.targetAnchor,
      );
      if (destination) void jump(destination.fragmentId, destination.elementId);
    } else {
      const url = externalUrl(link);
      if (url) window.open(url, "_blank", "noopener,noreferrer");
    }
  });
  controls.secondaryContents.addEventListener("keydown", (event) => {
    const link = clickedLink(event);
    if (event.key !== "Enter" || link?.dataset.externalUrl === undefined)
      return;
    event.preventDefault();
    const url = externalUrl(link);
    if (url) window.open(url, "_blank", "noopener,noreferrer");
  });
  const observer = new MutationObserver(copyTypography);
  observer.observe(controls.primaryContents, {
    attributes: true,
    attributeFilter: ["style", "data-font-family", "data-line-spacing"],
  });
  observer.observe(controls.primarySheet, {
    attributes: true,
    attributeFilter: ["style"],
  });
  copyTypography();
  return {
    openCrossBook,
    comparedEdition: () =>
      session?.crossBook ? session.secondary.editionKey : undefined,
    async closeCrossBook() {
      if (session?.crossBook) await close();
    },
    beforeReaderChange() {
      cancelCrossBookOpening();
      return close(false);
    },
    captureViewport: () => (session ? captureResizePositions() : undefined),
    primaryPositionChanged() {
      if (!session || !shown("primary")) return;
      session.primary =
        reader.comparisonSnapshot()?.position ?? session.primary;
      displayTitles();
    },
  };
}
