import { afterEach, expect, it, vi } from "vitest";
import page from "../index.html?raw";
import { mountReadingComparison } from "../src/reader/comparison";
import type { startReader } from "../src/reader";
import type { Manifest } from "../src/storage";

const flow = vi.hoisted(() => ({
  open: vi.fn(),
  get: vi.fn(),
  clear: vi.fn(),
  reflow: vi.fn(),
  recordPosition: vi.fn(),
  hasExplicitPosition: vi.fn().mockReturnValue(true),
  onVisible: vi.fn(),
}));
vi.mock("../src/reader/reading-flow", () => ({
  createReadingFlow: (
    _contents: HTMLElement,
    _header: HTMLElement,
    onVisible: (id: string) => void,
  ) => {
    flow.onVisible.mockImplementation(onVisible);
    return flow;
  },
}));

const position = {
  editionKey: "book",
  fragmentId: "first",
  blockId: "first-block",
  offsetPx: 20,
  offsetRatio: 0.1,
  blockHeight: 200,
};
const manifest = {
  title: "Traité",
  sections: [
    { title: "Le début", fragmentIds: ["first"] },
    { title: "Le retour", fragmentIds: ["second"] },
  ],
  destinations: {
    return: { fragmentId: "second", elementId: "return-target" },
  },
} as unknown as Manifest;

function setup() {
  document.body.innerHTML = new DOMParser().parseFromString(
    page,
    "text/html",
  ).body.innerHTML;
  const get = <T extends HTMLElement = HTMLElement>(id: string) =>
    document.getElementById(id) as T;
  const secondaryContents = get("reader-comparison-content");
  flow.open.mockImplementation(
    async (
      _key: string,
      id: string,
      _order: readonly string[],
      configure: (contents: DocumentFragment) => void,
    ) => {
      const fragment = document.createDocumentFragment();
      const heading = document.createElement("h3");
      heading.textContent = id;
      heading.id = id === "second" ? "return-target" : "first-target";
      heading.dataset.blockId = `${id}-block`;
      fragment.append(heading);
      configure(fragment);
      const view = document.createElement("div");
      view.dataset.readerFragment = id;
      view.append(fragment);
      secondaryContents.replaceChildren(view);
      return view;
    },
  );
  flow.get.mockImplementation((id: string) =>
    secondaryContents.querySelector(`[data-reader-fragment="${id}"]`),
  );
  const restoreComparisonResizePosition = vi.fn();
  const reader = {
    comparisonSnapshot: vi.fn().mockReturnValue({ manifest, position }),
    captureComparisonResizePosition: vi
      .fn()
      .mockReturnValue(restoreComparisonResizePosition),
    reflowComparisonViewport: vi.fn(),
    restoreComparisonPrimary: vi.fn().mockResolvedValue(undefined),
    setComparisonOutline: vi.fn(),
    setComparisonHistory: vi.fn(),
    adoptComparisonPosition: vi.fn().mockResolvedValue(undefined),
  };
  const controls = {
    layout: get("reader-layout"),
    header: get("site-header"),
    primary: get("reader-column"),
    primaryContents: get("fragment-preview"),
    primarySheet: get("reader-sheet"),
    panes: get("reader-comparison-panes"),
    divider: get("reader-comparison-divider"),
    secondary: get("reader-comparison-secondary"),
    secondaryContents,
    secondarySheet: secondaryContents.parentElement!,
    title: get("reader-comparison-title"),
    status: get("reader-comparison-status"),
    switchView: get<HTMLButtonElement>("reader-comparison-switch"),
    resume: get<HTMLButtonElement>("reader-comparison-resume"),
    layoutMenu: get<HTMLDetailsElement>("reader-comparison-layout"),
    viewControls: get("reader-comparison-controls"),
    primaryTab: get<HTMLButtonElement>("reader-comparison-primary-tab"),
    secondaryTab: get<HTMLButtonElement>("reader-comparison-secondary-tab"),
    mainTools: [
      get<HTMLDetailsElement>("reader-search"),
      get<HTMLButtonElement>("reader-skim"),
      get<HTMLDetailsElement>("reader-bookmarks"),
    ],
  };
  const controller = mountReadingComparison(
    controls,
    reader as unknown as ReturnType<typeof startReader>,
  );
  return { controls, controller, reader, restoreComparisonResizePosition };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  window.localStorage.clear();
  document.body.replaceChildren();
});

