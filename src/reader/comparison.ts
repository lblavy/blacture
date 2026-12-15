import type { ReadingTabPosition } from "../domain/reading-tabs";
import { setStatusMessage } from "../status-message";
import type { Manifest } from "../storage";
import { mountComparisonSplit } from "./comparison-split";
import type { startReader } from "./index";
import { createPassageHistory } from "./passage-history";
import { createReadingFlow } from "./reading-flow";
import { readerLayoutChanged } from "./reading-observer";
import {
  clickedLink,
  externalUrl,
  focusPosition,
  getDestination,
  isPlainClick,
  prepareReferences,
} from "./references";
import { captureTabPosition, restoreTabPosition } from "./tab-position";

type Layout = "single" | "side" | "stack";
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
  manifest: Manifest;
  order: string[];
  titles: Map<string, string>;
  primary: ReadingTabPosition;
  secondary: ReadingTabPosition;
  secondaryAnchor: string | undefined;
  visible: string;
  history: ReturnType<typeof createPassageHistory>;
}

function isLayout(value: string | undefined): value is Layout {
  return value === "single" || value === "side" || value === "stack";
}

function createSession(
  manifest: Manifest,
  position: ReadingTabPosition,
): ComparisonSession {
  return {
    manifest,
    order: manifest.sections.flatMap((section) => section.fragmentIds),
    titles: new Map(
      manifest.sections.flatMap(({ title, fragmentIds }) =>
        fragmentIds.map((fragment) => [fragment, title] as const),
      ),
    ),
    primary: position,
    secondary: position,
    secondaryAnchor: undefined,
    visible: position.fragmentId,
    history: createPassageHistory(),
  };
}

function sectionTitle(session: ComparisonSession, fragment: string) {
  return session.titles.get(fragment) || session.manifest.title;
}

export function mountReadingComparison(
  controls: ComparisonControls,
  reader: ReturnType<typeof startReader>,
) {
  let session: ComparisonSession | undefined;
  let active: View = "primary";
  let layout: Layout = "single";
  let operation = 0;
  let loadingSecondary = false;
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
      current.primary.editionKey,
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
    const primary = sectionTitle(session, session.primary.fragmentId);
    const secondary = sectionTitle(session, session.visible);
    controls.title.textContent = secondary;
    controls.primaryTab.textContent = primary;
    controls.secondaryTab.textContent = secondary;
    controls.primaryTab.title = primary;
    controls.secondaryTab.title = secondary;
    controls.primaryTab.setAttribute("aria-label", `Lecture · ${primary}`);
    controls.secondaryTab.setAttribute(
      "aria-label",
      `Consultation · ${secondary}`,
    );
    const other = active === "primary" ? secondary : primary;
    controls.switchView.setAttribute("aria-label", `Afficher ${other}`);
    controls.switchView.title = `Afficher ${other}`;
  }

  function publishTarget() {
    const current = session;
    controls.resume.disabled =
      !current ||
      active !== "secondary" ||
      loadingSecondary ||
      !flow.get(current.visible);
    if (!current || active === "primary") {
      reader.setComparisonOutline();
      reader.setComparisonHistory();
      return;
    }
    reader.setComparisonOutline({
      fragmentId: current.visible,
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
    publishTarget();
    resetReadingMeasurement();
  }

  function reflectLayout(value: Layout | "normal") {
    controls.layoutMenu.dataset.layout = value;
    for (const button of controls.layoutMenu.querySelectorAll<HTMLButtonElement>(
      "[data-comparison-option]",
    ))
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.comparisonOption === value),
      );
  }

  function configure(current: ComparisonSession, fragment: DocumentFragment) {
    prepareReferences(
      fragment,
      current.primary.editionKey,
      current.manifest.destinations,
    );
    // Both views can show the same fragment, with different DOM identifiers.
    for (const element of fragment.querySelectorAll<HTMLElement>("[id]"))
      element.id = `consultation-${element.id}`;
  }

  function placeSecondary(
    view: HTMLElement,
    position: ReadingTabPosition,
    anchor?: string,
  ) {
    if (restoreTabPosition(view, controls.header, position)) return;
    const heading =
      view.querySelector<HTMLElement>("h1,h2,h3,h4,h5,h6") ?? view;
    const target = anchor ? `consultation-${anchor}` : undefined;
    if (active === "secondary") {
      focusPosition(view, heading, {
        book: position.editionKey,
        ...(target ? { anchor: target } : {}),
      });
      return;
    }
    const reference =
      target &&
      [...view.querySelectorAll<HTMLElement>("[id]")].find(
        ({ id }) => id === target,
      );
    (reference || heading).scrollIntoView?.({
      block: reference ? "center" : "start",
    });
  }

  async function showSecondary(position: ReadingTabPosition, anchor?: string) {
    const current = session;
    if (!current) return false;
    const request = ++operation;
    loadingSecondary = true;
    publishTarget();
    try {
      const view = await flow.open(
        position.editionKey,
        position.fragmentId,
        current.order,
        (fragment) => configure(current, fragment),
      );
      if (!view || request !== operation || session !== current) return false;
      current.visible = position.fragmentId;
      current.secondary = position;
      current.secondaryAnchor = anchor;
      if (shown("secondary")) {
        placeSecondary(view, position, anchor);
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

  async function jump(fragment: string, anchor?: string) {
    const current = session;
    if (!current || !current.titles.has(fragment)) return;
    const origin = captureSecondary(current);
    const position: ReadingTabPosition = {
      editionKey: current.primary.editionKey,
      fragmentId: fragment,
      blockHeight: 0,
      offsetPx: 0,
      offsetRatio: 0,
    };
    if ((await showSecondary(position, anchor)) && current === session) {
      current.history.record(
        { position: origin, trail: [] },
        { position: current.secondary, trail: [] },
      );
      publishTarget();
    }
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
    if (!current || layout === value) return;
    remember(current);
    layout = value;
    setViewState();
    restoreVisible(current);
  }

  function start(value: Layout) {
    const snapshot = reader.comparisonSnapshot();
    if (!snapshot) return;
    session = createSession(snapshot.manifest, snapshot.position);
    layout = value;
    active = "secondary";
    controls.primary.setAttribute("data-reader-scroll-pane", "");
    controls.secondary.hidden = false;
    controls.viewControls.hidden = false;
    setViewState();
    restoreVisible(session);
  }

  async function close(restore = true) {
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
    publishTarget();
    resetReadingMeasurement();
    if (restore) await reader.restoreComparisonPrimary(current.primary);
  }

  function copyTypography() {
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
    if (!session) return;
    const position = captureSecondary(session);
    await close();
    await reader.adoptComparisonPosition(position);
  });
  controls.layoutMenu.addEventListener("click", ({ target }) => {
    const button =
      target instanceof Element
        ? target.closest<HTMLElement>("[data-comparison-option]")
        : null;
    const value = button?.dataset.comparisonOption;
    if (value === "normal") void close();
    else if (!isLayout(value)) return;
    else if (session) changeLayout(value);
    else start(value);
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
        if (tool.open && !keepView) select("primary");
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
        session.manifest.destinations,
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
    beforeReaderChange: () => close(false),
    captureViewport: () => (session ? captureResizePositions() : undefined),
    primaryPositionChanged() {
      if (!session || !shown("primary")) return;
      session.primary =
        reader.comparisonSnapshot()?.position ?? session.primary;
      displayTitles();
    },
  };
}
