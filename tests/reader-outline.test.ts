import { expect, it, vi } from "vitest";
import type { ReadingMode } from "../src/domain/progress";
import type { ImportedSection } from "../src/import";
import { createOutline } from "../src/reader/outline";

function section(id: string, parentId: string | null = null): ImportedSection {
  return {
    id,
    parentId,
    title: id,
    level: parentId ? 2 : 1,
    fragmentIds: [`${id}-fragment`],
  };
}

function outline(open = true) {
  const panel = document.createElement("details");
  panel.open = open;
  const nav = document.createElement("nav");
  panel.append(nav);
  const goTo = vi.fn();
  const markRead = vi.fn<(id: string, mode: ReadingMode) => void>();
  return {
    nav,
    panel,
    goTo,
    markRead,
    ...createOutline(nav, panel, goTo, markRead),
  };
}

function filterTitles(
  panel: HTMLDetailsElement,
  query: string,
  isComposing = false,
) {
  panel
    .querySelector<HTMLButtonElement>(
      '[aria-label="Filtrer le sommaire"][aria-expanded="false"]',
    )
    ?.click();
  const field = panel.querySelector<HTMLInputElement>(
    '[aria-label="Filtrer les titres"]',
  )!;
  field.value = query;
  field.dispatchEvent(new InputEvent("input", { bubbles: true, isComposing }));
  return field;
}

function titles(nav: HTMLElement) {
  return Array.from(
    nav.querySelectorAll(".outline-title"),
    (label) => label.firstChild?.textContent,
  );
}

it("keeps navigation and protects reading progress during cross-book consultation", () => {
  const view = outline();
  view.show([section("Chapitre")]);
  view.setProgress({
    Chapitre: { status: "partial", percent: 35, remainingWeight: 0 },
  });
  const check = view.nav.querySelector<HTMLButtonElement>('[role="checkbox"]')!;
  const navigate = view.nav.querySelector<HTMLButtonElement>(
    ".outline-navigation",
  )!;

  view.setReadOnly(true);
  check.click();
  navigate.click();
  expect(check.disabled).toBe(true);
  expect(navigate.textContent).toBe("Chapitre (35 %)");
  expect(view.markRead).not.toHaveBeenCalled();
  expect(view.goTo).toHaveBeenCalledExactlyOnceWith("Chapitre-fragment");

  view.setReadOnly(false);
  check.click();
  expect(view.markRead).toHaveBeenCalledExactlyOnceWith("Chapitre", "read");
});

it("ouvre le champ du filtre à la demande puis le masque et restaure le sommaire", () => {
  const view = outline();
  document.body.append(view.panel);
  try {
    view.show([
      section("Partie I"),
      section("Introduction", "Partie I"),
      section("Partie II"),
      section("Conclusion", "Partie II"),
    ]);
    const expanded = view.nav.querySelector<HTMLButtonElement>(
      '[aria-label="Sous-sections de Partie I"]',
    )!;
    expanded.click();
    const toggle = view.panel.querySelector<HTMLButtonElement>(
      '[aria-label="Filtrer le sommaire"]',
    )!;
    expect(toggle).not.toBeNull();
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    const controls = document.getElementById(
      toggle.getAttribute("aria-controls")!,
    )!;
    const field = controls.querySelector<HTMLInputElement>(
      '[aria-label="Filtrer les titres"]',
    )!;
    expect(controls.hidden).toBe(true);

    toggle.click();
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(controls.hidden).toBe(false);
    expect(document.activeElement).toBe(field);
    filterTitles(view.panel, "conclusion");
    expect(titles(view.nav)).toEqual(["Partie II", "Conclusion"]);

    toggle.click();
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(controls.hidden).toBe(true);
    expect(field.value).toBe("");
    expect(document.activeElement).toBe(toggle);
    expect(view.panel.open).toBe(true);
    expect(titles(view.nav)).toEqual(["Partie I", "Introduction", "Partie II"]);
    expect(view.nav.querySelector('[aria-expanded="true"]')).toBe(expanded);
    expect(view.goTo).not.toHaveBeenCalled();
  } finally {
    view.panel.remove();
  }
});