function chooseLayout(
  controls: ReturnType<typeof setup>["controls"],
  layout: string,
) {
  controls.layoutMenu.open = true;
  const option = controls.layoutMenu.querySelector<HTMLButtonElement>(
    `[data-comparison-option="${layout}"]`,
  );
  expect(option).not.toBeNull();
  option!.click();
}

function resizeWithKey(divider: HTMLElement, key: string) {
  const event = new KeyboardEvent("keydown", {
    key,
    bubbles: true,
    cancelable: true,
  });
  divider.dispatchEvent(event);
  return event.defaultPrevented;
}

function pointerDrag(controls: ReturnType<typeof setup>["controls"]) {
  const { divider, panes } = controls;
  Object.defineProperty(panes, "clientWidth", { value: 800 });
  Object.assign(divider, {
    setPointerCapture: vi.fn(),
    releasePointerCapture: vi.fn(),
    hasPointerCapture: () => true,
  });
  return (type: string, x: number) => {
    divider.dispatchEvent(
      new PointerEvent(type, { pointerId: 1, clientX: x, cancelable: true }),
    );
  };
}

it("keeps a separate adjustable share for each split across comparison sessions", async () => {
  const { controls } = setup();
  const divider = document.querySelector<HTMLElement>(
    "#reader-comparison-divider",
  )!;
  expect(divider?.hidden).toBe(true);

  chooseLayout(controls, "side");
  expect(divider.hidden).toBe(false);
  expect(divider.getAttribute("aria-orientation")).toBe("vertical");
  expect(divider.getAttribute("aria-valuenow")).toBe("50");
  expect(resizeWithKey(divider, "ArrowDown")).toBe(false);
  expect(resizeWithKey(divider, "ArrowRight")).toBe(true);
  expect(divider.getAttribute("aria-valuenow")).toBe("55");
  expect(controls.secondary.dataset.comparisonActive).toBe("true");

  chooseLayout(controls, "stack");
  expect(divider.getAttribute("aria-orientation")).toBe("horizontal");
  expect(divider.getAttribute("aria-valuenow")).toBe("50");
  expect(resizeWithKey(divider, "ArrowUp")).toBe(true);
  expect(divider.getAttribute("aria-valuenow")).toBe("45");
  expect(controls.secondary.dataset.comparisonActive).toBe("true");

  chooseLayout(controls, "single");
  expect(divider.hidden).toBe(true);
  chooseLayout(controls, "normal");
  expect(divider.hidden).toBe(true);
  await Promise.resolve();

  const reopened = setup();
  const newDivider = document.querySelector<HTMLElement>(
    "#reader-comparison-divider",
  )!;
  chooseLayout(reopened.controls, "stack");
  expect(newDivider.getAttribute("aria-valuenow")).toBe("45");
  chooseLayout(reopened.controls, "side");
  expect(newDivider.getAttribute("aria-valuenow")).toBe("55");
});

it("applies final pointer displacement and refreshes the reading areas only at the end", async () => {
  const { controls, reader, restoreComparisonResizePosition } = setup();
  const { panes, divider } = controls;
  const pointer = pointerDrag(controls);
  chooseLayout(controls, "side");
  await vi.waitFor(() => expect(controls.resume.disabled).toBe(false));
  flow.reflow.mockClear();
  vi.useFakeTimers();

  pointer("pointerdown", 400);
  expect(panes.hasAttribute("data-comparison-resizing")).toBe(true);
  pointer("pointermove", 450);
  vi.advanceTimersByTime(24);
  expect(divider.getAttribute("aria-valuenow")).toBe("56.3");
  expect(restoreComparisonResizePosition).toHaveBeenCalledOnce();
  expect(reader.reflowComparisonViewport).not.toHaveBeenCalled();
  expect(flow.reflow).not.toHaveBeenCalled();

  pointer("pointermove", 470);
  pointer("pointerup", 480);
  vi.advanceTimersByTime(24);
  expect(divider.getAttribute("aria-valuenow")).toBe("60");
  expect(panes.hasAttribute("data-comparison-resizing")).toBe(false);
  expect(reader.reflowComparisonViewport).toHaveBeenCalledOnce();
  expect(flow.reflow).toHaveBeenCalledOnce();

  pointer("pointerdown", 480);
  pointer("pointermove", 560);
  vi.advanceTimersByTime(24);
  expect(divider.getAttribute("aria-valuenow")).toBe("70");
  pointer("pointercancel", 560);
  expect(divider.getAttribute("aria-valuenow")).toBe("60");
  expect(panes.hasAttribute("data-comparison-resizing")).toBe(false);
});

