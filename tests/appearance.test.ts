import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mountAppearance } from "../src/appearance";

const root = document.documentElement;
const modeKey = "blacture-appearance-mode";
const decorKey = "blacture-appearance-decor";
const styleKey = "blacture-appearance-style";
const backgroundKey = "blacture-appearance-background";
const textVeilKey = "blacture-appearance-text-veil";
const themes = {
  classic: { day: "#f6f1e6", night: "#24231f" },
  mediblation: { day: "#f6eedd", night: "#26251f" },
};
let dispose: (() => void) | undefined;

function localTime(hours: number, minutes = 0, seconds = 0) {
  return new Date(2026, 11, 12, hours, minutes, seconds);
}

function select(...options: string[]) {
  const control = document.createElement("select");
  control.append(...options.map((value) => new Option(value, value)));
  return control;
}

function mount() {
  const controls = {
    style: select("classic", "mediblation"),
    mode: select("auto", "day", "night"),
    decor: select("garden", "library", "plain"),
    background: select("wash", "edges", "paper"),
    backgroundOption: document.createElement("div"),
    "text-veil": select("transparent", "opaque"),
    textVeilOption: document.createElement("div"),
  };
  dispose = mountAppearance(controls);
  return controls;
}

function choose(control: HTMLSelectElement, value: string) {
  control.value = value;
  control.dispatchEvent(new Event("change"));
}

function expectPalette(
  appearance: "day" | "night",
  style: keyof typeof themes = "classic",
) {
  expect(root.dataset.appearance).toBe(appearance);
  expect(
    document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
      ?.content,
  ).toBe(themes[style][appearance]);
}

beforeEach(() => {
  localStorage.clear();
  document.head.innerHTML = '<meta name="theme-color" content="initial">';
  vi.useFakeTimers();
  vi.setSystemTime(localTime(12));
});

afterEach(() => {
  dispose?.();
  dispose = undefined;
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete root.dataset.appearance;
  delete root.dataset.appearanceStyle;
  delete root.dataset.libraryDecor;
  delete root.dataset.readingBackground;
  delete root.dataset.readingTextVeil;
  delete root.dataset.readingPaper;
  document.head.innerHTML = "";
  localStorage.clear();
});

it.each([
  [0, 0, "night"],
  [7, 59, "night"],
  [8, 0, "day"],
  [18, 59, "day"],
  [19, 0, "night"],
  [23, 59, "night"],
] as const)("uses the local palette at %s:%s", (hours, minutes, appearance) => {
  vi.setSystemTime(localTime(hours, minutes));
  const controls = mount();
  expect(controls.mode.value).toBe("auto");
  expectPalette(appearance);
  expect(root.dataset.libraryDecor).toBe("garden");
  expect(localStorage.length).toBe(0);
});

it("keeps existing mode and decor but starts in classic with a plain reader after an upgrade", () => {
  localStorage.setItem(modeKey, "night");
  localStorage.setItem(decorKey, "library");
  localStorage.setItem("blacture-appearance-paper", "fibrous");
  const controls = mount();
  expect(controls.style.value).toBe("classic");
  expect(root.dataset.appearanceStyle).toBe("classic");
  expect(controls.backgroundOption.hidden).toBe(true);
  expect(root.dataset.readingBackground).toBeUndefined();
  expect(root.dataset.readingPaper).toBeUndefined();
  expectPalette("night");
  expect(root.dataset.libraryDecor).toBe("library");
});

it("applies and remembers the Mediblation reader background and keeps the mode independent", () => {
  const controls = mount();
  choose(controls.style, "mediblation");
  expect(root.dataset.appearanceStyle).toBe("mediblation");
  expectPalette("day", "mediblation");
  expect(controls.backgroundOption.hidden).toBe(false);
  expect(controls.background.value).toBe("wash");
  expect(root.dataset.readingBackground).toBe("wash");
  expect(root.dataset.libraryDecor).toBe("garden");

  choose(controls.mode, "night");
  choose(controls.background, "edges");
  expectPalette("night", "mediblation");
  expect(root.dataset.readingBackground).toBe("edges");
  expect(localStorage.getItem(styleKey)).toBe("mediblation");
  expect(localStorage.getItem(backgroundKey)).toBe("edges");

  dispose?.();
  const restored = mount();
  expect(restored.style.value).toBe("mediblation");
  expect(restored.background.value).toBe("edges");
  expect(root.dataset.readingBackground).toBe("edges");
  expectPalette("night", "mediblation");

  choose(restored.style, "classic");
  expect(restored.backgroundOption.hidden).toBe(true);
  expect(root.dataset.readingBackground).toBeUndefined();
  expect(localStorage.getItem(backgroundKey)).toBe("edges");
  expectPalette("night");
  choose(restored.style, "mediblation");
  expect(root.dataset.readingBackground).toBe("edges");
  choose(restored.background, "paper");
  expect(root.dataset.readingBackground).toBe("paper");
});

it("only shows the transparent text setting when the room is visible behind the text", () => {
  const controls = mount();
  expect(controls.textVeilOption.hidden).toBe(true);
  expect(root.dataset.readingTextVeil).toBeUndefined();

  choose(controls.style, "mediblation");
  expect(controls.textVeilOption.hidden).toBe(false);
  expect(controls["text-veil"].value).toBe("transparent");
  expect(root.dataset.readingTextVeil).toBe("transparent");
  expect(localStorage.getItem(textVeilKey)).toBeNull();

  for (const background of ["edges", "paper"]) {
    choose(controls.background, background);
    expect(controls.textVeilOption.hidden).toBe(true);
    expect(root.dataset.readingTextVeil).toBeUndefined();
  }
});