it("filtre les titres imbriqués et répétés en conservant leurs ancêtres et leurs actions", () => {
  const view = outline();
  view.show([
    section("Partie I"),
    section("Poésie", "Partie I"),
    { ...section("source-a", "Poésie"), title: "Étude 道" },
    section("Annexe", "Partie I"),
    section("Partie II"),
    { ...section("source-b", "Partie II"), title: "Étude 道" },
  ]);
  expect(titles(view.nav)).toEqual(["Partie I", "Partie II"]);

  const field = filterTitles(view.panel, "  ETUDE 道  ", true);
  expect(titles(view.nav)).toEqual(["Partie I", "Partie II"]);
  field.dispatchEvent(
    new CompositionEvent("compositionend", { bubbles: true, data: "道" }),
  );
  expect(titles(view.nav)).toEqual([
    "Partie I",
    "Poésie",
    "Étude 道",
    "Partie II",
    "Étude 道",
  ]);
  expect(view.nav.querySelectorAll('[aria-expanded="true"]')).toHaveLength(3);
  expect(view.goTo).not.toHaveBeenCalled();
  view.select("source-b");
  view.setProgress({
    "source-b": { status: "partial", percent: 0.4, remainingWeight: 0 },
  });
  const current = view.nav.querySelector<HTMLButtonElement>(
    'button[aria-current="location"]',
  )!;
  expect(current.textContent).toBe("Étude 道 (< 1 %)");
  current
    .parentElement!.querySelector<HTMLButtonElement>('[role="checkbox"]')!
    .click();
  expect(view.markRead).toHaveBeenCalledExactlyOnceWith("source-b", "read");
  current.click();
  expect(view.goTo).toHaveBeenCalledExactlyOnceWith("source-b-fragment");
});

it("efface le filtre au clavier ou au bouton et restaure les dépliages et le défilement", () => {
  const view = outline();
  document.body.append(view.panel);
  try {
    view.show([
      section("Partie I"),
      section("Introduction", "Partie I"),
      section("Partie II"),
      section("Conclusion", "Partie II"),
    ]);
    const expanded = view.nav.querySelector<HTMLButtonElement>(
      '[aria-label="Sous-sections de Partie I"]',
    )!;
    expanded.click();
    view.nav.scrollTop = 42;

    const field = filterTitles(view.panel, "conclusion");
    const clear = view.panel.querySelector<HTMLButtonElement>(
      '[aria-label="Effacer le filtre"]',
    )!;
    expect(titles(view.nav)).toEqual(["Partie II", "Conclusion"]);
    expect(clear.hidden).toBe(false);
    view.setProgress({
      Introduction: { status: "partial", percent: 5, remainingWeight: 0 },
    });
    clear.click();
    expect(document.activeElement).toBe(field);
    expect(field.value).toBe("");
    expect(titles(view.nav)).toEqual(["Partie I", "Introduction", "Partie II"]);
    expect(view.nav.querySelector('[aria-expanded="true"]')).toBe(expanded);
    expect(view.nav.scrollTop).toBe(42);
    expect(
      view.nav
        .querySelector('[aria-label="Lecture de Introduction"]')
        ?.getAttribute("aria-checked"),
    ).toBe("mixed");

    filterTitles(view.panel, "introuvable");
    expect(titles(view.nav)).toEqual([]);
    const status = view.panel.querySelector('[role="status"]')!;
    expect(status.textContent).toBe("Aucun titre ne correspond.");
    field.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    expect(field.value).toBe("");
    expect(status.textContent).toBe("");
    expect(clear.hidden).toBe(true);
  } finally {
    view.panel.remove();
  }
});

it("réinitialise le filtre à l’ouverture d’un autre ouvrage", () => {
  const view = outline();
  view.show([section("Introduction")]);
  const field = filterTitles(view.panel, "introuvable");
  view.show([section("Nouvelle préface")]);
  expect(field.value).toBe("");
  expect(titles(view.nav)).toEqual(["Nouvelle préface"]);
  expect(view.panel.querySelector('[role="status"]')!.textContent).toBe("");
});