it("keeps enough space for both panes when applying keyboard limits in a narrow split", () => {
  const { controls } = setup();
  const { panes, divider } = controls;
  Object.defineProperty(panes, "clientWidth", { value: 320 });
  chooseLayout(controls, "side");
  expect(resizeWithKey(divider, "Home")).toBe(true);
  expect(divider.getAttribute("aria-valuenow")).toBe("40");
  expect(resizeWithKey(divider, "End")).toBe(true);
  expect(divider.getAttribute("aria-valuenow")).toBe("60");
  expect(resizeWithKey(divider, "ArrowRight")).toBe(true);
  expect(divider.getAttribute("aria-valuenow")).toBe("60");
});

it("does not restore the old consultation position after a jump during a drag", async () => {
  const { controls, reader } = setup();
  const pointer = pointerDrag(controls);
  chooseLayout(controls, "side");
  await vi.waitFor(() => expect(controls.resume.disabled).toBe(false));
  pointer("pointerdown", 400);
  reader.setComparisonOutline.mock.lastCall![0].jump("second");
  await vi.waitFor(() => expect(controls.title.textContent).toBe("Le retour"));
  flow.recordPosition.mockClear();
  pointer("pointerup", 480);
  expect(flow.recordPosition).not.toHaveBeenCalled();
  expect(controls.title.textContent).toBe("Le retour");
  expect(controls.divider.getAttribute("aria-valuenow")).toBe("60");
});

it("compares locally, changes layout, retargets the outline and closes at the main position", async () => {
  const { controls, reader } = setup();
  expect(controls.layoutMenu.hidden).toBe(false);
  expect(controls.layoutMenu.dataset.layout).toBe("normal");
  chooseLayout(controls, "side");
  expect(controls.layoutMenu.dataset.layout).toBe("side");
  expect(controls.layoutMenu.open).toBe(false);
  expect(controls.layout.dataset.comparisonLayout).toBe("side");
  expect(controls.secondary.dataset.comparisonActive).toBe("true");
  expect(controls.primary.hasAttribute("data-reader-scroll-inactive")).toBe(
    true,
  );
  await vi.waitFor(() => expect(controls.resume.disabled).toBe(false));
  reader.setComparisonOutline.mock.lastCall![0].jump("second");
  await vi.waitFor(() => expect(controls.title.textContent).toBe("Le retour"));
  const history = reader.setComparisonHistory.mock.lastCall![0];
  expect(history.canBack).toBe(true);
  history.back();
  await vi.waitFor(() => expect(controls.title.textContent).toBe("Le début"));
  reader.setComparisonHistory.mock.lastCall![0].forward();
  await vi.waitFor(() => expect(controls.title.textContent).toBe("Le retour"));
  chooseLayout(controls, "stack");
  expect(controls.layout.dataset.comparisonLayout).toBe("stack");
  controls.primaryTab.click();
  expect(reader.setComparisonOutline.mock.lastCall).toEqual([]);
  flow.onVisible("first");
  controls.secondaryTab.click();
  expect(reader.setComparisonOutline.mock.lastCall![0].fragmentId).toBe(
    "first",
  );
  chooseLayout(controls, "normal");
  expect(controls.layoutMenu.hidden).toBe(false);
  expect(controls.layoutMenu.dataset.layout).toBe("normal");
  expect(controls.secondary.hidden).toBe(true);
  expect(controls.primary.hasAttribute("data-reader-scroll-pane")).toBe(false);
  expect(reader.restoreComparisonPrimary).toHaveBeenLastCalledWith(position);
});

it("opens a reference in the consultation and only promotes it on request", async () => {
  const { controls, reader } = setup();
  chooseLayout(controls, "single");
  expect(controls.layout.dataset.comparisonLayout).toBe("single");
  await vi.waitFor(() => expect(controls.resume.disabled).toBe(false));
  const reference = document.createElement("a");
  reference.dataset.targetAnchor = "return";
  controls.secondaryContents.append(reference);
  reference.click();
  await vi.waitFor(() => expect(controls.title.textContent).toBe("Le retour"));
  expect(
    controls.secondaryContents.querySelector("#consultation-return-target"),
  ).not.toBeNull();
  expect(reader.adoptComparisonPosition).not.toHaveBeenCalled();
  controls.switchView.click();
  expect(controls.primary.dataset.comparisonActive).toBe("true");
  controls.switchView.click();
  await vi.waitFor(() => expect(controls.resume.disabled).toBe(false));
  controls.resume.click();
  await vi.waitFor(() =>
    expect(reader.adoptComparisonPosition).toHaveBeenCalledWith(
      expect.objectContaining({ fragmentId: "second" }),
    ),
  );
});