it("preserves opaque text through appearance changes and when the reader reopens", () => {
  const controls = mount();
  choose(controls.style, "mediblation");
  choose(controls["text-veil"], "opaque");
  expect(root.dataset.readingTextVeil).toBe("opaque");
  expect(localStorage.getItem(textVeilKey)).toBe("opaque");

  choose(controls.background, "edges");
  choose(controls.style, "classic");
  expect(root.dataset.readingTextVeil).toBeUndefined();
  expect(controls.textVeilOption.hidden).toBe(true);
  choose(controls.style, "mediblation");
  choose(controls.background, "wash");
  expect(root.dataset.readingTextVeil).toBe("opaque");

  dispose?.();
  const restored = mount();
  expect(restored.textVeilOption.hidden).toBe(false);
  expect(restored["text-veil"].value).toBe("opaque");
  expect(root.dataset.readingTextVeil).toBe("opaque");
});

it("updates the palette on the next evening and morning boundaries without navigation", () => {
  vi.setSystemTime(localTime(18, 59, 59));
  const controls = mount();
  choose(controls.style, "mediblation");
  expectPalette("day", "mediblation");

  vi.advanceTimersByTime(1000);
  expectPalette("night", "mediblation");
  vi.advanceTimersByTime(13 * 60 * 60 * 1000);
  expectPalette("day", "mediblation");
});

it.each(["focus", "visibilitychange", "pageshow"])(
  "checks the local time again when %s fires after a clock change",
  (event) => {
    vi.setSystemTime(localTime(9));
    mount();
    expectPalette("day");
    vi.setSystemTime(localTime(20));
    const target = event === "visibilitychange" ? document : window;
    target.dispatchEvent(new Event(event));
    expectPalette("night");
    expect(vi.getTimerCount()).toBe(1);
  },
);

it("applies and restores local choices, without rescheduling while the mode is forced", () => {
  const controls = mount();
  choose(controls.mode, "night");
  choose(controls.decor, "library");
  expectPalette("night");
  expect(root.dataset.libraryDecor).toBe("library");
  expect(localStorage.getItem(modeKey)).toBe("night");
  expect(localStorage.getItem(decorKey)).toBe("library");
  vi.advanceTimersByTime(1); // Flush jsdom's queued storage events.
  expect(vi.getTimerCount()).toBe(0);

  dispose?.();
  const restored = mount();
  expect(restored.mode.value).toBe("night");
  expect(restored.decor.value).toBe("library");

  choose(restored.mode, "day");
  vi.setSystemTime(localTime(22));
  window.dispatchEvent(new Event("focus"));
  expectPalette("day");
  choose(restored.mode, "auto");
  choose(restored.decor, "plain");
  expectPalette("night");
  expect(root.dataset.libraryDecor).toBe("plain");
  vi.advanceTimersByTime(1);
  expect(vi.getTimerCount()).toBe(1);
});

it("uses defaults when storage contains unsupported values and ignores invalid selections", () => {
  localStorage.setItem(modeKey, "false");
  localStorage.setItem(decorKey, "remote-url");
  localStorage.setItem(styleKey, "unknown");
  localStorage.setItem(backgroundKey, "remote-url");
  const controls = mount();
  expect([
    controls.mode.value,
    controls.decor.value,
    controls.style.value,
    controls.background.value,
  ]).toEqual(["auto", "garden", "classic", "wash"]);
  choose(controls.decor, "invalid");
  expect(root.dataset.libraryDecor).toBe("garden");
  expect(controls.decor.value).toBe("garden");
  expect(localStorage.getItem(decorKey)).toBe("remote-url");
  choose(controls.style, "mediblation");
  choose(controls.background, "invalid");
  expect(root.dataset.readingBackground).toBe("wash");
  expect(controls.background.value).toBe("wash");
  expect(localStorage.getItem(backgroundKey)).toBe("remote-url");
});

it("keeps controls usable when local storage is unavailable", () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new DOMException("Stockage indisponible", "SecurityError");
  });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("Stockage indisponible", "SecurityError");
  });
  const controls = mount();
  expectPalette("day");
  choose(controls.mode, "night");
  choose(controls.style, "mediblation");
  choose(controls.background, "paper");
  expectPalette("night", "mediblation");
  expect(root.dataset.readingBackground).toBe("paper");
});

it("updates across windows and stops reacting after disposal", () => {
  mount();
  localStorage.setItem(modeKey, "night");
  window.dispatchEvent(new StorageEvent("storage", { key: modeKey }));
  expectPalette("night");
  localStorage.setItem(styleKey, "mediblation");
  window.dispatchEvent(new StorageEvent("storage", { key: styleKey }));
  expectPalette("night", "mediblation");
  localStorage.setItem(backgroundKey, "edges");
  window.dispatchEvent(new StorageEvent("storage", { key: backgroundKey }));
  expect(root.dataset.readingBackground).toBe("edges");

  localStorage.clear();
  window.dispatchEvent(new StorageEvent("storage"));
  expectPalette("day");
  expect(root.dataset.appearanceStyle).toBe("classic");
  expect(root.dataset.readingBackground).toBeUndefined();
  vi.advanceTimersByTime(1);
  expect(vi.getTimerCount()).toBe(1);
  dispose?.();
  expect(vi.getTimerCount()).toBe(0);
  vi.setSystemTime(localTime(22));
  window.dispatchEvent(new Event("focus"));
  expectPalette("day");
});
