import { afterEach, expect, it, vi } from "vitest";
import {
  readerLayoutChanged,
  readingCandidate,
  watchReading,
} from "../src/reader/reading-observer";

const viewport = { top: 100, bottom: 500, left: 0, right: 400 };
function box(id: string, top: number, bottom: number, left = 0, right = 400) {
  return { id, box: { top, bottom, left, right } };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("selects a single visible unit closest to the usable viewport center", () => {
  expect(
    readingCandidate(
      [
        box("obscured", 0, 110),
        box("margin", 435, 535),
        box("centered", 240, 360),
        box("clipped", 180, 420, 600, 1000),
      ],
      viewport,
    ),
  ).toEqual({ id: "centered", coverage: 15 });
  expect(readingCandidate([box("obscured", 0, 110)], viewport)).toBeUndefined();
});

it("requires a substantial visible area and does not credit a giant unit in one view", () => {
  const huge = [box("long", 0, 3200)];
  expect(readingCandidate(huge, viewport)).toEqual({ id: "long", coverage: 1 });
  expect(
    readingCandidate(huge, { ...viewport, top: 2450, bottom: 2850 }),
  ).toEqual({ id: "long", coverage: 8 });
  expect(readingCandidate([box("thin", 480, 2000)], viewport)).toBeUndefined();
  expect(readingCandidate([box("empty", 250, 250)], viewport)).toBeUndefined();
});

it("only accrues stable focused time and discards intervals spanning scroll or hidden tabs", () => {
  vi.useFakeTimers();
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  const visibility = vi
    .spyOn(document, "visibilityState", "get")
    .mockReturnValue("visible");
  const toolbar = document.createElement("header");
  vi.spyOn(toolbar, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 400, 75),
  );
  const text = document.createElement("p");
  text.dataset.blockId = "eligible";
  vi.spyOn(text, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 350, 400, 100),
  );
  const contents = document.createElement("article");
  contents.append(text);
  const observations = vi.fn();
  const stop = watchReading(
    contents,
    toolbar,
    [{ id: "eligible", weight: 30 }],
    observations,
  );
  try {
    vi.advanceTimersByTime(3_000);
    expect(observations.mock.calls.map(([value]) => value.elapsedMs)).toEqual([
      0, 1000, 1000,
    ]);
    window.dispatchEvent(new Event("scroll"));
    vi.advanceTimersByTime(1_000);
    expect(observations).toHaveBeenLastCalledWith({
      id: "eligible",
      elapsedMs: 0,
      coverage: 15,
    });
    vi.advanceTimersByTime(1_000);
    contents.dispatchEvent(new Event(readerLayoutChanged));
    vi.advanceTimersByTime(1_000);
    expect(observations).toHaveBeenLastCalledWith({
      id: "eligible",
      elapsedMs: 0,
      coverage: 15,
    });
    visibility.mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    const count = observations.mock.calls.length;
    vi.advanceTimersByTime(10_000);
    expect(observations).toHaveBeenCalledTimes(count);
    visibility.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    vi.advanceTimersByTime(2_000);
    expect(
      observations.mock.calls.slice(-2).map(([value]) => value.elapsedMs),
    ).toEqual([0, 1000]);
  } finally {
    stop();
  }
  const count = observations.mock.calls.length;
  vi.advanceTimersByTime(5_000);
  expect(observations).toHaveBeenCalledTimes(count);
});

it("does not credit masked text in a folded editorial detail", () => {
  vi.useFakeTimers();
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  const contents = document.createElement("article");
  contents.innerHTML =
    '<details data-block-id="fold"><summary>Résumé</summary><p>Texte masqué.</p></details>';
  const folded = contents.querySelector("details")!;
  vi.spyOn(folded, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 300, 400, 100),
  );
  const observations = vi.fn();
  const stop = watchReading(
    contents,
    document.createElement("header"),
    [{ id: "fold", weight: 30 }],
    observations,
  );
  try {
    vi.advanceTimersByTime(10_000);
    expect(observations).not.toHaveBeenCalled();
    folded.open = true;
    vi.advanceTimersByTime(2_000);
    expect(observations).toHaveBeenLastCalledWith({
      id: "fold",
      elapsedMs: 1000,
      coverage: 15,
    });
  } finally {
    stop();
  }
});