it("shares typography and activates the main view for existing reading tools", async () => {
  const { controls, controller, reader } = setup();
  chooseLayout(controls, "single");
  await vi.waitFor(() => expect(controls.resume.disabled).toBe(false));
  controls.primaryContents.dataset.fontFamily = "sans-serif";
  controls.primaryContents.dataset.lineSpacing = "airy";
  controls.primaryContents.style.setProperty("--reader-font-size", "1.5rem");
  controls.primarySheet.style.setProperty("--reader-sheet-max-width", "40rem");
  await vi.waitFor(() =>
    expect(controls.secondaryContents.dataset.fontFamily).toBe("sans-serif"),
  );
  expect(controls.secondaryContents.dataset.lineSpacing).toBe("airy");
  expect(
    controls.secondarySheet.style.getPropertyValue("--reader-sheet-max-width"),
  ).toBe("40rem");
  const search = controls.mainTools[0] as HTMLDetailsElement;
  search.open = true;
  search.dispatchEvent(new Event("toggle"));
  expect(controls.primary.dataset.comparisonActive).toBe("true");
  reader.comparisonSnapshot.mockReturnValue({
    manifest,
    position: { ...position, fragmentId: "second" },
  });
  controller.primaryPositionChanged();
  expect(controls.primaryTab.textContent).toBe("Le retour");
  reader.restoreComparisonPrimary.mockClear();
  await controller.beforeReaderChange();
  expect(controls.secondary.hidden).toBe(true);
  expect(reader.restoreComparisonPrimary).not.toHaveBeenCalled();
});

it("keeps the consulted pane visible when opening a bookmark from its text", () => {
  const { controls } = setup();
  chooseLayout(controls, "single");
  const bookmarks = controls.mainTools[2] as HTMLDetailsElement;
  bookmarks.setAttribute("data-keep-comparison-view", "");
  bookmarks.open = true;
  bookmarks.dispatchEvent(new Event("toggle"));
  expect(controls.secondary.dataset.comparisonActive).toBe("true");
  expect(bookmarks.hasAttribute("data-keep-comparison-view")).toBe(false);

  bookmarks.open = false;
  bookmarks.dispatchEvent(new Event("toggle"));
  bookmarks.open = true;
  bookmarks.dispatchEvent(new Event("toggle"));
  expect(controls.primary.dataset.comparisonActive).toBe("true");
});

it("reports an unavailable comparison passage and leaves the main view usable", async () => {
  const { controls } = setup();
  flow.open.mockRejectedValueOnce(new Error("Unavailable"));
  chooseLayout(controls, "side");
  await vi.waitFor(() =>
    expect(controls.status.hasAttribute("data-error")).toBe(true),
  );
  expect(controls.resume.disabled).toBe(true);
  chooseLayout(controls, "normal");
  expect(controls.secondary.hidden).toBe(true);
});

it("keeps the pending history destination across a disposition change", async () => {
  const { controls, reader } = setup();
  chooseLayout(controls, "side");
  await vi.waitFor(() => expect(controls.resume.disabled).toBe(false));
  reader.setComparisonOutline.mock.lastCall![0].jump("second");
  await vi.waitFor(() => expect(controls.title.textContent).toBe("Le retour"));
  const load = flow.open.getMockImplementation()!;
  let release = () => {};
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  flow.open.mockImplementationOnce((...args) =>
    pending.then(() => load(...args)),
  );
  const before = flow.open.mock.calls.length;
  reader.setComparisonHistory.mock.lastCall![0].back();
  expect(reader.setComparisonHistory.mock.lastCall![0]).toMatchObject({
    canBack: false,
    canForward: false,
  });
  chooseLayout(controls, "stack");
  expect(flow.open.mock.calls).toHaveLength(before + 1);
  release();
  await vi.waitFor(() => expect(controls.title.textContent).toBe("Le début"));
  expect(reader.setComparisonHistory.mock.lastCall![0].canForward).toBe(true);
});
