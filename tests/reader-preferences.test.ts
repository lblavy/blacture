import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mountReadingPreferences } from "../src/reader/preferences";
import {
  readReaderAppearance,
  saveFontSize,
  saveReaderAppearance,
} from "../src/storage";

vi.mock("../src/storage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/storage")>()),
  defaultFontSize: 20,
  isFontSize: (value: number) => [14, 16, 20, 24].includes(value),
  readFontSize: vi.fn().mockResolvedValue(20),
  saveFontSize: vi.fn().mockResolvedValue(undefined),
  readReaderAppearance: vi.fn(
    async (key: "fontFamily" | "lineSpacing" | "textWidth") =>
      key === "fontFamily" ? "serif" : "standard",
  ),
  saveReaderAppearance: vi.fn().mockResolvedValue(undefined),
}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("innerHeight", 400);
  vi.stubGlobal("scrollBy", vi.fn());
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function select(values: string[]) {
  const element = document.createElement("select");
  for (const value of values) element.append(new Option(value, value));
  return element;
}

function reader() {
  const slider = document.createElement("input");
  slider.type = "range";
  slider.min = "14";
  slider.max = "30";
  slider.step = "2";
  const contents = document.createElement("article");
  const status = document.createElement("output");
  const toolbar = document.createElement("header");
  vi.spyOn(toolbar, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 390, 60),
  );
  const fontFamily = select(["serif", "sans-serif"]);
  const textWidth = select(["narrow", "standard", "wide"]);
  const lineSpacing = select(["standard", "airy"]);
  const widthSetting = document.createElement("div");
  widthSetting.append(textWidth);
  const column = document.createElement("div");
  const sheet = document.createElement("div");
  column.append(sheet);
  sheet.append(contents);
  const positionAdjusted = vi.fn();
  const settled = mountReadingPreferences(
    {
      fontSize: slider,
      fontFamily,
      textWidth,
      lineSpacing,
      widthSetting,
      column,
      sheet,
    },
    contents,
    status,
    { toolbar, positionAdjusted },
  );
  return {
    slider,
    contents,
    settled,
    status,
    fontFamily,
    textWidth,
    lineSpacing,
    sheet,
    column,
    widthSetting,
    positionAdjusted,
  };
}

function block(
  contents: HTMLElement,
  top: number,
  height: number,
  newTop: number,
  newHeight: number,
) {
  const paragraph = document.createElement("p");
  paragraph.dataset.blockId = "lecture";
  contents.append(paragraph);
  vi.spyOn(paragraph, "getBoundingClientRect").mockImplementation(() =>
    contents.style.getPropertyValue("--reader-font-size") === "1.5rem"
      ? new DOMRect(0, newTop, 390, newHeight)
      : new DOMRect(0, top, 390, height),
  );
}

function enlarge(slider: HTMLInputElement) {
  slider.value = "24";
  slider.dispatchEvent(new Event("change"));
}

it("garde au même endroit le premier bloc lisible après changement de taille", async () => {
  const { slider, contents, settled } = reader();
  block(contents, 10, 30, 3000, 90);
  block(contents, 285, 50, 3746, 100);
  enlarge(slider);
  expect(window.scrollBy).toHaveBeenCalledExactlyOnceWith({
    top: 3461,
    behavior: "instant",
  });
  await settled();
  expect(saveFontSize).toHaveBeenCalledExactlyOnceWith(24);
});

it("conserve la fraction en haut de la zone de lecture dans un bloc plus haut que l’écran", () => {
  const { slider, contents } = reader();
  block(contents, -300, 720, -400, 1000);
  enlarge(slider);
  expect(window.scrollBy).toHaveBeenCalledExactlyOnceWith({
    top: 40,
    behavior: "instant",
  });
});

it("garde visible un paragraphe partiellement rogné qui rétrécit", () => {
  const { slider, contents } = reader();
  block(contents, 0, 100, -40, 60);
  enlarge(slider);
  expect(window.scrollBy).toHaveBeenCalledExactlyOnceWith({
    top: -64,
    behavior: "instant",
  });
});

it("applique le plus petit cran en direct et enregistre une fois le geste terminé", async () => {
  const { slider, contents, settled } = reader();
  slider.value = "16";
  slider.dispatchEvent(new Event("input"));
  slider.value = "14";
  slider.dispatchEvent(new Event("input"));
  expect(contents.style.getPropertyValue("--reader-font-size")).toBe(
    "0.875rem",
  );
  expect(slider.getAttribute("aria-valuetext")).toBe("14 pixels");
  await settled();
  expect(saveFontSize).not.toHaveBeenCalled();
  expect(slider.value).toBe("14");
  slider.dispatchEvent(new Event("change"));
  await settled();
  expect(saveFontSize).toHaveBeenCalledExactlyOnceWith(14);
});