it("révèle le chemin de la rubrique choisie pendant le filtrage en conservant les autres dépliages", () => {
  const view = outline();
  view.show([
    section("Partie I"),
    section("Introduction", "Partie I"),
    section("Partie II"),
    section("Conclusion", "Partie II"),
    section("Annexes"),
    section("Sources", "Annexes"),
  ]);
  view.select("Introduction");
  filterTitles(view.panel, "conclusion");
  view.select("Conclusion");
  filterTitles(view.panel, "");
  expect(view.nav.querySelector('[aria-current="location"]')?.textContent).toBe(
    "Conclusion",
  );
  expect(
    Array.from(view.nav.querySelectorAll(".outline-disclosure"), (toggle) => [
      toggle.getAttribute("aria-label"),
      toggle.getAttribute("aria-expanded"),
    ]),
  ).toEqual([
    ["Sous-sections de Partie I", "true"],
    ["Sous-sections de Partie II", "true"],
    ["Sous-sections de Annexes", "false"],
  ]);
});

it("présente un indicateur compact et annonce la progression sans modifier le titre accessible", () => {
  const view = outline();
  view.show([
    section("Chapitre 1"),
    section("Chapitre 2"),
    section("Chapitre 3"),
  ]);
  view.select("Chapitre 2");
  view.setProgress({
    "Chapitre 1": { status: "unstarted", percent: 0, remainingWeight: 0 },
    "Chapitre 2": { status: "partial", percent: 38, remainingWeight: 0 },
    "Chapitre 3": { status: "complete", percent: 100, remainingWeight: 0 },
  });

  const entries = [...view.nav.querySelectorAll(".outline-entry")];
  const markers = entries.map((entry) =>
    entry.querySelector<HTMLElement>("button > .outline-progress-mark"),
  );
  expect(markers.map((mark) => mark?.dataset.status)).toEqual([
    "unstarted",
    "partial",
    "complete",
  ]);
  expect(
    markers.every((mark) => mark?.getAttribute("aria-hidden") === "true"),
  ).toBe(true);
  const suffixes = entries.map((entry) =>
    entry.querySelector<HTMLElement>(
      ".outline-title > .outline-progress-percent",
    ),
  );
  expect(suffixes.map((suffix) => suffix?.hidden)).toEqual([true, false, true]);
  expect(suffixes[1]?.textContent).toBe(" (38 %)");
  expect(suffixes[1]?.getAttribute("aria-hidden")).toBe("true");

  const statusDescriptions = entries.map((entry) => {
    const button = entry.querySelector(".outline-navigation")!;
    const description = entry.querySelector<HTMLElement>(
      ".outline-progress-description",
    )!;
    expect(button.getAttribute("aria-describedby")).toBe(description.id);
    expect(description.id).not.toMatch(/\s/u);
    expect(description.hidden).toBe(true);
    return description.textContent;
  });
  expect(statusDescriptions).toEqual([
    "Non commencé",
    "En cours · 38 %",
    "Terminé",
  ]);
  const current = entries[1]!.querySelector<HTMLButtonElement>(
    ".outline-navigation",
  )!;
  expect(current.getAttribute("aria-current")).toBe("location");
  current.click();
  expect(view.goTo).toHaveBeenCalledExactlyOnceWith("Chapitre 2-fragment");
  expect(markers[1]?.dataset.status).toBe("partial");
});

