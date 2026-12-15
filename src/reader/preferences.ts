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

interface PreferenceSurface {
  contents: HTMLElement;
  column: HTMLElement;
  sheet: HTMLElement;
  positionAdjusted?: (() => void) | undefined;
}

export interface ReadingPreferenceTarget extends PreferenceSurface {
  workId: string;
}

interface PreferencePane extends PreferenceSurface {
  workId: string | undefined;
}

interface Preference<Value> {
  control: HTMLInputElement | HTMLSelectElement;
  defaultValue: Value;
  read(workId?: string): Promise<Value>;
  save(value: Value, workId?: string): Promise<void>;
  selection(): Value | undefined;
  render(value: Value, pane: PreferenceSurface): void;
  describe?(value: Value): void;
  label: string;
}

interface PreferenceState<Value> {
  value: Value;
  revision: number;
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
  widthSetting: HTMLElement,
  signal?: AbortSignal,
) {
  let column: HTMLElement | undefined;
  function update() {
    if (!column) return;
    const rootSize =
      Number.parseFloat(getComputedStyle(document.documentElement).fontSize) ||
      16;
    const hidden =
      column.getBoundingClientRect().width <= columnWidths.narrow * rootSize;
    if (widthSetting.hidden !== hidden) widthSetting.hidden = hidden;
  }
  const observer =
    typeof ResizeObserver === "undefined"
      ? undefined
      : new ResizeObserver(update);
  signal?.addEventListener("abort", () => observer?.disconnect(), {
    once: true,
  });
  return (next: HTMLElement) => {
    if (column === next) return;
    observer?.disconnect();
    column = next;
    observer?.observe(column);
    update();
  };
}

function scopeArgument(workId: string | undefined): [] | [string] {
  return workId === undefined ? [] : [workId];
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
  const primary: PreferencePane = {
    workId: undefined,
    contents,
    column: controls.column,
    sheet: controls.sheet,
    positionAdjusted,
  };
  let secondary: ReadingPreferenceTarget | undefined;
  let active: PreferencePane = primary;
  const refreshers: ((discarded?: HTMLElement) => void)[] = [];
  const watchWidth = observeAvailableWidth(controls.widthSetting, signal);
  watchWidth(primary.column);

  function setTargets(
    primaryWorkId?: string,
    nextSecondary?: ReadingPreferenceTarget,
    activePane: "primary" | "secondary" = "primary",
  ) {
    const discarded =
      secondary?.contents !== nextSecondary?.contents
        ? secondary?.contents
        : undefined;
    primary.workId = primaryWorkId;
    secondary = nextSecondary;
    active = activePane === "secondary" && secondary ? secondary : primary;
    watchWidth(active.column);
    for (const refresh of refreshers) refresh(discarded);
  }

  function bind<Value>({
    control,
    defaultValue,
    read,
    save,
    selection,
    render,
    describe,
    label,
  }: Preference<Value>) {
    const readFailure = `Impossible de relire ${label}.`;
    const saveFailure = `Impossible d’enregistrer ${label}.`;
    const states = new Map<string | undefined, PreferenceState<Value>>();
    const applied = new WeakMap<HTMLElement, Value>();

    function apply(pane: PreferencePane) {
      const { value } = stateFor(pane.workId);
      if (pane === active) {
        control.value = String(value);
        describe?.(value);
      }
      if (applied.get(pane.contents) === value) return;
      const anchor = captureAnchor(pane.contents, toolbar);
      render(value, pane);
      applied.set(pane.contents, value);
      if (anchor) restoreAnchor(anchor);
      pane.positionAdjusted?.();
    }

    function refresh(discarded?: HTMLElement) {
      if (discarded) applied.delete(discarded);
      apply(primary);
      if (secondary) apply(secondary);
    }

    function isCurrent(state: PreferenceState<Value>, revision: number) {
      return state.revision === revision && !signal?.aborted;
    }

    function stateFor(workId: string | undefined) {
      const existing = states.get(workId);
      if (existing) return existing;
      const state = {
        value: states.get(undefined)?.value ?? defaultValue,
        revision: 0,
      };
      states.set(workId, state);
      void read(...scopeArgument(workId)).then(
        (value) => {
          if (!isCurrent(state, 0)) return;
          state.value = value;
          refresh();
        },
        () => {
          if (active.workId === workId && isCurrent(state, 0))
            setStatusMessage(status, readFailure, true);
        },
      );
      return state;
    }

    function change(persist: boolean) {
      const value = selection();
      if (value === undefined) return;
      const { workId } = active;
      const state = stateFor(workId);
      state.value = value;
      const latest = ++state.revision;
      apply(active);
      if (!persist) return;
      writing = writing
        .then(() => save(value, ...scopeArgument(workId)))
        .then(() => {
          if (
            active.workId === workId &&
            isCurrent(state, latest) &&
            [readFailure, saveFailure].includes(status.textContent ?? "")
          )
            setStatusMessage(status, "");
        })
        .catch(() => {
          writeFailure = new Error(saveFailure);
          if (active.workId === workId && isCurrent(state, latest))
            setStatusMessage(status, saveFailure, true);
        });
    }

    refreshers.push(refresh);
    refresh();
    control.addEventListener("input", () => change(false), listenerOptions);
    control.addEventListener("change", () => change(true), listenerOptions);
  }

  function bindAppearance<Key extends AppearanceKey>(
    key: Key,
    label: string,
    render: (value: ReaderAppearance[Key], pane: PreferenceSurface) => void,
  ) {
    const control = controls[key];
    bind({
      control,
      defaultValue: defaultReaderAppearance[key],
      read: (...scope) => readReaderAppearance(key, ...scope),
      save: (value, ...scope) => saveReaderAppearance(key, value, ...scope),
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
    save: (...args) => saveFontSize(...args),
    selection: () => {
      const value = controls.fontSize.valueAsNumber;
      return isFontSize(value) ? value : undefined;
    },
    describe(value) {
      controls.fontSize.setAttribute("aria-valuetext", `${value} pixels`);
    },
    render(value, { contents }) {
      contents.style.setProperty("--reader-font-size", `${value / 16}rem`);
    },
    label: "la taille du texte",
  });
  bindAppearance("fontFamily", "la police", (value, { contents }) => {
    contents.dataset.fontFamily = value;
  });
  bindAppearance("textWidth", "la largeur du texte", (value, { sheet }) => {
    sheet.style.setProperty(
      "--reader-sheet-max-width",
      `${columnWidths[value]}rem`,
    );
  });
  bindAppearance("lineSpacing", "l’interligne", (value, { contents }) => {
    contents.dataset.lineSpacing = value;
  });
  async function settled() {
    const before = writeFailure;
    await writing;
    if (writeFailure !== before) throw writeFailure;
  }

  return Object.assign(settled, { setTargets });
}