it("keeps visible prose eligible when a folded note is excluded from the index", () => {
  vi.useFakeTimers();
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  const contents = document.createElement("article");
  contents.innerHTML =
    '<div data-block-id="prose"><p>Le chemin est visible.</p><details role="doc-footnote"><summary>Note</summary><p>Commentaire.</p></details></div>';
  vi.spyOn(
    contents.firstElementChild!,
    "getBoundingClientRect",
  ).mockReturnValue(new DOMRect(0, 300, 400, 100));
  const observations = vi.fn();
  const stop = watchReading(
    contents,
    document.createElement("header"),
    [{ id: "prose", weight: 22 }],
    observations,
  );
  try {
    vi.advanceTimersByTime(2_000);
    expect(observations).toHaveBeenLastCalledWith({
      id: "prose",
      elapsedMs: 1000,
      coverage: 15,
    });
  } finally {
    stop();
  }
});

it("follows newly mounted neighboring passages and reports the fragment of each block", async () => {
  vi.useFakeTimers();
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  const contents = document.createElement("article");
  const first = document.createElement("div");
  first.dataset.readerFragment = "first";
  first.innerHTML = '<p data-block-id="title">Texte initial</p>';
  const a = vi
    .spyOn(first.firstElementChild!, "getBoundingClientRect")
    .mockReturnValue(new DOMRect(0, 170, 400, 100));
  contents.append(first);
  const samples = vi.fn();
  const stop = watchReading(
    contents,
    document.createElement("header"),
    [],
    samples,
    (fragmentId) => [
      { id: fragmentId === "first" ? "title" : "prose", weight: 20 },
    ],
  );
  try {
    vi.advanceTimersByTime(2_000);
    expect(samples).toHaveBeenLastCalledWith({
      id: "title",
      fragmentId: "first",
      elapsedMs: 1000,
      coverage: 15,
    });
    a.mockReturnValue(new DOMRect(0, -200, 400, 100));
    const neighbor = document.createElement("div");
    neighbor.dataset.readerFragment = "next";
    neighbor.innerHTML = '<p data-block-id="prose">Suite du texte</p>';
    vi.spyOn(
      neighbor.firstElementChild!,
      "getBoundingClientRect",
    ).mockReturnValue(new DOMRect(0, 280, 400, 100));
    contents.append(neighbor);
    await Promise.resolve();
    vi.advanceTimersByTime(1_000);
    expect(samples).toHaveBeenLastCalledWith({
      id: "prose",
      fragmentId: "next",
      elapsedMs: 0,
      coverage: 15,
    });
    neighbor.remove();
    await Promise.resolve();
    vi.advanceTimersByTime(1_000);
    expect(samples).toHaveBeenCalledTimes(3);
  } finally {
    stop();
  }
});

it("pauses while a reading menu is visible even if its closed parent retains an open subsection", () => {
  vi.useFakeTimers();
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  const toolbar = document.createElement("header");
  toolbar.innerHTML =
    "<details><summary>Réglages</summary><details open><summary>Progression</summary></details></details>";
  const menu = toolbar.querySelector("details")!;
  const contents = document.createElement("article");
  contents.innerHTML = '<p data-block-id="prose">Texte.</p>';
  vi.spyOn(
    contents.firstElementChild!,
    "getBoundingClientRect",
  ).mockReturnValue(new DOMRect(0, 280, 400, 100));
  const samples = vi.fn();
  const stop = watchReading(
    contents,
    toolbar,
    [{ id: "prose", weight: 20 }],
    samples,
  );
  try {
    vi.advanceTimersByTime(2_000);
    menu.open = true;
    menu.dispatchEvent(new Event("toggle"));
    vi.advanceTimersByTime(2_000);
    expect(samples).toHaveBeenCalledTimes(2);
    menu.open = false;
    menu.dispatchEvent(new Event("toggle"));
    vi.advanceTimersByTime(1_000);
    expect(samples).toHaveBeenLastCalledWith({
      id: "prose",
      elapsedMs: 0,
      coverage: 15,
    });
    menu.dispatchEvent(new Event("toggle"));
    vi.advanceTimersByTime(1_000);
    expect(samples).toHaveBeenLastCalledWith({
      id: "prose",
      elapsedMs: 0,
      coverage: 15,
    });
  } finally {
    stop();
  }
});