it("rétablit le suivi d’une seule section forcée et rend le focus à son indicateur", () => {
  const view = outline();
  document.body.append(view.panel);
  try {
    view.show([section("Préface"), section("Chapitre"), section("Annexe")]);
    const sections = {
      Préface: { status: "complete", percent: 100, remainingWeight: 0 },
      Chapitre: { status: "unstarted", percent: 0, remainingWeight: 0 },
      Annexe: { status: "complete", percent: 100, remainingWeight: 0 },
    } as const;
    view.setProgress(sections, { Préface: "read", Chapitre: "unread" });
    const buttons = [
      ...view.nav.querySelectorAll<HTMLButtonElement>(
        ".outline-reset-mode:not([hidden])",
      ),
    ];
    expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual([
      "Rétablir le suivi automatique de Préface",
      "Rétablir le suivi automatique de Chapitre",
    ]);
    const [reset, neighbor] = buttons as [HTMLButtonElement, HTMLButtonElement];
    reset.focus();
    reset.click();
    expect(view.markRead).toHaveBeenCalledExactlyOnceWith("Préface", "auto");
    expect(view.goTo).not.toHaveBeenCalled();
    view.setProgress(
      {
        ...sections,
        Préface: { status: "partial", percent: 42, remainingWeight: 0 },
      },
      { Préface: "auto", Chapitre: "unread" },
    );
    const check = reset.parentElement?.querySelector(
      ".outline-progress-toggle",
    );
    expect(document.activeElement).toBe(check);
    expect(check?.getAttribute("aria-checked")).toBe("mixed");
    expect(reset.hidden).toBe(true);
    expect(neighbor.hidden).toBe(false);
  } finally {
    view.panel.remove();
  }
});

it("applique la progression d’une sous-section au premier affichage puis met à jour l’indicateur en place", () => {
  const view = outline();
  view.show([
    section("Parent"),
    section("Sous-section", "Parent"),
    section("Voisine", "Parent"),
  ]);
  view.setProgress({
    Parent: { status: "partial", percent: 0, remainingWeight: 0 },
    "Sous-section": { status: "partial", percent: 0, remainingWeight: 0 },
    Voisine: { status: "unstarted", percent: 0, remainingWeight: 0 },
  });
  view.select("Sous-section");
  const current = view.nav.querySelector('button[aria-current="location"]')!;
  const mark = current.parentElement!.querySelector<HTMLElement>(
    ".outline-progress-mark",
  )!;
  const suffix = current.querySelector<HTMLElement>(
    ".outline-progress-percent",
  )!;
  expect(mark.dataset.status).toBe("partial");
  expect(suffix.textContent).toBe(" (< 1 %)");
  expect(suffix.hidden).toBe(false);
  expect(
    Array.from(
      view.nav.querySelectorAll(".outline-progress-percent:not([hidden])"),
      (label) => label.textContent,
    ),
  ).toEqual([" (< 1 %)", " (< 1 %)"]);

  for (const [percent, label] of [
    [0.2, "< 1 %"],
    [1, "1 %"],
  ] as const) {
    view.setProgress({
      "Sous-section": { status: "partial", percent, remainingWeight: 0 },
    });
    expect(suffix.textContent).toBe(` (${label})`);
    expect(
      current.parentElement?.querySelector(".outline-progress-description")
        ?.textContent,
    ).toBe(`En cours · ${label}`);
  }

  view.setProgress({
    "Sous-section": { status: "empty", percent: 0, remainingWeight: 0 },
  });
  expect(view.nav.querySelector('button[aria-current="location"]')).toBe(
    current,
  );
  expect(mark.dataset.status).toBe("empty");
  expect(suffix.hidden).toBe(true);
  expect(
    current.parentElement?.querySelector(".outline-progress-description")
      ?.textContent,
  ).toBe("Aucun passage à suivre");
});

it("affiche le temps restant sans modifier le nom du bouton de navigation", () => {
  const view = outline();
  view.show([section("Chapitre 2")]);
  const navigation = view.nav.querySelector(".outline-navigation")!;
  const suffix = navigation.querySelector<HTMLElement>(
    ".outline-progress-percent",
  )!;
  const description = view.nav.querySelector(".outline-progress-description")!;
  expect(suffix.hidden).toBe(true);

  view.setProgress({
    "Chapitre 2": { status: "partial", percent: 50, remainingWeight: 5000 },
  });
  expect(suffix.textContent).toBe(" (50 % · ~8 min)");
  expect(Array.from(suffix.children, (part) => part.textContent)).toEqual([
    "(50 % ·",
    "~8 min)",
  ]);
  expect(suffix.hidden).toBe(false);
  expect(suffix.getAttribute("aria-hidden")).toBe("true");
  expect(navigation.getAttribute("aria-describedby")).toBe(description.id);
  expect(description.textContent).toBe(
    "En cours · 50 %. Temps restant estimé : 8 min.",
  );
});

