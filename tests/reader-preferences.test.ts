import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { applyFontPreference } from "../src/reader/preferences";
import { saveFontSize } from "../src/storage";

vi.mock("../src/storage", () => ({
  defaultFontSize: 20,
  isFontSize: (value: number) => [14, 16, 20, 24].includes(value),
  readFontSize: vi.fn().mockResolvedValue(20),
  saveFontSize: vi.fn().mockResolvedValue(undefined),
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
  const settled = applyFontPreference(slider, contents, status, toolbar);
  return { slider, contents, settled, status };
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
