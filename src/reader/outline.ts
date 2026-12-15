import "./outline-filter.css";
import type {
  ProgressState,
  ReadingMode,
  ReadingSummary,
} from "../domain/progress";
import type { ImportedSection } from "../import";
import type { CatalogProgress } from "../storage";
import { partialProgressPercentLabel, progressLabel } from "./progress-session";

interface ProgressIndicators {
  check: HTMLButtonElement;
  mark: HTMLElement;
  percent: HTMLElement;
  description: HTMLElement;
  reset: HTMLButtonElement;
}

type SectionProgress = Pick<
  ReadingSummary,
  "status" | "percent" | "remainingWeight"
>;

const readingWeightPerMinute = 600;
const underOneMinute = "<1min";

function remainingTime(weight: number) {
  if (weight <= 0) return "";
  if (weight < readingWeightPerMinute) return underOneMinute;
  const minutes = Math.round(weight / readingWeightPerMinute);
  if (minutes < 60) return `~${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return `~${hours} h${remainder ? ` ${String(remainder).padStart(2, "0")}` : ""}`;
}

function progressDescription(state: SectionProgress, duration: string) {
  const label = progressLabel(state);
  if (!duration) return label;
  if (duration === underOneMinute)
    return `${label}. Moins d’une minute de lecture restante.`;
  return `${label}. Temps restant estimé : ${duration.slice(1)}.`;
}

function renderProgressSuffix(
  suffix: HTMLElement,
  percent: string,
  duration: string,
) {
  const labels = [percent, duration].filter(Boolean);
  const text = labels.length ? ` (${labels.join(" · ")})` : "";
  if (suffix.hidden !== !text) suffix.hidden = !text;
  if (suffix.textContent === text) return;
  suffix.replaceChildren();
  for (const [index, label] of labels.entries()) {
    const part = document.createElement("span");
    const prefix = index === 0 ? "(" : "";
    const end = index === labels.length - 1 ? ")" : " ·";
    part.textContent = `${prefix}${label}${end}`;
    suffix.append(" ", part);
  }
}

function createOutlineTree(visible?: ReadonlySet<string>) {
  return {
    list: document.createElement("ul"),
    buttons: new Map<string, HTMLButtonElement>(),
    indicators: new Map<string, ProgressIndicators>(),
    branches: new Map<string, () => void>(),
    visible,
  };
}

type OutlineTree = ReturnType<typeof createOutlineTree>;

function sectionTitle(section: ImportedSection) {
  return section.title || "Section sans titre";
}

function normalizeTitle(title: string) {
  return title
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim();
}

function createFilterToggle(controls: HTMLElement) {
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "outline-filter-toggle";
  toggle.setAttribute("aria-label", "Filtrer le sommaire");
  toggle.setAttribute("aria-controls", controls.id);
  toggle.setAttribute("aria-expanded", "false");
  const svgNamespace = "http://www.w3.org/2000/svg";
  const icon = document.createElementNS(svgNamespace, "svg");
  icon.setAttribute("viewBox", "0 0 24 24");
  icon.setAttribute("aria-hidden", "true");
  icon.setAttribute("focusable", "false");
  const funnel = document.createElementNS(svgNamespace, "path");
  funnel.setAttribute("d", "M3 5h18l-7 8v5l-4 2v-7z");
  icon.append(funnel);
  toggle.append(icon);
  return toggle;
}

function mountTitleFilter(container: HTMLElement) {
  const controls = document.createElement("div");
  controls.className = "outline-filter";
  controls.id = `${container.id || "outline"}-filter`;
  controls.hidden = true;
  const toggle = createFilterToggle(controls);
  const field = document.createElement("input");
  field.type = "search";
  field.placeholder = "Filtrer les titres";
  field.setAttribute("aria-label", field.placeholder);
  field.autocomplete = "off";
  field.spellcheck = false;
  const clear = document.createElement("button");
  clear.type = "button";
  clear.textContent = "×";
  clear.setAttribute("aria-label", "Effacer le filtre");
  clear.hidden = true;
  const status = document.createElement("p");
  status.className = "outline-filter-status";
  status.setAttribute("role", "status");
  controls.append(field, clear);
  container.before(toggle, controls, status);
  return { toggle, controls, field, clear, status };
}

export function createOutline(
  container: HTMLElement,
  panel: HTMLDetailsElement,
  goTo: (fragment: string) => void,
  changeReadingMode?: (id: string, mode: ReadingMode) => void,
) {
  const children = new Map<string | null, ImportedSection[]>();
  const byId = new Map<string, ImportedSection>();
  const titles = new Map<string, string>();
  const filter = mountTitleFilter(container);
  let fullTree = createOutlineTree();
  let shownTree = fullTree;
  let query = "";
  let unfilteredScroll = 0;
  let unfilteredCurrent: string | undefined;
  let current: string | undefined;
  let statuses: Readonly<Record<string, SectionProgress>> = {};
  let modes: ProgressState["modes"] = {};
  let markSection = changeReadingMode;

  function show(sections: ImportedSection[]) {
    children.clear();
    byId.clear();
    titles.clear();
    statuses = {};
    modes = {};
    current = undefined;
    query = "";
    setFilterVisibility(false);
    filter.field.value = "";
    filter.clear.hidden = true;
    filter.status.textContent = "";
    fullTree = createOutlineTree();
    shownTree = fullTree;
    for (const section of sections) addSection(section);
    renderList(fullTree, children.get(null) ?? [], fullTree.list);
    container.replaceChildren(fullTree.list);
    container.scrollTop = 0;
  }

  function addSection(section: ImportedSection) {
    byId.set(section.id, section);
    titles.set(section.id, normalizeTitle(sectionTitle(section)));
    const group = children.get(section.parentId) ?? [];
    group.push(section);
    children.set(section.parentId, group);
  }

  function matchingTitles(term: string) {
    const visible = new Set<string>();
    for (const [id, title] of titles) {
      if (!title.includes(term)) continue;
      for (
        let section = byId.get(id);
        section && !visible.has(section.id);
        section = byId.get(section.parentId ?? "")
      ) {
        visible.add(section.id);
      }
    }
    return visible;
  }

  function restoreOutline() {
    shownTree = fullTree;
    for (const [id, indicator] of fullTree.indicators)
      renderProgress(id, indicator);
    filter.status.textContent = "";
    container.replaceChildren(fullTree.list);
    container.scrollTop = unfilteredScroll;
    if (current !== unfilteredCurrent) revealCurrent();
  }

  function applyFilter() {
    filter.clear.hidden = filter.field.value === "";
    const term = normalizeTitle(filter.field.value);
    if (query === term) return;
    query = term;
    if (!term) {
      restoreOutline();
      return;
    }
    if (shownTree === fullTree) {
      unfilteredScroll = container.scrollTop;
      unfilteredCurrent = current;
    }
    const visible = matchingTitles(term);
    const result = createOutlineTree(visible);
    renderList(result, children.get(null) ?? [], result.list);
    for (const expand of result.branches.values()) expand();
    shownTree = result;
    filter.status.textContent = visible.size
      ? ""
      : "Aucun titre ne correspond.";
    container.replaceChildren(result.list);
    container.scrollTop = 0;
  }

  function setFilterVisibility(open: boolean) {
    filter.controls.hidden = !open;
    filter.toggle.setAttribute("aria-expanded", String(open));
  }

  function resetFilter() {
    filter.field.value = "";
    applyFilter();
  }

  function clearFilter() {
    filter.field.focus({ preventScroll: true });
    resetFilter();
  }

  filter.toggle.addEventListener("click", () => {
    const open = filter.controls.hidden === true;
    setFilterVisibility(open);
    if (open) {
      filter.field.focus({ preventScroll: true });
    } else {
      filter.toggle.focus({ preventScroll: true });
      resetFilter();
    }
  });
  filter.field.addEventListener("input", (event) => {
    if (filter.controls.hidden) return;
    if (!(event instanceof InputEvent && event.isComposing)) applyFilter();
  });
  filter.field.addEventListener("compositionend", () => {
    if (!filter.controls.hidden) applyFilter();
  });
  filter.field.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || event.isComposing || !filter.field.value)
      return;
    event.preventDefault();
    event.stopPropagation();
    clearFilter();
  });
  filter.clear.addEventListener("click", clearFilter);

  function renderList(
    tree: OutlineTree,
    sections: ImportedSection[],
    list: HTMLUListElement,
  ) {
    for (const section of sections)
      if (!tree.visible || tree.visible.has(section.id))
        list.append(renderSection(tree, section));
  }

  function renderSection(tree: OutlineTree, section: ImportedSection) {
    const item = document.createElement("li");
    const title = sectionTitle(section);
    const fragment = section.fragmentIds[0];
    const button = document.createElement("button");
    button.type = "button";
    button.className = "outline-navigation";
    button.disabled = !fragment;
    if (fragment) button.addEventListener("click", () => goTo(fragment));
    if (section.id === current) button.setAttribute("aria-current", "location");
    tree.buttons.set(section.id, button);
    const entry = renderEntry(tree, section.id, title, button);
    item.append(entry);
    const subsections = children.get(section.id);
    if (subsections?.some(({ id }) => !tree.visible || tree.visible.has(id))) {
      const { toggle, list } = makeBranch(tree, section.id, title, subsections);
      entry.prepend(toggle);
      item.append(list);
    }
    return item;
  }

  function renderEntry(
    tree: OutlineTree,
    id: string,
    title: string,
    button: HTMLButtonElement,
  ) {
    const entry = document.createElement("div");
    entry.className = "outline-entry";
    const check = document.createElement("button");
    check.type = "button";
    check.className = "outline-progress-toggle";
    check.setAttribute("role", "checkbox");
    check.setAttribute("aria-label", `Lecture de ${title}`);
    check.addEventListener("click", () => {
      const mode = statuses[id]?.status === "complete" ? "unread" : "read";
      if (mode === "unread" && !confirmBranchReset(id, title)) return;
      markSection?.(id, mode);
    });
    const mark = document.createElement("span");
    mark.className = "outline-progress-mark";
    mark.setAttribute("aria-hidden", "true");
    check.append(mark);
    const label = document.createElement("span");
    label.className = "outline-title";
    const percent = document.createElement("span");
    percent.className = "outline-progress-percent";
    percent.setAttribute("aria-hidden", "true");
    label.append(title, percent);
    button.append(label);

    const description = document.createElement("span");
    description.className = "outline-progress-description";
    description.id = `section-progress-${tree.indicators.size}`;
    description.hidden = true;
    check.setAttribute("aria-describedby", description.id);
    button.setAttribute("aria-describedby", description.id);
    const reset = resetButton(id, title);
    const progress = { check, mark, percent, description, reset };
    tree.indicators.set(id, progress);
    renderProgress(id, progress);
    entry.append(check, button, reset, description);
    return entry;
  }

  function confirmBranchReset(id: string, title: string) {
    const pending = [...(children.get(id) ?? [])];
    if (pending.length === 0) return true;
    for (const section of pending) {
      for (const child of children.get(section.id) ?? []) pending.push(child);
    }
    const description = pending.length === 1 ? "sous-section" : "sous-sections";
    return window.confirm(
      `Remettre à zéro la progression de « ${title} » et de ${pending.length} ${description} ?`,
    );
  }

  function resetButton(id: string, title: string) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "outline-reset-mode";
    button.textContent = "↺";
    button.title = `Rétablir le suivi automatique de ${title}`;
    button.setAttribute("aria-label", button.title);
    button.addEventListener("click", () => markSection?.(id, "auto"));
    return button;
  }

  function makeBranch(
    tree: OutlineTree,
    id: string,
    title: string,
    subsections: ImportedSection[],
  ) {
    const list = document.createElement("ul");
    list.id = `outline-subsections-${tree.branches.size}`;
    list.className = "outline-subsections";
    list.hidden = true;
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "outline-disclosure";
    toggle.setAttribute("aria-label", `Sous-sections de ${title}`);
    toggle.setAttribute("aria-controls", list.id);
    toggle.setAttribute("aria-expanded", "false");
    function setExpanded(expanded: boolean) {
      if (expanded && !list.childElementCount)
        renderList(tree, subsections, list);
      list.hidden = !expanded;
      toggle.setAttribute("aria-expanded", String(expanded));
    }
    toggle.addEventListener("click", () => setExpanded(list.hidden === true));
    tree.branches.set(id, () => setExpanded(true));
    return { toggle, list };
  }

  function revealCurrent() {
    if (!current || !panel.open) return;
    if (shownTree.visible && !shownTree.visible.has(current)) return;
    revealAncestors(current);
    const button = shownTree.buttons.get(current);
    if (button) scrollEntryIntoView(container, button);
  }

  function revealAncestors(sectionId: string) {
    const ancestors = new Set<string>();
    for (
      let id = byId.get(sectionId)?.parentId;
      id && !ancestors.has(id);
      id = byId.get(id)?.parentId
    )
      ancestors.add(id);
    for (const id of Array.from(ancestors).reverse())
      shownTree.branches.get(id)?.();
  }

  panel.addEventListener("toggle", revealCurrent);
  function select(id: string) {
    if (current === id) return;
    updateCurrent(fullTree, id);
    if (shownTree !== fullTree) updateCurrent(shownTree, id);
    current = id;
    revealCurrent();
  }

  function updateCurrent(tree: OutlineTree, id: string) {
    if (current) tree.buttons.get(current)?.removeAttribute("aria-current");
    tree.buttons.get(id)?.setAttribute("aria-current", "location");
  }

  function renderProgress(
    id: string,
    { check, mark, percent, description, reset }: ProgressIndicators,
  ) {
    const state = statuses[id];
    const status = state?.status ?? "unstarted";
    if (mark.dataset.status !== status) mark.dataset.status = status;
    setCheckState(check, state, Boolean(markSection));
    setResetState(reset, check, modes[id]);
    const percentLabel =
      state?.status === "partial"
        ? partialProgressPercentLabel(state.percent)
        : "";
    const duration = remainingTime(state?.remainingWeight ?? 0);
    renderProgressSuffix(percent, percentLabel, duration);
    const descriptionText = state ? progressDescription(state, duration) : "";
    if (description.textContent !== descriptionText)
      description.textContent = descriptionText;
  }

  function setProgress(
    sections: typeof statuses,
    explicitModes: typeof modes = {},
  ) {
    statuses = sections;
    modes = explicitModes;
    for (const [id, progress] of shownTree.indicators)
      renderProgress(id, progress);
  }

  function setReadOnly(value: boolean) {
    const next = value ? undefined : changeReadingMode;
    if (markSection === next) return;
    markSection = next;
    for (const [id, progress] of shownTree.indicators)
      renderProgress(id, progress);
  }

  return { show, select, setProgress, setReadOnly };
}

function setResetState(
  reset: HTMLButtonElement,
  check: HTMLButtonElement,
  mode: ReadingMode | undefined,
) {
  const hidden = check.disabled || (mode !== "read" && mode !== "unread");
  if (reset.hidden === hidden) return;
  const restoreFocus = hidden && document.activeElement === reset;
  reset.hidden = hidden;
  if (restoreFocus) check.focus({ preventScroll: true });
}

function setCheckState(
  check: HTMLButtonElement,
  state: Pick<CatalogProgress, "status"> | undefined,
  canMark: boolean,
) {
  const status = state?.status;
  const checked =
    status === "partial" ? "mixed" : String(status === "complete");
  if (check.getAttribute("aria-checked") !== checked)
    check.setAttribute("aria-checked", checked);
  const disabled = !canMark || status === undefined || status === "empty";
  if (check.disabled !== disabled) check.disabled = disabled;
}

function scrollEntryIntoView(
  container: HTMLElement,
  button: HTMLButtonElement,
) {
  const height = container.clientHeight;
  if (!height) return;
  const viewportTop =
    container.getBoundingClientRect().top + container.clientTop;
  const entry = button.getBoundingClientRect();
  if (entry.top < viewportTop || entry.height > height) {
    container.scrollTop += entry.top - viewportTop;
  } else if (entry.bottom > viewportTop + height) {
    container.scrollTop += entry.bottom - (viewportTop + height);
  }
}