it("does not count the text underneath notifications, settings or the note editor", () => {
  vi.useFakeTimers();
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  const notifications = document.createElement("details");
  notifications.id = "notifications";
  const settings = document.createElement("dialog");
  settings.id = "settings-dialog";
  document.body.append(notifications, settings);
  const toolbar = document.createElement("header");
  const contents = document.createElement("article");
  contents.innerHTML = '<p data-block-id="prose">Texte.</p>';
  vi.spyOn(
    contents.firstElementChild!,
    "getBoundingClientRect",
  ).mockReturnValue(new DOMRect(0, 280, 400, 100));
  const samples = vi.fn();
  const stop = watchReading(
    contents,
    toolbar,
    [{ id: "prose", weight: 20 }],
    samples,
  );
  try {
    vi.advanceTimersByTime(2_000);
    expect(samples).toHaveBeenCalledTimes(2);
    notifications.open = true;
    vi.advanceTimersByTime(8_000);
    notifications.open = false;
    settings.open = true;
    vi.advanceTimersByTime(8_000);
    expect(samples).toHaveBeenCalledTimes(2);
    settings.open = false;
    toolbar.inert = true;
    vi.advanceTimersByTime(8_000);
    expect(samples).toHaveBeenCalledTimes(2);
    toolbar.inert = false;
    vi.advanceTimersByTime(1_000);
    expect(samples).toHaveBeenLastCalledWith({
      id: "prose",
      elapsedMs: 0,
      coverage: 15,
    });
  } finally {
    stop();
    notifications.remove();
    settings.remove();
  }
});

function scrollFixture() {
  vi.useFakeTimers();
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  const visibility = vi
    .spyOn(document, "visibilityState", "get")
    .mockReturnValue("visible");
  vi.spyOn(window, "innerHeight", "get").mockReturnValue(500);
  vi.spyOn(window, "innerWidth", "get").mockReturnValue(400);
  let offset = 0;
  let layoutShift = 0;
  vi.spyOn(window, "scrollY", "get").mockImplementation(() => offset);
  const toolbar = document.createElement("header");
  vi.spyOn(toolbar, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 400, 100),
  );
  const contents = document.createElement("article");
  const definitions = [
    { id: "notice", tag: "p", top: 110, height: 45, fragment: "first" },
    { id: "table", tag: "table", top: 160, height: 1_200, fragment: "first" },
    { id: "end", tag: "p", top: 1_550, height: 60, fragment: "next" },
  ];
  for (const { id, tag, top, height, fragment } of definitions) {
    let wrapper = contents.querySelector(
      `[data-reader-fragment="${fragment}"]`,
    );
    if (!wrapper) {
      wrapper = document.createElement("section");
      wrapper.setAttribute("data-reader-fragment", fragment);
      contents.append(wrapper);
    }
    const element = document.createElement(tag);
    element.dataset.blockId = id;
    wrapper.append(element);
    vi.spyOn(element, "getBoundingClientRect").mockImplementation(
      () => new DOMRect(0, top + layoutShift - offset, 400, height),
    );
  }
  for (const wrapper of contents.children) {
    const fragment = wrapper.getAttribute("data-reader-fragment");
    const blocks = definitions.filter((item) => item.fragment === fragment);
    const top = blocks[0]!.top;
    const last = blocks.at(-1)!;
    vi.spyOn(wrapper, "getBoundingClientRect").mockImplementation(
      () =>
        new DOMRect(
          0,
          top + layoutShift - offset,
          400,
          last.top + last.height - top,
        ),
    );
  }
  document.body.append(contents);
  const traversal = vi.fn();
  const stop = watchReading(
    contents,
    toolbar,
    [],
    vi.fn(),
    (fragment) =>
      definitions
        .filter((item) => item.fragment === fragment)
        .map(({ id }) => ({ id, weight: 30 })),
    toolbar,
    traversal,
  );
  return {
    traversal,
    visibility,
    contents,
    touch(type: string, y?: number) {
      const event = new Event(type, { bubbles: true });
      Object.defineProperty(event, "touches", {
        value: y === undefined ? [] : [{ clientY: y }],
      });
      contents.dispatchEvent(event);
    },
    wheel(deltaY: number) {
      contents.dispatchEvent(
        new WheelEvent("wheel", { deltaY, bubbles: true }),
      );
    },
    move(delta: number) {
      offset += delta;
    },
    scroll(delta: number, shift = 0) {
      offset += delta;
      layoutShift += shift;
      window.dispatchEvent(new Event("scroll"));
    },
    stop() {
      stop();
      contents.remove();
    },
  };
}