it.each([
  [599.9, " (<1min)"],
  [600, " (~1 min)"],
  [1000, " (~2 min)"],
  [1499.9, " (~2 min)"],
  [12500, " (~21 min)"],
  [36000, " (~1 h)"],
  [39000, " (~1 h 05)"],
])(
  "affiche le poids restant %s sans pourcentage avant lecture",
  (remainingWeight, expected) => {
    const view = outline();
    view.show([section("Chapitre")]);
    view.setProgress({
      Chapitre: { status: "unstarted", percent: 0, remainingWeight },
    });
    const suffix = view.nav.querySelector<HTMLElement>(
      ".outline-progress-percent",
    )!;
    expect(suffix.textContent).toBe(expected);
    expect(suffix.hidden).toBe(false);
    const description = view.nav.querySelector(
      ".outline-progress-description",
    )!;
    expect(description.textContent).not.toContain("~");

    view.setProgress({
      Chapitre: { status: "complete", percent: 100, remainingWeight: 0 },
    });
    expect(suffix.hidden).toBe(true);
  },
);

it("coche les sections indépendamment des titres de navigation", () => {
  const view = outline();
  view.show([section("Préface"), section("Chapitre"), section("Appendice")]);
  view.setProgress({
    Préface: { status: "partial", percent: 20, remainingWeight: 0 },
    Chapitre: { status: "complete", percent: 100, remainingWeight: 0 },
    Appendice: { status: "empty", percent: 0, remainingWeight: 0 },
  });
  const checkboxes = view.nav.querySelectorAll<HTMLButtonElement>(
    "button.outline-progress-toggle[role=checkbox]",
  );
  expect(checkboxes).toHaveLength(3);
  const [preface, chapter, appendix] = checkboxes;
  expect(preface!.getAttribute("aria-checked")).toBe("mixed");
  expect(preface!.getAttribute("aria-label")).toContain("Préface");
  expect(chapter!.getAttribute("aria-checked")).toBe("true");
  expect(appendix!.getAttribute("aria-checked")).toBe("false");
  expect(appendix!.disabled).toBe(true);
  preface!.click();
  chapter!.click();
  appendix!.click();
  expect(view.markRead.mock.calls).toEqual([
    ["Préface", "read"],
    ["Chapitre", "unread"],
  ]);
  expect(view.goTo).not.toHaveBeenCalled();

  view.setProgress({
    Préface: { status: "unstarted", percent: 0, remainingWeight: 0 },
  });
  expect(preface!.getAttribute("aria-checked")).toBe("false");
  preface!.click();
  expect(view.markRead).toHaveBeenLastCalledWith("Préface", "read");
});

