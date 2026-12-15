import { expect, it } from "vitest";
import { mountReaderChrome } from "../src/reader/chrome";

class Viewport extends EventTarget {
  constructor(public matches: boolean) {
    super();
  }

  resize(wide: boolean) {
    this.matches = wide;
    this.dispatchEvent(new Event("change"));
  }
}

function controls() {
  document.body.innerHTML = `
    <header>
      <nav id="tabs"><button class="reading-tab-select" type="button">Bibliothèque</button></nav>
      <div id="toolbar">
        <details id="settings"><summary>Réglages</summary><div id="options"><p>Taille du texte</p></div></details>
      </div>
    </header>
    <main id="layout">
      <details id="outline" open>
        <summary>Sommaire</summary>
        <nav><div class="outline-entry"><button class="outline-navigation" type="button">Chapitre</button></div></nav>
      </details>
      <div id="splitter" role="separator" tabindex="0"></div>
      <article id="contents">Passage <a href="#note">Voir la note</a></article>
    </main>`;
  return {
    toolbar: document.querySelector<HTMLElement>("#toolbar")!,
    tabs: document.querySelector<HTMLElement>("#tabs")!,
    layout: document.querySelector<HTMLElement>("#layout")!,
    outline: document.querySelector<HTMLDetailsElement>("#outline")!,
    splitter: document.querySelector<HTMLElement>("#splitter")!,
    settings: document.querySelector<HTMLDetailsElement>("#settings")!,
    settingsPanel: document.querySelector<HTMLElement>("#options")!,
  };
}

it("place le sommaire replié dans la barre en largeur étroite", () => {
  const ui = controls();
  mountReaderChrome(ui, new Viewport(false));
  expect(ui.outline.parentElement).toBe(ui.toolbar);
  expect(ui.outline.open).toBe(false);
  ui.outline.open = true;
  ui.outline.querySelector("button")!.click();
  expect(ui.outline.open).toBe(false);
  expect(document.activeElement).toBe(ui.outline.querySelector("summary"));
});

it("garde une commande de sommaire dans le bandeau en largeur large", () => {
  const ui = controls();
  const toggle = document.createElement("button");
  ui.toolbar.prepend(toggle);
  const viewport = new Viewport(true);
  mountReaderChrome({ ...ui, outlineToggle: toggle }, viewport);
  expect(toggle.hidden).toBe(false);
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  toggle.click();
  expect(ui.outline.open).toBe(false);
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  toggle.click();
  toggle.focus();
  viewport.resize(false);
  expect(toggle.hidden).toBe(true);
  expect(ui.toolbar.contains(ui.outline)).toBe(true);
  expect(document.activeElement).toBe(ui.outline.querySelector("summary"));
  viewport.resize(true);
  expect(document.activeElement).toBe(toggle);
});

it("rend le focus au sommaire quand le séparateur disparaît en vue étroite", () => {
  const ui = controls();
  const viewport = new Viewport(true);
  mountReaderChrome(ui, viewport);
  ui.splitter.focus();
  viewport.resize(false);
  expect(document.activeElement).toBe(ui.outline.querySelector("summary"));
});

it("replie le sommaire compact lorsque le focus entre dans le texte", () => {
  const ui = controls();
  mountReaderChrome(ui, new Viewport(false));
  ui.outline.open = true;
  const reference = ui.layout.querySelector<HTMLAnchorElement>("a")!;
  reference.focus();
  expect(ui.outline.open).toBe(false);
  expect(document.activeElement).toBe(reference);
});

it("garde le sommaire en place pendant la saisie dans le lecteur", () => {
  const ui = controls();
  mountReaderChrome(ui, new Viewport(false));
  ui.outline.open = true;
  ui.toolbar.inert = true;
  const note = document.createElement("textarea");
  ui.layout.append(note);
  note.focus();
  note.click();
  expect(ui.outline.open).toBe(true);
});

it("garde le sommaire compact ouvert après une correction de progression", () => {
  const ui = controls();
  mountReaderChrome(ui, new Viewport(false));
  ui.outline.open = true;
  const check = document.createElement("button");
  check.className = "outline-progress-toggle";
  check.setAttribute("role", "checkbox");
  ui.outline.querySelector(".outline-entry")!.prepend(check);
  check.focus();
  check.click();
  expect(ui.outline.open).toBe(true);
  expect(document.activeElement).toBe(check);
});

