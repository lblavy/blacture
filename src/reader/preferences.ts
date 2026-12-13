import { setStatusMessage } from "../status-message";
import {
  defaultFontSize,
  defaultReaderAppearance,
  isFontSize,
  isReaderAppearanceValue,
  readFontSize,
  readReaderAppearance,
  saveFontSize,
  saveReaderAppearance,
  type FontSize,
  type ReaderAppearance,
} from "../storage";
import { readingViewport, scrollReadingBy } from "./viewport";

type AppearanceKey = keyof ReaderAppearance;

const columnWidths = { narrow: 34, standard: 43, wide: 55 } as const;

export interface ReadingPreferenceControls {
  fontSize: HTMLInputElement;
  fontFamily: HTMLSelectElement;
  textWidth: HTMLSelectElement;
  lineSpacing: HTMLSelectElement;
  widthSetting: HTMLElement;
  column: HTMLElement;
  sheet: HTMLElement;
}

interface Preference<Value> {
  control: HTMLInputElement | HTMLSelectElement;
  defaultValue: Value;
  read(): Promise<Value>;
  save(value: Value): Promise<void>;
  selection(): Value | undefined;
  render(value: Value): void;
  label: string;
}

interface ReadingAnchor {
  element: HTMLElement;
  fraction: number;
  viewportY: number;
}

function captureAnchor(
  contents: HTMLElement,
  toolbar?: HTMLElement,
): ReadingAnchor | undefined {
  const viewport = readingViewport(contents, toolbar);
  if (viewport.bottom <= viewport.top) return undefined;

  for (const element of contents.querySelectorAll<HTMLElement>(
    "[data-block-id]",
  )) {
    const { top, bottom, height } = element.getBoundingClientRect();
    if (height <= 0 || bottom <= viewport.top || top >= viewport.bottom)
      continue;
    const fraction = Math.max(0, viewport.top - top) / height;
    return { element, fraction, viewportY: top + fraction * height };
  }
  return undefined;
}

function restoreAnchor({ element, fraction, viewportY }: ReadingAnchor) {
  const { top, height } = element.getBoundingClientRect();
  const distance = top + fraction * height - viewportY;
  if (distance) scrollReadingBy(element, distance);
}

function observeAvailableWidth(
  { column, widthSetting }: ReadingPreferenceControls,
  signal?: AbortSignal,
) {
  function update() {
    const rootSize =
      Number.parseFloat(getComputedStyle(document.documentElement).fontSize) ||
      16;
    const hidden =
      column.getBoundingClientRect().width <= columnWidths.narrow * rootSize;
    if (widthSetting.hidden !== hidden) widthSetting.hidden = hidden;
  }
  update();
  if (typeof ResizeObserver === "undefined") return;
  const observer = new ResizeObserver(update);
  observer.observe(column);
  signal?.addEventListener("abort", () => observer.disconnect(), {
    once: true,
  });
}

export function mountReadingPreferences(
  controls: ReadingPreferenceControls,
  contents: HTMLElement,
  status: HTMLElement,
  {
    toolbar,
    positionAdjusted,
    signal,
  }: {
    toolbar?: HTMLElement;
    positionAdjusted?: () => void;
    signal?: AbortSignal;
  },
) {
  let writing = Promise.resolve();
  let writeFailure: Error | undefined;
  const listenerOptions = signal ? { signal } : undefined;

  function bind<Value>({
    control,
    defaultValue,
    read,
    save,
    selection,
    render,
    label,
  }: Preference<Value>) {
    const readFailure = `Impossible de relire ${label}.`;
    const saveFailure = `Impossible d’enregistrer ${label}.`;
    let revision = 0;
    let applied: Value | undefined;
    function apply(value: Value) {
      control.value = String(value);
      if (applied === value) return;
      const anchor = captureAnchor(contents, toolbar);
      render(value);
      applied = value;
      if (anchor) restoreAnchor(anchor);
      positionAdjusted?.();
    }

    function currentVersion(version: number) {
      return revision === version && !signal?.aborted;
    }

    function change(persist: boolean) {
      const value = selection();
      if (value === undefined) return;
      const latest = ++revision;
      apply(value);
      if (!persist) return;
      writing = writing
        .then(() => save(value))
        .then(() => {
          if (
            currentVersion(latest) &&
            [readFailure, saveFailure].includes(status.textContent ?? "")
          )
            setStatusMessage(status, "");
        })
        .catch(() => {
          writeFailure = new Error(saveFailure);
          if (currentVersion(latest))
            setStatusMessage(status, saveFailure, true);
        });
    }

    apply(defaultValue);
    void read().then(
      (value) => {
        if (currentVersion(0)) apply(value);
      },
      () => {
        if (currentVersion(0)) setStatusMessage(status, readFailure, true);
      },
    );
    control.addEventListener("input", () => change(false), listenerOptions);
    control.addEventListener("change", () => change(true), listenerOptions);
  }

  function bindAppearance<Key extends AppearanceKey>(
    key: Key,
    label: string,
    render: (value: ReaderAppearance[Key]) => void,
  ) {
    const control = controls[key];
    bind({
      control,
      defaultValue: defaultReaderAppearance[key],
      read: () => readReaderAppearance(key),
      save: (value) => saveReaderAppearance(key, value),
      selection: () => {
        const value = control.value;
        return isReaderAppearanceValue(key, value) ? value : undefined;
      },
      render,
      label,
    });
  }

  bind<FontSize>({
    control: controls.fontSize,
    defaultValue: defaultFontSize,
    read: readFontSize,
    save: (value) => saveFontSize(value),
    selection: () => {
      const value = controls.fontSize.valueAsNumber;
      return isFontSize(value) ? value : undefined;
    },
    render: (value) => {
      controls.fontSize.setAttribute("aria-valuetext", `${value} pixels`);
      contents.style.setProperty("--reader-font-size", `${value / 16}rem`);
    },
    label: "la taille du texte",
  });
  bindAppearance("fontFamily", "la police", (value) => {
    contents.dataset.fontFamily = value;
  });
  bindAppearance("textWidth", "la largeur du texte", (value) => {
    controls.sheet.style.setProperty(
      "--reader-sheet-max-width",
      `${columnWidths[value]}rem`,
    );
  });
  bindAppearance("lineSpacing", "l’interligne", (value) => {
    contents.dataset.lineSpacing = value;
  });
  observeAvailableWidth(controls, signal);

  return async () => {
    const before = writeFailure;
    await writing;
    if (writeFailure !== before) throw writeFailure;
  };
}