it("signale l’échec d’enregistrement de la taille jusqu’au prochain succès", async () => {
  vi.mocked(saveFontSize).mockRejectedValueOnce(
    new Error("Stockage indisponible"),
  );
  const { slider, settled, status } = reader();
  enlarge(slider);
  await expect(settled()).rejects.toThrow();
  expect(status.hasAttribute("data-error")).toBe(true);
  expect(status.textContent).toMatch(/enregistrer la taille/u);

  enlarge(slider);
  await settled();
  expect(status.hasAttribute("data-error")).toBe(false);
  expect(status.textContent).toBe("");
});

it("applique les trois réglages et conserve les écritures indépendantes", async () => {
  const { fontFamily, textWidth, lineSpacing, contents, sheet, settled } =
    reader();
  const edits = [
    [fontFamily, "sans-serif"],
    [textWidth, "wide"],
    [lineSpacing, "airy"],
  ] as const;
  for (const [field, value] of edits) {
    field.value = value;
    field.dispatchEvent(new Event("input"));
  }
  expect(contents.dataset.fontFamily).toBe("sans-serif");
  expect(sheet.style.getPropertyValue("--reader-sheet-max-width")).toBe(
    "55rem",
  );
  expect(contents.dataset.lineSpacing).toBe("airy");
  expect(saveReaderAppearance).not.toHaveBeenCalled();
  for (const [field] of edits) field.dispatchEvent(new Event("change"));
  await settled();
  expect(vi.mocked(saveReaderAppearance).mock.calls).toEqual([
    ["fontFamily", "sans-serif"],
    ["textWidth", "wide"],
    ["lineSpacing", "airy"],
  ]);
});

it("garde un passage visible lors d’un changement d’interligne", () => {
  const { lineSpacing, contents, positionAdjusted } = reader();
  const paragraph = document.createElement("p");
  paragraph.dataset.blockId = "lecture";
  contents.append(paragraph);
  vi.spyOn(paragraph, "getBoundingClientRect").mockImplementation(
    () =>
      new DOMRect(
        0,
        contents.dataset.lineSpacing === "airy" ? 280 : 120,
        390,
        40,
      ),
  );
  lineSpacing.value = "airy";
  lineSpacing.dispatchEvent(new Event("change"));
  expect(window.scrollBy).toHaveBeenCalledExactlyOnceWith({
    top: 160,
    behavior: "instant",
  });
  expect(positionAdjusted).toHaveBeenCalled();
});

it("applique les préférences relues en laissant la priorité à une saisie récente", async () => {
  vi.mocked(readReaderAppearance)
    .mockResolvedValueOnce("sans-serif")
    .mockResolvedValueOnce("wide")
    .mockResolvedValueOnce("airy");
  const { contents, fontFamily, textWidth, lineSpacing, settled } = reader();
  lineSpacing.value = "standard";
  lineSpacing.dispatchEvent(new Event("input"));
  await settled();
  expect(fontFamily.value).toBe("sans-serif");
  expect(textWidth.value).toBe("wide");
  expect(lineSpacing.value).toBe("standard");
  expect(contents.dataset.lineSpacing).toBe("standard");
});

it("masque la largeur lorsque la colonne se rétrécit et retrouve le choix", () => {
  let resized = () => {};
  const observer = {
    observe: vi.fn(),
    disconnect: vi.fn(),
  };
  vi.stubGlobal(
    "ResizeObserver",
    vi.fn(function (callback: () => void) {
      resized = callback;
      return observer;
    }),
  );
  const { textWidth, widthSetting, column } = reader();
  expect(observer.observe).toHaveBeenCalledWith(column);
  const bounds = vi.spyOn(column, "getBoundingClientRect");
  bounds.mockReturnValue(new DOMRect(0, 0, 900, 600));
  resized();
  expect(widthSetting.hidden).toBe(false);
  textWidth.value = "wide";
  bounds.mockReturnValue(new DOMRect(0, 0, 500, 600));
  resized();
  expect(widthSetting.hidden).toBe(true);
  bounds.mockReturnValue(new DOMRect(0, 0, 900, 600));
  resized();
  expect(widthSetting.hidden).toBe(false);
  expect(textWidth.value).toBe("wide");
});