it("credits a sequential wheel movement across a notice and visible bands of a long editorial table without waiting", () => {
  const reader = scrollFixture();
  try {
    vi.advanceTimersByTime(2_000);
    expect(reader.traversal).not.toHaveBeenCalled();
    reader.wheel(220);
    reader.scroll(220);
    vi.advanceTimersByTime(300);
    expect(
      reader.contents.querySelector('[data-block-id="end"]')!
        .getBoundingClientRect,
    ).not.toHaveBeenCalled();
    expect(reader.traversal).toHaveBeenLastCalledWith([
      { id: "notice", fragmentId: "first", coverage: 15 },
      { id: "table", fragmentId: "first", coverage: 0b0011 },
    ]);
    reader.wheel(310);
    reader.scroll(310);
    vi.advanceTimersByTime(300);
    expect(reader.traversal).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(200);
    expect(reader.traversal).toHaveBeenLastCalledWith([
      { id: "table", fragmentId: "first", coverage: 0b0110 },
    ]);
  } finally {
    reader.stop();
  }
});

it("reports revisited coverage again so a failed storage write can be retried", () => {
  const reader = scrollFixture();
  try {
    reader.wheel(100);
    reader.scroll(100);
    vi.advanceTimersByTime(550);
    reader.wheel(-100);
    reader.scroll(-100);
    vi.advanceTimersByTime(550);
    expect(reader.traversal).toHaveBeenCalledTimes(2);
    expect(reader.traversal.mock.calls[0]).toEqual(
      reader.traversal.mock.calls[1],
    );
  } finally {
    reader.stop();
  }
});

it("excludes jumps, loss of focus, and DOM anchoring from the coverage recorded during wheel movements", () => {
  const reader = scrollFixture();
  try {
    reader.scroll(30);
    reader.wheel(1_200);
    reader.scroll(1_200);
    reader.wheel(80);
    reader.scroll(80, 80);
    reader.wheel(80);
    reader.contents.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    reader.scroll(80);
    reader.visibility.mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    reader.wheel(40);
    reader.scroll(40);
    vi.advanceTimersByTime(300);
    expect(reader.traversal).not.toHaveBeenCalled();
  } finally {
    reader.stop();
  }
});

it("delivers the last traversal when closing or jumping before the scheduled batch", () => {
  const reader = scrollFixture();
  reader.wheel(100);
  reader.scroll(100);
  reader.stop();
  expect(reader.traversal).toHaveBeenCalledWith([
    { id: "notice", fragmentId: "first", coverage: 15 },
    { id: "table", fragmentId: "first", coverage: 0b0001 },
  ]);
});

