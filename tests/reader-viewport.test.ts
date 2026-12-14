import { afterEach, expect, it, vi } from "vitest";
import {
  listenReadingScroll,
  readingScrollOffset,
  readingViewport,
  scrollReadingBy,
} from "../src/reader/viewport";
import {
  readerLayoutChanged,
  watchReading,
} from "../src/reader/reading-observer";
import {
  captureTabPosition,
  restoreTabPosition,
} from "../src/reader/tab-position";

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function createPanes() {
  const header = document.createElement("header");
  vi.spyOn(header, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 1000, 80),
  );
  const column = document.createElement("div");
  const comparison = document.createElement("div");
  const contents = document.createElement("article");
  column.append(contents);
  document.body.append(header, column, comparison);
  vi.spyOn(column, "getBoundingClientRect").mockReturnValue(
    new DOMRect(200, 80, 450, 450),
  );
  vi.spyOn(column, "clientWidth", "get").mockReturnValue(430);
  vi.spyOn(column, "clientHeight", "get").mockReturnValue(440);
  vi.spyOn(column, "clientLeft", "get").mockReturnValue(2);
  vi.spyOn(column, "clientTop", "get").mockReturnValue(2);
  return { header, column, comparison, contents };
}

it("follows window scrolling until the reading column becomes a pane", () => {
  const { header, column, contents } = createPanes();
  const windowScroll = vi
    .spyOn(window, "scrollBy")
    .mockImplementation(() => {});
  column.scrollTop = 90;
  expect(readingViewport(contents, header, 700)).toEqual({
    top: 80,
    bottom: 700,
    left: 0,
    right: window.innerWidth,
  });
  expect(readingScrollOffset(contents)).toBe(window.scrollY);
  scrollReadingBy(contents, 35);
  expect(windowScroll).toHaveBeenCalledWith({ top: 35, behavior: "instant" });

  column.setAttribute("data-reader-scroll-pane", "");
  expect(readingViewport(contents, header, 700)).toEqual({
    top: 82,
    bottom: 522,
    left: 202,
    right: 632,
  });
  expect(readingScrollOffset(contents)).toBe(90);
  scrollReadingBy(contents, -25);
  expect(column.scrollTop).toBe(65);
  expect(windowScroll).toHaveBeenCalledOnce();
});

it("listens to the current reading surface and ignores unrelated pane scrolls", () => {
  const { column, comparison, contents } = createPanes();
  const observed = vi.fn();
  const abort = new AbortController();
  listenReadingScroll(contents, observed, abort.signal);
  window.dispatchEvent(new Event("scroll"));
  comparison.dispatchEvent(new Event("scroll"));
  expect(observed).toHaveBeenCalledTimes(1);

  column.setAttribute("data-reader-scroll-pane", "");
  window.dispatchEvent(new Event("scroll"));
  comparison.dispatchEvent(new Event("scroll"));
  contents.dispatchEvent(new Event("scroll"));
  column.dispatchEvent(new Event("scroll"));
  expect(observed).toHaveBeenCalledTimes(2);

  column.removeAttribute("data-reader-scroll-pane");
  column.dispatchEvent(new Event("scroll"));
  document.dispatchEvent(new Event("scroll"));
  expect(observed).toHaveBeenCalledTimes(3);

  abort.abort();
  window.dispatchEvent(new Event("scroll"));
  expect(observed).toHaveBeenCalledTimes(3);
});

it("restores a position relative to its pane without moving the other pane", () => {
  const { header, column, comparison, contents } = createPanes();
  column.setAttribute("data-reader-scroll-pane", "");
  column.scrollTop = 60;
  comparison.scrollTop = 21;
  contents.innerHTML =
    '<div data-reader-fragment="A"><p data-block-id="line">Passage</p></div>';
  const fragment = contents.firstElementChild as HTMLElement;
  const block = fragment.firstElementChild!;
  vi.spyOn(fragment, "getBoundingClientRect").mockImplementation(
    () => new DOMRect(202, 110 - column.scrollTop, 400, 500),
  );
  vi.spyOn(block, "getBoundingClientRect").mockImplementation(
    () => new DOMRect(202, 110 - column.scrollTop, 400, 200),
  );
  const saved = captureTabPosition(contents, header, "edition", "A");
  expect(saved).toMatchObject({
    fragmentId: "A",
    blockId: "line",
    offsetPx: 32,
  });
  column.scrollTop = 160;
  expect(restoreTabPosition(fragment, header, saved)).toBe(true);
  expect(column.scrollTop).toBe(60);
  expect(comparison.scrollTop).toBe(21);
});

it("samples only the visible pane and pauses while comparison has focus", () => {
  const { header, column, comparison, contents } = createPanes();
  column.setAttribute("data-reader-scroll-pane", "");
  vi.useFakeTimers();
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  const text = document.createElement("p");
  text.dataset.blockId = "reading";
  vi.spyOn(text, "getBoundingClientRect").mockReturnValue(
    new DOMRect(210, 230, 400, 100),
  );
  contents.append(text);
  const observations = vi.fn();
  const stop = watchReading(
    contents,
    header,
    [{ id: "reading", weight: 20 }],
    observations,
  );
  try {
    vi.advanceTimersByTime(2_000);
    comparison.dispatchEvent(new Event("scroll"));
    vi.advanceTimersByTime(1_000);
    expect(observations).toHaveBeenLastCalledWith({
      id: "reading",
      elapsedMs: 1000,
      coverage: 15,
    });

    column.dispatchEvent(new Event("scroll"));
    vi.advanceTimersByTime(1_000);
    expect(observations).toHaveBeenLastCalledWith({
      id: "reading",
      elapsedMs: 0,
      coverage: 15,
    });
    column.setAttribute("data-reader-scroll-inactive", "");
    vi.advanceTimersByTime(4_000);
    expect(observations).toHaveBeenCalledTimes(4);
    column.removeAttribute("data-reader-scroll-inactive");
    contents.dispatchEvent(new Event(readerLayoutChanged));
    vi.advanceTimersByTime(2_000);
    expect(
      observations.mock.calls.slice(-2).map(([sample]) => sample.elapsedMs),
    ).toEqual([0, 1000]);

    column.setAttribute("data-comparison-resizing", "");
    vi.advanceTimersByTime(4_000);
    expect(observations).toHaveBeenCalledTimes(6);
    column.removeAttribute("data-comparison-resizing");
    contents.dispatchEvent(new Event(readerLayoutChanged));
    vi.advanceTimersByTime(2_000);
    expect(
      observations.mock.calls.slice(-2).map(([sample]) => sample.elapsedMs),
    ).toEqual([0, 1000]);
  } finally {
    stop();
  }
});