it("confirme la remise à zéro d’une branche et compte ses descendants même repliés", () => {
  const view = outline();
  const confirm = vi
    .spyOn(window, "confirm")
    .mockReturnValueOnce(false)
    .mockReturnValueOnce(true);
  try {
    view.show([
      section("Chapitre"),
      section("Sous-section", "Chapitre"),
      section("Détail", "Sous-section"),
      section("Annexe"),
    ]);
    const check = view.nav.querySelector<HTMLButtonElement>(
      '[aria-label="Lecture de Chapitre"]',
    )!;
    const complete = {
      status: "complete",
      percent: 100,
      remainingWeight: 0,
    } as const;
    view.setProgress({
      Chapitre: { status: "partial", percent: 15, remainingWeight: 0 },
    });
    check.click();
    expect(view.markRead).toHaveBeenCalledExactlyOnceWith("Chapitre", "read");
    expect(confirm).not.toHaveBeenCalled();

    view.markRead.mockClear();
    view.setProgress({ Chapitre: complete, Annexe: complete });
    check.click();
    expect(view.markRead).not.toHaveBeenCalled();
    expect(check.getAttribute("aria-checked")).toBe("true");
    expect(confirm).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/« Chapitre » et de 2 sous-sections/u),
    );

    check.click();
    expect(view.markRead).toHaveBeenCalledExactlyOnceWith("Chapitre", "unread");
    expect(view.goTo).not.toHaveBeenCalled();

    view.markRead.mockClear();
    view.nav
      .querySelector<HTMLButtonElement>('[aria-label="Lecture de Annexe"]')!
      .click();
    expect(view.markRead).toHaveBeenCalledExactlyOnceWith("Annexe", "unread");
    expect(confirm).toHaveBeenCalledTimes(2);
  } finally {
    confirm.mockRestore();
  }
});

it("ouvre les sous-sections avec la première commande de la ligne sans agir sur la lecture", () => {
  const view = outline();
  view.show([
    section("Parent"),
    section("Feuille"),
    section("Enfant", "Parent"),
  ]);
  view.setProgress({
    Parent: { status: "unstarted", percent: 0, remainingWeight: 0 },
  });
  const [parent, leaf] = view.nav.querySelectorAll(".outline-entry");
  const toggle = parent?.firstElementChild as HTMLButtonElement;
  expect(toggle.getAttribute("aria-label")).toBe("Sous-sections de Parent");
  expect(toggle.nextElementSibling?.getAttribute("role")).toBe("checkbox");
  expect(leaf?.querySelector(".outline-disclosure")).toBeNull();
  const controlled = view.nav.querySelector<HTMLElement>(
    `#${toggle.getAttribute("aria-controls")}`,
  )!;
  expect(controlled.hidden).toBe(true);
  expect(controlled.children).toHaveLength(0);

  toggle.click();
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  expect(controlled.hidden).toBe(false);
  expect(controlled.textContent).toContain("Enfant");
  expect(view.markRead).not.toHaveBeenCalled();
  expect(view.goTo).not.toHaveBeenCalled();

  toggle.click();
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(controlled.hidden).toBe(true);
});

it("déplie les ancêtres et défile uniquement dans le sommaire à l’ouverture", () => {
  const view = outline(false);
  view.show([
    section("Parent"),
    section("Niveau 1", "Parent"),
    section("Niveau 2", "Niveau 1"),
  ]);
  view.select("Niveau 2");
  expect(view.nav.querySelectorAll('[aria-expanded="true"]')).toHaveLength(0);
  document.body.append(view.panel);
  const summary = document.createElement("summary");
  view.panel.prepend(summary);
  summary.focus();
  const buttonRect = vi
    .spyOn(HTMLButtonElement.prototype, "getBoundingClientRect")
    .mockReturnValue(new DOMRect(0, 240, 180, 24));
  vi.spyOn(view.nav, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 100, 200, 80),
  );
  Object.defineProperty(view.nav, "clientHeight", { value: 80 });

  try {
    view.panel.open = true;
    view.panel.dispatchEvent(new Event("toggle"));
    expect(view.nav.querySelectorAll('[aria-expanded="true"]')).toHaveLength(2);
    expect(
      view.nav.querySelector('[aria-current="location"]')?.textContent,
    ).toBe("Niveau 2");
    expect(view.nav.scrollTop).toBe(84);
    expect(document.activeElement).toBe(summary);

    buttonRect.mockReturnValue(new DOMRect(0, 80, 180, 24));
    view.panel.dispatchEvent(new Event("toggle"));
    expect(view.nav.scrollTop).toBe(64);

    buttonRect.mockReturnValue(new DOMRect(0, 120, 180, 24));
    view.panel.dispatchEvent(new Event("toggle"));
    expect(view.nav.scrollTop).toBe(64);
  } finally {
    buttonRect.mockRestore();
    view.panel.remove();
  }
});
