import { setStatusMessage } from "../status-message";
import {
  defaultFontSize,
  isFontSize,
  readFontSize,
  saveFontSize,
  type FontSize,
} from "../storage";

const readFailure = "Impossible de relire la taille du texte.";
const saveFailure = "Impossible d’enregistrer la taille du texte.";

interface ReadingAnchor {
  element: HTMLElement;
  fraction: number;
  viewportY: number;
}

function captureAnchor(
  contents: HTMLElement,
  toolbar?: HTMLElement,
): ReadingAnchor | undefined {
  const viewportTop = Math.max(0, toolbar?.getBoundingClientRect().bottom ?? 0);
  const viewportHeight = window.innerHeight - viewportTop;
  if (viewportHeight <= 0) return undefined;

  for (const element of contents.querySelectorAll<HTMLElement>(
    "[data-block-id]",
  )) {
    const { top, bottom, height } = element.getBoundingClientRect();
    if (height <= 0 || bottom <= viewportTop || top >= window.innerHeight)
      continue;
    const fraction =
      height > viewportHeight && top < viewportTop
        ? (viewportTop - top) / height
        : 0;
    return { element, fraction, viewportY: top + fraction * height };
  }
  return undefined;
}

function restoreAnchor({ element, fraction, viewportY }: ReadingAnchor) {
  const { top, height } = element.getBoundingClientRect();
  const distance = top + fraction * height - viewportY;
  if (distance) window.scrollBy({ top: distance, behavior: "instant" });
}

export function applyFontPreference(
  slider: HTMLInputElement,
  contents: HTMLElement,
  status: HTMLElement,
  toolbar?: HTMLElement,
  positionAdjusted?: () => void,
) {
  let revision = 0;
  let writing = Promise.resolve();
  let failedWrites = 0;
  function apply(size: FontSize) {
    slider.value = String(size);
    slider.setAttribute("aria-valuetext", `${size} pixels`);
    const cssSize = `${size / 16}rem`;
    if (contents.style.getPropertyValue("--reader-font-size") === cssSize)
      return;
    const anchor = captureAnchor(contents, toolbar);
    contents.style.setProperty("--reader-font-size", cssSize);
    if (anchor) restoreAnchor(anchor);
    positionAdjusted?.();
  }
  apply(defaultFontSize);
  void readFontSize().then(
    (size) => {
      if (revision === 0) apply(size);
    },
    () => {
      if (revision === 0) setStatusMessage(status, readFailure, true);
    },
  );
  slider.addEventListener("input", () => {
    const size = slider.valueAsNumber;
    if (!isFontSize(size)) return;
    revision++;
    apply(size);
  });
  slider.addEventListener("change", () => {
    const size = slider.valueAsNumber;
    if (!isFontSize(size)) return;
    const latest = ++revision;
    apply(size);
    writing = writing
      .then(() => saveFontSize(size))
      .then(() => {
        if (
          latest === revision &&
          [readFailure, saveFailure].includes(status.textContent ?? "")
        )
          setStatusMessage(status, "");
      })
      .catch(() => {
        failedWrites++;
        if (latest === revision) setStatusMessage(status, saveFailure, true);
      });
  });
  return async () => {
    const before = failedWrites;
    await writing;
    if (failedWrites !== before)
      throw new Error("L’enregistrement de la taille du texte a échoué.");
  };
}