it("garde les réglages du texte accessibles quand la largeur change", () => {
  const ui = controls();
  const viewport = new Viewport(true);
  mountReaderChrome(ui, viewport);
  const summary = ui.settings.querySelector("summary")!;
  summary.focus();
  ui.settings.open = true;
  viewport.resize(false);
  expect(ui.settings.parentElement).toBe(ui.toolbar);
  expect(document.activeElement).toBe(summary);
  viewport.resize(true);
  expect(ui.settings.parentElement).toBe(ui.toolbar);
  expect(ui.settings.open).toBe(true);
  expect(document.activeElement).toBe(summary);
});

it("ouvre le sommaire dans la colonne en largeur large et suit le redimensionnement", () => {
  const ui = controls();
  const viewport = new Viewport(true);
  ui.outline.open = false;
  mountReaderChrome(ui, viewport);
  expect(ui.outline.parentElement).toBe(ui.layout);
  expect(ui.outline.open).toBe(true);
  ui.outline.querySelector("button")!.click();
  expect(ui.outline.open).toBe(true);
  ui.outline.querySelector("button")!.focus();
  viewport.resize(false);
  expect(ui.outline.parentElement).toBe(ui.toolbar);
  expect(ui.outline.open).toBe(false);
  expect(document.activeElement).toBe(ui.outline.querySelector("summary"));
  viewport.resize(true);
  expect(ui.layout.firstElementChild).toBe(ui.outline);
  expect(ui.outline.open).toBe(true);
});

it("n’ouvre qu’un panneau à la fois en vue étroite et rend le focus après Échap", () => {
  const ui = controls();
  mountReaderChrome(ui, new Viewport(false));
  ui.settings.open = true;
  ui.outline.open = true;
  ui.outline.dispatchEvent(new Event("toggle"));
  expect(ui.settings.open).toBe(false);
  ui.settings.open = true;
  ui.settings.dispatchEvent(new Event("toggle"));
  expect(ui.outline.open).toBe(false);
  const escape = new KeyboardEvent("keydown", {
    key: "Escape",
    bubbles: true,
    cancelable: true,
  });
  ui.settings.dispatchEvent(escape);
  expect(ui.settings.open).toBe(false);
  expect(escape.defaultPrevented).toBe(true);
  expect(document.activeElement).toBe(ui.settings.querySelector("summary"));
});

it("ferme les commandes étroites au retour en bibliothèque", () => {
  const ui = controls();
  mountReaderChrome(ui, new Viewport(false));
  ui.settings.open = true;
  ui.tabs.querySelector("button")!.click();
  expect(ui.settings.open).toBe(false);
});

it("replie le sommaire au contact du texte et garde le clavier utilisable", () => {
  const ui = controls();
  mountReaderChrome(ui, new Viewport(false));
  ui.outline.open = true;
  ui.outline.querySelector("button")!.focus();
  ui.layout.querySelector("article")!.click();
  expect(ui.outline.open).toBe(false);
  expect(document.activeElement).toBe(ui.outline.querySelector("summary"));
});

it("referme les réglages en laissant un renvoi actif et le sommaire large ouvert", () => {
  const ui = controls();
  mountReaderChrome(ui, new Viewport(true));
  ui.settings.open = true;
  ui.settingsPanel.click();
  expect(ui.settings.open).toBe(true);

  const link = ui.layout.querySelector("a")!;
  link.focus();
  const click = new MouseEvent("click", { bubbles: true, cancelable: true });
  expect(link.dispatchEvent(click)).toBe(true);
  expect(ui.settings.open).toBe(false);
  expect(ui.outline.open).toBe(true);
  expect(document.activeElement).toBe(link);
});

it("rend le focus aux réglages quand un clic sur le texte les referme", () => {
  const ui = controls();
  mountReaderChrome(ui, new Viewport(true));
  ui.settings.open = true;
  expect(ui.outline.open).toBe(true);
  const summary = ui.settings.querySelector("summary")!;
  summary.focus();
  ui.layout.querySelector("article")!.click();
  expect(ui.settings.open).toBe(false);
  expect(ui.outline.open).toBe(true);
  expect(document.activeElement).toBe(summary);
});