it("keeps traversal acquired before page suspension", () => {
  const reader = scrollFixture();
  try {
    reader.wheel(100);
    reader.scroll(100);
    reader.visibility.mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("pagehide"));
    expect(reader.traversal).toHaveBeenCalledTimes(1);
    expect(reader.traversal).toHaveBeenLastCalledWith([
      { id: "notice", fragmentId: "first", coverage: 15 },
      { id: "table", fragmentId: "first", coverage: 0b0001 },
    ]);
  } finally {
    reader.stop();
  }
});

it("keeps small wheel impulses from crediting a rapid multi-screen sweep", () => {
  const reader = scrollFixture();
  try {
    for (let step = 0; step < 9; step++) {
      reader.wheel(150);
      reader.scroll(150);
      vi.advanceTimersByTime(20);
    }
    vi.advanceTimersByTime(300);
    expect(reader.traversal).not.toHaveBeenCalled();
    reader.wheel(80);
    reader.scroll(80);
    vi.advanceTimersByTime(300);
    expect(reader.traversal).toHaveBeenLastCalledWith([
      { id: "end", fragmentId: "next", coverage: 15 },
    ]);
  } finally {
    reader.stop();
  }
});

it("keeps the previous viewport when a passive wheel callback arrives after the compositor moved it", () => {
  const reader = scrollFixture();
  try {
    reader.move(220);
    reader.wheel(220);
    reader.scroll(0);
    vi.advanceTimersByTime(550);
    expect(reader.traversal).toHaveBeenLastCalledWith([
      { id: "notice", fragmentId: "first", coverage: 15 },
      { id: "table", fragmentId: "first", coverage: 0b0011 },
    ]);
  } finally {
    reader.stop();
  }
});

it("starts late wheel coverage from the viewport reached by a prior inactive jump", () => {
  const reader = scrollFixture();
  try {
    reader.scroll(850);
    vi.advanceTimersByTime(120);
    reader.move(220);
    reader.wheel(220);
    reader.scroll(0);
    vi.advanceTimersByTime(550);
    expect(reader.traversal).toHaveBeenCalledTimes(1);
    expect(reader.traversal).toHaveBeenLastCalledWith([
      { id: "table", fragmentId: "first", coverage: 0b1000 },
      { id: "end", fragmentId: "next", coverage: 0b0001 },
    ]);
  } finally {
    reader.stop();
  }
});

it("recognizes sequential touch and PageDown without counting touch inertia or a navigation key", () => {
  const reader = scrollFixture();
  try {
    reader.touch("touchstart", 350);
    reader.touch("touchmove", 130);
    reader.scroll(220);
    reader.touch("touchend");
    vi.advanceTimersByTime(100);
    reader.scroll(310);
    vi.advanceTimersByTime(300);
    expect(reader.traversal).toHaveBeenCalledTimes(1);
    expect(reader.traversal).toHaveBeenLastCalledWith([
      { id: "notice", fragmentId: "first", coverage: 15 },
      { id: "table", fragmentId: "first", coverage: 0b0011 },
    ]);
    reader.contents.dispatchEvent(
      new KeyboardEvent("keydown", { key: "End", bubbles: true }),
    );
    reader.scroll(350);
    vi.advanceTimersByTime(300);
    expect(reader.traversal).toHaveBeenCalledTimes(1);
    reader.contents.dispatchEvent(
      new KeyboardEvent("keydown", { key: "PageDown", bubbles: true }),
    );
    reader.scroll(300);
    vi.advanceTimersByTime(300);
    expect(reader.traversal).toHaveBeenCalledTimes(2);
    expect(reader.traversal).toHaveBeenLastCalledWith([
      { id: "table", fragmentId: "first", coverage: 0b1000 },
      { id: "end", fragmentId: "next", coverage: 0b1111 },
    ]);
  } finally {
    reader.stop();
  }
});
