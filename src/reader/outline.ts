import type { ProgressState, ReadingMode } from "../domain/progress";
import type { ImportedSection } from "../import";
import type { CatalogProgress } from "../storage";
import { progressLabel } from "./progress-session";

interface Branch {
  disclosure: HTMLDetailsElement;
  fill: () => void;
}

interface ProgressIndicators {
  check: HTMLButtonElement;
  mark: HTMLElement;
  percent: HTMLElement;
  description: HTMLElement;
  reset: HTMLButtonElement;
}

export function createOutline(
  container: HTMLElement,
  panel: HTMLDetailsElement,
  goTo: (fragment: string) => void,
  changeReadingMode?: (id: string, mode: ReadingMode) => void,
) {
  const children = new Map<string | null, ImportedSection[]>();
  const byId = new Map<string, ImportedSection>();
  const buttons = new Map<string, HTMLButtonElement>();
  const indicators = new Map<string, ProgressIndicators>();
  const branches = new Map<string, Branch>();
  let current: string | undefined;
  let statuses: Readonly<
    Record<string, Pick<CatalogProgress, "status" | "percent">>
  > = {};
  let modes: ProgressState["modes"] = {};

  function show(sections: ImportedSection[]) {
    children.clear();
    byId.clear();
    buttons.clear();
    indicators.clear();
    branches.clear();
    statuses = {};
    modes = {};
    current = undefined;
    for (const section of sections) addSection(section);
    container.replaceChildren(renderList(children.get(null) ?? []));
  }

  function addSection(section: ImportedSection) {
    byId.set(section.id, section);
    const group = children.get(section.parentId) ?? [];
    group.push(section);
    children.set(section.parentId, group);
  }

  function renderList(sections: ImportedSection[]) {
    const list = document.createElement("ul");
    for (const section of sections) list.append(renderSection(section));
    return list;
  }

  function renderSection(section: ImportedSection) {
    const item = document.createElement("li");
    const title = section.title || "Section sans titre";
    const fragment = section.fragmentIds[0];
    const button = document.createElement("button");
    button.type = "button";
    button.className = "outline-navigation";
    button.disabled = !fragment;
    if (fragment) button.addEventListener("click", () => goTo(fragment));
    if (section.id === current) button.setAttribute("aria-current", "location");
    buttons.set(section.id, button);
    item.append(renderEntry(section.id, title, button));
    const subsections = children.get(section.id);
    if (subsections?.length)
      item.append(makeBranch(section.id, title, subsections));
    return item;
  }

  function renderEntry(id: string, title: string, button: HTMLButtonElement) {
    const entry = document.createElement("div");
    entry.className = "outline-entry";
    const check = document.createElement("button");
    check.type = "button";
    check.className = "outline-progress-toggle";
    check.setAttribute("role", "checkbox");
    check.setAttribute("aria-label", `Lecture de ${title}`);
    check.addEventListener("click", () => {
      const mode = statuses[id]?.status === "complete" ? "unread" : "read";
      changeReadingMode?.(id, mode);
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
    description.id = `section-progress-${indicators.size}`;
    description.hidden = true;
    check.setAttribute("aria-describedby", description.id);
    button.setAttribute("aria-describedby", description.id);
    const reset = resetButton(id, title);
    const progress = { check, mark, percent, description, reset };
    indicators.set(id, progress);
    renderProgress(id, progress);
    entry.append(check, button, reset, description);
    return entry;
  }

  function resetButton(id: string, title: string) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "outline-reset-mode";
    button.textContent = "↺";
    button.title = `Rétablir le suivi automatique de ${title}`;
    button.setAttribute("aria-label", button.title);
    button.addEventListener("click", () => changeReadingMode?.(id, "auto"));
    return button;
  }

  function makeBranch(
    id: string,
    title: string,
    subsections: ImportedSection[],
  ) {
    const disclosure = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = "Sous-sections";
    summary.setAttribute("aria-label", `Sous-sections de ${title}`);
    disclosure.append(summary);
    let rendered = false;
    function fill() {
      if (rendered) return;
      rendered = true;
      disclosure.append(renderList(subsections));
    }
    disclosure.addEventListener("toggle", () => {
      if (disclosure.open) fill();
    });
    branches.set(id, { disclosure, fill });
    return disclosure;
  }

  function revealCurrent() {
    if (!current || !panel.open) return;
    const ancestors = new Set<string>();
    for (
      let id = byId.get(current)?.parentId;
      id && !ancestors.has(id);
      id = byId.get(id)?.parentId
    )
      ancestors.add(id);
    for (const id of Array.from(ancestors).reverse()) {
      const branch = branches.get(id);
      if (branch) {
        branch.disclosure.open = true;
        branch.fill();
      }
    }
    const button = buttons.get(current);
    if (button) scrollEntryIntoView(container, button);
  }

  panel.addEventListener("toggle", revealCurrent);
  function select(id: string) {
    if (current === id) return;
    if (current) buttons.get(current)?.removeAttribute("aria-current");
    current = id;
    buttons.get(id)?.setAttribute("aria-current", "location");
    revealCurrent();
  }

  function renderProgress(
    id: string,
    { check, mark, percent, description, reset }: ProgressIndicators,
  ) {
    const state = statuses[id];
    const status = state?.status ?? "unstarted";
    if (mark.dataset.status !== status) mark.dataset.status = status;
    setCheckState(check, state, Boolean(changeReadingMode));
    setResetState(reset, check, modes[id]);
    const suffix = state?.status === "partial" ? ` (${state.percent} %)` : "";
    if (percent.textContent !== suffix) percent.textContent = suffix;
    if (percent.hidden !== !suffix) percent.hidden = !suffix;
    const descriptionText = state ? progressLabel(state) : "";
    if (description.textContent !== descriptionText)
      description.textContent = descriptionText;
  }

  function setProgress(
    sections: typeof statuses,
    explicitModes: typeof modes = {},
  ) {
    statuses = sections;
    modes = explicitModes;
    for (const [id, progress] of indicators) renderProgress(id, progress);
  }

  return { show, select, setProgress };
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
