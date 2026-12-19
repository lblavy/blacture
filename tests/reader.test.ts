import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FULL_COVERAGE, READING_TIME_MS } from "../src/domain/progress";
import type { ImportedBook } from "../src/import";
import { startReader } from "../src/reader";
import * as readingObserver from "../src/reader/reading-observer";
import { readerHash } from "../src/reader/route";
import * as storage from "../src/storage";
import { readFontSize, saveEdition, saveFontSize } from "../src/storage";

function makeControls() {
  const library = document.createElement("main");
  const panel = document.createElement("section");
  const heading = document.createElement("h1");
  const contents = document.createElement("article");
  const outline = document.createElement("nav");
  const outlinePanel = document.createElement("details");
  const fontSize = document.createElement("input");
  fontSize.type = "range";
  fontSize.min = "14";
  fontSize.max = "30";
  fontSize.step = "2";
  const preferences = {
    fontSize,
    fontFamily: document.createElement("select"),
    textWidth: document.createElement("select"),
    lineSpacing: document.createElement("select"),
    widthSetting: document.createElement("div"),
    column: document.createElement("div"),
    sheet: document.createElement("div"),
  };
  const previous = document.createElement("button");
  const next = document.createElement("button");
  const returnToLibrary = document.createElement("button");
  const returnToReference = document.createElement("button");
  const status = document.createElement("output");
  const progress = {
    contents,
    toolbar: document.createElement("header"),
    error: document.createElement("output"),
  };
  const bookmarks = {
    panel: document.createElement("details"),
    resume: document.createElement("button"),
    here: document.createElement("button"),
    hereLabel: document.createElement("span"),
    target: document.createElement("p"),
    status: document.createElement("p"),
    list: document.createElement("ul"),
  };
  bookmarks.panel.append(
    document.createElement("summary"),
    bookmarks.resume,
    bookmarks.here,
    bookmarks.target,
    bookmarks.status,
    bookmarks.list,
  );
  const search = {
    panel: document.createElement("details"),
    field: document.createElement("input"),
    count: document.createElement("span"),
    status: document.createElement("p"),
    previous: document.createElement("button"),
    next: document.createElement("button"),
    close: document.createElement("button"),
  };
  const skim = document.createElement("button");
  skim.setAttribute("aria-pressed", "false");
  const passageHistory = {
    back: document.createElement("button"),
    forward: document.createElement("button"),
  };
  search.panel.append(
    document.createElement("summary"),
    search.field,
    search.count,
    search.status,
    search.previous,
    search.next,
    search.close,
  );
  progress.toolbar.append(
    bookmarks.panel,
    search.panel,
    skim,
    passageHistory.back,
    passageHistory.forward,
  );
  outlinePanel.append(outline);
  panel.append(
    heading,
    contents,
    outlinePanel,
    fontSize,
    previous,
    next,
    returnToLibrary,
    returnToReference,
    status,
    ...Object.values(progress).filter((element) => element !== contents),
  );
  document.body.append(library, panel);
  return {
    library,
    panel,
    heading,
    contents,
    outline,
    outlinePanel,
    fontSize,
    preferences,
    previous,
    next,
    returnToLibrary,
    returnToReference,
    status,
    progress,
    bookmarks,
    search,
    skim,
    history: passageHistory,
  };
}

function sample(title = "Livre témoin"): ImportedBook {
  return {
    schemaVersion: 1,
    workId: title,
    editionId: "edition-local",
    title,
    sections: [
      {
        id: "parent",
        parentId: null,
        title: "Parent",
        level: 1,
        fragmentIds: ["parent-a", "parent-b"],
      },
      {
        id: "child",
        parentId: "parent",
        title: "Même titre",
        level: 3,
        fragmentIds: ["child-a"],
      },
      {
        id: "sibling",
        parentId: null,
        title: "Même titre",
        level: 1,
        fragmentIds: ["sibling-a"],
      },
    ],
    fragments: [
      {
        id: "parent-a",
        sectionId: "parent",
        html: '<p>Contenu propre. 中文 <a data-target-anchor="note">Note</a><a data-target-anchor="local">Dans le fragment</a></p><details><summary>Détail</summary><p id="blacture-anchor-local">Cible locale.</p></details><img data-resource-id="present" alt="Oiseau">',
        blockIds: [],
        resourceIds: ["present"],
      },
      {
        id: "parent-b",
        sectionId: "parent",
        html: "<p>Suite du parent.</p>",
        blockIds: [],
        resourceIds: [],
      },
      {
        id: "child-a",
        sectionId: "child",
        html: '<p><a id="blacture-anchor-note"></a>Texte de la note.</p>',
        blockIds: [],
        resourceIds: [],
      },
      {
        id: "sibling-a",
        sectionId: "sibling",
        html: '<p>Autre section.</p><img data-resource-id="elsewhere" alt="Pierre">',
        blockIds: [],
        resourceIds: ["elsewhere"],
      },
    ],
    destinations: {
      note: { elementId: "blacture-anchor-note", fragmentId: "child-a" },
      local: { elementId: "blacture-anchor-local", fragmentId: "parent-a" },
    },
    resources: [
      { id: "present", mimeType: "image/png", bytes: new Uint8Array([1, 2]) },
      {
        id: "elsewhere",
        mimeType: "image/webp",
        bytes: new Uint8Array([3, 4]),
      },
    ],
    diagnostics: [],
  };
}

async function reset() {
  history.replaceState(null, "", location.pathname + location.search);
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase("blacture-library");
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

function stubBlobUrls() {
  const create = vi.fn().mockReturnValue("blob:local-image");
  const revoke = vi.fn();
  class ReaderUrl extends URL {
    static createObjectURL = create;
    static revokeObjectURL = revoke;
  }
  vi.stubGlobal("URL", ReaderUrl);
  return { create, revoke };
}

async function skimFixture() {
  const { importMarkdown } = await import("../src/import");
  const book = await importMarkdown(
    "# Chapitre initial\n\nPremier texte.\n\n# Chapitre feuilleté\n\nAutre texte.",
  );
  return { book, entry: await saveEdition(book) };
}

describe("lecteur local", () => {
  let reader: ReturnType<typeof startReader> | undefined;
  beforeEach(reset);
  afterEach(() => {
    reader?.dispose();
    document.body.replaceChildren();
    vi.unstubAllGlobals();
  });

  it("reveals the exact library occurrence with reading progress paused", async () => {
    const { importMarkdown } = await import("../src/import");
    const book = await importMarkdown(
      "# Départ\n\nPremier texte.\n\n# Rivière\n\nUne rive et UNE *RIVE*.",
    );
    const entry = await saveEdition(book);
    const controls = makeControls();
    reader = startReader(controls);
    await reader.open(entry);
    await reader.settleReading();
    const original = await storage.readProgress(entry.key);
    const fragmentId = book.sections[1]!.fragmentIds[0]!;
    const getRects = vi.fn().mockReturnValue([]);
    const rectangles = Object.getOwnPropertyDescriptor(
      Range.prototype,
      "getClientRects",
    );
    Object.defineProperty(Range.prototype, "getClientRects", {
      configurable: true,
      value: getRects,
    });
    try {
      await reader.showTab(entry, {
        position: {
          editionKey: entry.key,
          fragmentId,
          blockHeight: 0,
          offsetPx: 0,
          offsetRatio: 0,
        },
        skimming: true,
        librarySearch: { query: "rive", occurrence: 1 },
      });
      expect(reader.captureTab()?.position.fragmentId).toBe(fragmentId);
      expect(reader.captureTab()?.skimming).toBe(true);
      expect(getRects).toHaveBeenCalled();
      await reader.settleReading();
      expect(await storage.readProgress(entry.key)).toEqual(original);
    } finally {
      if (rectangles)
        Object.defineProperty(Range.prototype, "getClientRects", rectangles);
      else Reflect.deleteProperty(Range.prototype, "getClientRects");
    }
  });

  it.each([false, true])(
    "restores the original tab and its reading mode after comparing two books (skimming: %s)",
    async (skimming) => {
      const { book, entry } = await skimFixture();
      const controls = makeControls();
      const onTabSkimming = vi.fn();
      reader = startReader({ ...controls, onTabSkimming });
      expect(reader.startCrossBookComparison()).toBe(false);
      await reader.open(entry);
      await reader.settleReading();
      const initial = reader.captureTab();
      const originalProgress = await storage.readProgress(entry.key);
      if (skimming) controls.skim.click();
      const previewOrigin = reader.captureTab();
      expect(reader.startCrossBookComparison()).toBe(true);
      expect(reader.startCrossBookComparison()).toBe(false);
      expect(onTabSkimming).toHaveBeenLastCalledWith();
      expect(history.state.blactureCompare).toBe(entry.key);
      controls.skim.click();
      expect(controls.skim.getAttribute("aria-pressed")).toBe("true");

      controls.next.click();
      await reader.settleReading();
      expect(reader.comparisonSnapshot()?.position.fragmentId).toBe(
        book.fragments[1]?.id,
      );
      expect(reader.captureTab()).toEqual(previewOrigin);
      expect(await storage.readProgress(entry.key)).toEqual(originalProgress);

      await reader.finishCrossBookComparison();
      await reader.settleReading();
      expect(reader.isComparingBooks()).toBe(false);
      expect(reader.captureTab()?.position.fragmentId).toBe(
        initial?.position.fragmentId,
      );
      expect(reader.captureTab()?.skimming).toBe(skimming);
      expect(history.state.blactureCompare).toBeUndefined();
      expect((await storage.readProgress(entry.key)).last).toEqual(
        originalProgress.last,
      );
    },
  );

  it("routes the comparison outline to the other edition without changing the open book", async () => {
    const { entry } = await skimFixture();
    const controls = makeControls();
    controls.outlinePanel.open = true;
    reader = startReader(controls);
    await reader.open(entry);
    const initialHash = location.hash;
    const jump = vi.fn();
    const foreign = sample("Livre comparé");
    reader.setComparisonOutline({
      editionKey: "other-book",
      manifest: foreign,
      fragmentId: "child-a",
      jump,
    });
    expect(controls.outline.hasAttribute("data-consultation-outline")).toBe(
      true,
    );
    const current = controls.outline.querySelector<HTMLButtonElement>(
      '[aria-current="location"]',
    )!;
    expect(current.textContent).toBe("Même titre");
    current.click();
    expect(jump).toHaveBeenCalledExactlyOnceWith("child-a");
    expect(location.hash).toBe(initialHash);

    reader.setComparisonOutline();
    expect(controls.outline.hasAttribute("data-consultation-outline")).toBe(
      false,
    );
    expect(controls.outline.textContent).toContain("Chapitre initial");
  });

  it("routes the search and bookmark commands to the active comparison edition", async () => {
    const { entry } = await skimFixture();
    const foreign = sample("Livre consulté");
    for (const fragment of foreign.fragments) {
      fragment.blockIds = [fragment.id];
      fragment.html = fragment.html.replace(
        "<p>",
        `<p data-block-id="${fragment.id}">`,
      );
    }
    const second = await saveEdition(foreign);
    await storage.addBookmark(foreign.workId, {
      editionId: foreign.editionId,
      sectionId: "sibling",
      title: "Rubrique du signet",
      excerpt: "Repère du second livre",
      position: { fragmentId: "sibling-a" },
    });
    const controls = makeControls();
    const contents = document.createElement("article");
    contents.innerHTML = "<p>Texte de la note.</p>";
    const pane = {
      key: second.key,
      manifest: foreign,
      contents,
      column: document.createElement("div"),
      sheet: document.createElement("div"),
      show: vi.fn().mockResolvedValue(contents),
      current: () => "child-a",
      preferCurrent: () => false,
      includeFollowing: vi.fn().mockResolvedValue(undefined),
      positionChanged: vi.fn(),
      searchResult: vi.fn(),
      commitSearch: vi.fn(),
      typographyChanged: vi.fn(),
    };
    reader = startReader(controls);
    await reader.open(entry);
    expect(reader.startCrossBookComparison()).toBe(true);
    const primaryHash = location.hash;
    reader.setCrossBookTools(pane, true);
    const rectangles = Object.getOwnPropertyDescriptor(
      Range.prototype,
      "getClientRects",
    );
    Object.defineProperty(Range.prototype, "getClientRects", {
      configurable: true,
      value: () => [],
    });
    try {
      const { panel, field, count, close } = controls.search;
      panel.open = true;
      panel.dispatchEvent(new Event("toggle"));
      field.value = "Texte de la note";
      field.dispatchEvent(new Event("input"));
      await vi.waitFor(() =>
        expect(pane.searchResult).toHaveBeenCalledWith("child-a"),
      );
      expect(count.textContent).toBe("1/1");
      expect(pane.show).toHaveBeenCalledWith({ fragmentId: "child-a" }, true);
      close.click();

      controls.bookmarks.panel.open = true;
      await vi.waitFor(() =>
        expect(controls.bookmarks.list.textContent).toContain(
          "Repère du second livre",
        ),
      );
      controls.bookmarks.list
        .querySelector<HTMLButtonElement>(".bookmark-open")!
        .click();
      await vi.waitFor(() =>
        expect(pane.show).toHaveBeenCalledWith(
          { fragmentId: "sibling-a" },
          false,
        ),
      );
      expect(location.hash).toBe(primaryHash);

      reader.setCrossBookTools(pane, false);
      expect(controls.search.field.value).toBe("");
      expect(controls.bookmarks.list.textContent).toBe("");
      reader.setCrossBookTools(pane, true);
      expect(controls.search.field.value).toBe("Texte de la note");
    } finally {
      if (rectangles)
        Object.defineProperty(Range.prototype, "getClientRects", rectangles);
      else Reflect.deleteProperty(Range.prototype, "getClientRects");
    }
  });

  it("retrouve le passage et le feuilletage en revenant dans un onglet", async () => {
    const { entry } = await skimFixture();
    const controls = makeControls();
    const onTabLibrary = vi.fn();
    const onTabRoute = vi.fn();
    reader = startReader({ ...controls, onTabLibrary, onTabRoute });
    await reader.showTab(entry);
    controls.skim.click();
    controls.next.click();
    await vi.waitFor(() =>
      expect(
        controls.outline.querySelector("[aria-current]")?.textContent,
      ).toContain("Chapitre feuilleté"),
    );
    const saved = reader.captureTab();
    expect(saved).toMatchObject({
      skimming: true,
      position: { editionKey: entry.key },
    });
    controls.returnToLibrary.click();
    expect(onTabLibrary).toHaveBeenCalledOnce();
    await reader.showTabLibrary();
    expect(reader.captureTab()).toBeUndefined();
    await reader.showTab(entry, saved);
    expect(controls.skim.getAttribute("aria-pressed")).toBe("true");
    expect(reader.captureTab()).toEqual(saved);
    expect(onTabRoute.mock.calls).toEqual([
      [entry.key],
      [undefined],
      [entry.key],
    ]);
  });

  it("retrouve la position exacte dans le bloc ou la proportion sur un onglet redimensionné", async () => {
    const { entry } = await skimFixture();
    const controls = makeControls();
    reader = startReader(controls);
    await reader.showTab(entry);
    let blockTop = -52;
    let blockHeight = 400;
    const toolbar = controls.progress.toolbar;
    const bounds = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: HTMLElement) {
        if (this === toolbar) return new DOMRect(0, 0, 800, 48);
        if (
          this.hasAttribute("data-block-id") ||
          this.hasAttribute("data-reader-fragment")
        )
          return new DOMRect(0, blockTop, 400, blockHeight);
        return new DOMRect();
      });
    const scroll = vi.spyOn(window, "scrollBy").mockImplementation(() => {});
    try {
      const saved = reader.captureTab();
      expect(saved?.position).toMatchObject({
        offsetPx: 100,
        offsetRatio: 0.25,
        blockHeight: 400,
      });
      expect(saved?.position.blockId).toBeTruthy();
      await reader.showTabLibrary();
      blockTop = 200;
      await reader.showTab(entry, saved);
      expect(scroll).toHaveBeenLastCalledWith({
        top: 252,
        behavior: "instant",
      });
      blockHeight = 800;
      await reader.showTab(entry, saved);
      expect(scroll).toHaveBeenLastCalledWith({
        top: 352,
        behavior: "instant",
      });
    } finally {
      bounds.mockRestore();
      scroll.mockRestore();
    }
  });

  it("retrouve le retour depuis un renvoi en basculant entre deux onglets", async () => {
    stubBlobUrls();
    const first = await saveEdition(sample());
    const { entry: second } = await skimFixture();
    const controls = makeControls();
    reader = startReader(controls);
    await reader.showTab(first);
    controls.contents
      .querySelector<HTMLAnchorElement>("a[data-target-anchor=note]")!
      .click();
    await vi.waitFor(() =>
      expect(document.activeElement?.id).toBe("blacture-anchor-note"),
    );
    const saved = reader.captureTab();
    expect(saved?.trail).toHaveLength(1);
    await reader.showTab(second);
    expect(controls.returnToReference.hidden).toBe(true);
    await reader.showTab(first, saved);
    expect(controls.returnToReference.hidden).toBe(false);
    controls.returnToReference.click();
    await vi.waitFor(() =>
      expect(document.activeElement?.textContent).toBe("Note"),
    );
  });

  it("retrouve les deux directions de navigation dans l’onglet du livre", async () => {
    stubBlobUrls();
    const first = await saveEdition(sample());
    const { entry: second } = await skimFixture();
    const controls = makeControls();
    reader = startReader(controls);
    await reader.showTab(first);
    expect(controls.history.back.disabled).toBe(true);

    controls.contents
      .querySelector<HTMLAnchorElement>("[data-target-anchor=note]")!
      .click();
    await vi.waitFor(() => expect(controls.history.back.disabled).toBe(false));
    const saved = reader.captureTab();
    await reader.showTab(second);
    expect(controls.history.back.disabled).toBe(true);
    await reader.showTab(first, saved);

    controls.history.back.click();
    await vi.waitFor(() =>
      expect(reader?.captureTab()?.position.fragmentId).toBe("parent-a"),
    );
    expect(controls.returnToReference.hidden).toBe(true);
    controls.history.forward.click();
    await vi.waitFor(() =>
      expect(reader?.captureTab()?.position.fragmentId).toBe("child-a"),
    );
    expect(controls.returnToReference.hidden).toBe(false);
    expect(document.activeElement?.id).toBe("blacture-anchor-note");
  });

  it("cible le sommaire de comparaison et conserve la reprise principale", async () => {
    const { book, entry } = await skimFixture();
    const controls = makeControls();
    const changed = vi.fn();
    const primaryPosition = vi.fn();
    reader = startReader({
      ...controls,
      onComparisonReaderChanged: changed,
      onComparisonPrimaryPosition: primaryPosition,
    });
    await reader.open(entry);
    const first = book.sections[0]!.fragmentIds[0]!;
    const second = book.sections[1]!.fragmentIds[0]!;
    const jump = vi.fn();
    reader.setComparisonOutline({ fragmentId: second, jump });
    expect(
      controls.outline.querySelector("[aria-current]")?.textContent,
    ).toContain("Chapitre feuilleté");
    controls.outline
      .querySelector<HTMLButtonElement>("[aria-current]")!
      .click();
    expect(jump).toHaveBeenCalledWith(second);
    expect(reader.comparisonSnapshot()?.position.fragmentId).toBe(first);
    reader.setComparisonOutline();
    expect(
      controls.outline.querySelector("[aria-current]")?.textContent,
    ).toContain("Chapitre initial");

    const back = vi.fn();
    reader.setComparisonHistory({
      canBack: true,
      canForward: false,
      back,
      forward: vi.fn(),
    });
    expect(controls.history.forward.disabled).toBe(true);
    controls.history.back.click();
    expect(back).toHaveBeenCalledOnce();
    reader.setComparisonHistory();
    const source = reader.comparisonSnapshot()!.position;
    await reader.restoreComparisonPrimary(source);
    controls.skim.click();
    expect(controls.skim.getAttribute("aria-pressed")).toBe("true");
    await reader.adoptComparisonPosition({
      editionKey: entry.key,
      fragmentId: second,
      blockHeight: 0,
      offsetPx: 0,
      offsetRatio: 0,
    });
    expect(reader.comparisonSnapshot()?.position.fragmentId).toBe(second);
    expect(controls.skim.getAttribute("aria-pressed")).toBe("false");
    await vi.waitFor(async () =>
      expect((await storage.readProgress(entry.key)).last?.fragmentId).toBe(
        second,
      ),
    );
    expect(primaryPosition).toHaveBeenCalledTimes(2);
    await reader.showTabLibrary();
    expect(changed.mock.calls).toEqual([[entry.key], [undefined]]);
  });

  it("enregistre une seule arrivée quand la recherche est refermée", async () => {
    const { importMarkdown } = await import("../src/import");
    const book = await importMarkdown(
      "# Départ\n\nSans correspondance.\n\n# Intermédiaire\n\nRepère commun.\n\n# Arrivée\n\nRepère commun.",
    );
    const entry = await saveEdition(book);
    const controls = makeControls();
    const { panel, field, count, next, close } = controls.search;
    const rectangles = Object.getOwnPropertyDescriptor(
      Range.prototype,
      "getClientRects",
    );
    Object.defineProperty(Range.prototype, "getClientRects", {
      configurable: true,
      value: () => [],
    });
    try {
      reader = startReader(controls);
      await reader.open(entry);
      panel.open = true;
      field.value = "Repère commun";
      field.dispatchEvent(new Event("input"));
      await vi.waitFor(() =>
        expect(reader?.captureTab()?.position.fragmentId).toBe(
          book.sections[1]!.fragmentIds[0],
        ),
      );
      expect(count.textContent).toBe("1/2");
      next.click();
      await vi.waitFor(() =>
        expect(reader?.captureTab()?.position.fragmentId).toBe(
          book.sections[2]!.fragmentIds[0],
        ),
      );
      expect(controls.history.back.disabled).toBe(true);
      close.click();
      await vi.waitFor(() =>
        expect(controls.history.back.disabled).toBe(false),
      );
      controls.history.back.click();
      await vi.waitFor(() =>
        expect(reader?.captureTab()?.position.fragmentId).toBe(
          book.sections[0]!.fragmentIds[0],
        ),
      );
      expect(controls.history.back.disabled).toBe(true);
    } finally {
      if (rectangles)
        Object.defineProperty(Range.prototype, "getClientRects", rectangles);
      else Reflect.deleteProperty(Range.prototype, "getClientRects");
    }
  });

  it("conserve la position d’onglet principale lorsque seule la consultation est visible", async () => {
    const { entry } = await skimFixture();
    const controls = makeControls();
    reader = startReader(controls);
    await reader.open(entry);
    let hidden = false;
    const bounds = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: HTMLElement) {
        if (this === controls.progress.toolbar)
          return new DOMRect(0, 0, 800, 48);
        if (!hidden && this.matches("[data-reader-fragment], [data-block-id]"))
          return new DOMRect(0, -52, 400, 400);
        return new DOMRect();
      });
    try {
      const position = reader.comparisonSnapshot()!.position;
      expect(position.offsetPx).toBe(100);
      controls.contents.dataset.readerScrollPane = "";
      controls.contents.dataset.readerScrollInactive = "";
      hidden = true;
      expect(reader.captureTab()?.position).toEqual(position);
    } finally {
      bounds.mockRestore();
    }
  });

  it("charge le passage voisin si le retour dans un onglet atteint la fin du contenu monté", async () => {
    const { entry, book } = await skimFixture();
    const controls = makeControls();
    reader = startReader(controls);
    await reader.showTab(entry);
    const saved = reader.captureTab()!;
    let fragmentTop = 100;
    const bounds = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: HTMLElement) {
        if (this.hasAttribute("data-reader-fragment"))
          return new DOMRect(0, fragmentTop, 400, window.innerHeight * 2);
        return new DOMRect();
      });
    const scroll = vi.spyOn(window, "scrollBy").mockImplementation(() => {
      fragmentTop = -window.innerHeight - 100;
    });
    try {
      saved.position.blockHeight = window.innerHeight * 2;
      saved.position.offsetPx = window.innerHeight * 2 - 20;
      saved.position.offsetRatio =
        saved.position.offsetPx / saved.position.blockHeight;
      await reader.showTabLibrary();
      await reader.showTab(entry, saved);
      const neighbor = book.sections[1]!.fragmentIds[0]!;
      expect(
        controls.contents.querySelector(`[data-reader-fragment="${neighbor}"]`),
      ).not.toBeNull();
    } finally {
      bounds.mockRestore();
      scroll.mockRestore();
    }
  });

  it("utilise la reprise habituelle si la position d’onglet concerne un autre livre ou un passage absent", async () => {
    const { book, entry } = await skimFixture();
    const controls = makeControls();
    reader = startReader(controls);
    for (const editionKey of ["autre édition", entry.key]) {
      await reader.showTab(entry, {
        position: {
          editionKey,
          fragmentId: "absent",
          offsetPx: 0,
          offsetRatio: 0,
          blockHeight: 0,
        },
        skimming: true,
      });
      expect(reader.captureTab()).toMatchObject({
        position: {
          editionKey: entry.key,
          fragmentId: book.sections[0]!.fragmentIds[0],
        },
        skimming: false,
      });
    }
  });

  it.each(["bibliothèque", "rechargement"])(
    "rétablit la dernière consultation après feuilletage via %s",
    async (reopening) => {
      const { book, entry } = await skimFixture();
      const controls = makeControls();
      reader = startReader(controls);
      await reader.open(entry);
      const first = book.sections[0]!.fragmentIds[0]!;
      const second = book.sections[1]!.fragmentIds[0]!;
      await vi.waitFor(async () =>
        expect((await storage.readProgress(entry.key)).last?.fragmentId).toBe(
          first,
        ),
      );

      const workId = JSON.parse(entry.key)[0] as string;
      history.replaceState({ ...history.state, blactureTab: workId }, "");
      controls.skim.click();
      controls.next.click();
      await vi.waitFor(() =>
        expect(
          controls.outline.querySelector("[aria-current] .outline-title")
            ?.firstChild?.textContent,
        ).toBe("Chapitre feuilleté"),
      );
      expect(location.hash).toBe(
        readerHash({ book: entry.key, fragment: second }),
      );
      expect((await storage.readProgress(entry.key)).last?.fragmentId).toBe(
        first,
      );

      if (reopening === "bibliothèque") {
        controls.returnToLibrary.click();
        expect(controls.library.hidden).toBe(false);
        await reader.open(entry);
      } else {
        reader.dispose();
        reader = startReader(controls);
      }
      await vi.waitFor(() =>
        expect(
          controls.outline.querySelector("[aria-current] .outline-title")
            ?.firstChild?.textContent,
        ).toBe("Chapitre initial"),
      );
      expect(controls.skim.getAttribute("aria-pressed")).toBe("false");
      if (reopening === "rechargement") {
        expect(history.state?.blactureTab).toBe(workId);
      }
    },
  );

  it("reprend l’observation au passage affiché en quittant le feuilletage", async () => {
    const { book, entry } = await skimFixture();
    const controls = makeControls();
    const stopped = vi.fn();
    const observer = vi
      .spyOn(readingObserver, "watchReading")
      .mockReturnValue(stopped);
    try {
      reader = startReader(controls);
      await reader.open(entry);
      await vi.waitFor(() => expect(observer).toHaveBeenCalledOnce());
      controls.skim.click();
      expect(controls.skim.getAttribute("aria-pressed")).toBe("true");
      expect(stopped).toHaveBeenCalledOnce();
      controls.next.click();
      await vi.waitFor(() =>
        expect(
          controls.outline.querySelector("[aria-current] .outline-title")
            ?.firstChild?.textContent,
        ).toBe("Chapitre feuilleté"),
      );
      expect(observer).toHaveBeenCalledOnce();
      const route = location.hash;
      controls.skim.click();
      expect(location.hash).toBe(route);
      expect(controls.skim.getAttribute("aria-pressed")).toBe("false");
      expect(observer).toHaveBeenCalledTimes(2);
      await vi.waitFor(async () => {
        const progress = await storage.readProgress(entry.key);
        expect(progress.last?.fragmentId).toBe(
          book.sections[1]!.fragmentIds[0],
        );
        expect(progress.observations).toEqual({});
      });
    } finally {
      observer.mockRestore();
    }
  });

  it("conserve l’entrée d’origine de l’historique après le feuilletage", async () => {
    const { book, entry } = await skimFixture();
    const controls = makeControls();
    reader = startReader(controls);
    await reader.open(entry);
    const original = location.hash;
    controls.skim.click();
    controls.next.click();
    await vi.waitFor(() => expect(controls.skim.disabled).toBe(false));
    controls.skim.click();
    await vi.waitFor(async () =>
      expect((await storage.readProgress(entry.key)).last?.fragmentId).toBe(
        book.sections[1]!.fragmentIds[0],
      ),
    );
    history.back();
    await vi.waitFor(() => {
      expect(location.hash).toBe(original);
      expect(
        controls.outline.querySelector("[aria-current] .outline-title")
          ?.firstChild?.textContent,
      ).toBe("Chapitre initial");
    });
  });

  it("termine la récupération du feuilletage si la mise à jour est interrompue", async () => {
    const { entry } = await skimFixture();
    const controls = makeControls();
    reader = startReader(controls);
    await reader.open(entry);
    controls.skim.click();
    controls.next.click();
    await vi.waitFor(() =>
      expect(
        controls.outline.querySelector("[aria-current] .outline-title")
          ?.firstChild?.textContent,
      ).toBe("Chapitre feuilleté"),
    );
    reader.dispose();

    const original = storage.readProgress;
    let unblock = () => {};
    const waiting = new Promise<void>((resolve) => (unblock = resolve));
    const read = vi
      .spyOn(storage, "readProgress")
      .mockImplementationOnce(async (key, signal) => {
        await waiting;
        signal?.throwIfAborted();
        return original(key, signal);
      });
    try {
      reader = startReader(controls);
      await vi.waitFor(() => expect(read).toHaveBeenCalled());
      const updating = reader.prepareUpdate();
      unblock();
      const cancel = await updating;
      cancel();
      await vi.waitFor(() =>
        expect(
          controls.outline.querySelector("[aria-current] .outline-title")
            ?.firstChild?.textContent,
        ).toBe("Chapitre initial"),
      );
      expect(controls.skim.disabled).toBe(false);
    } finally {
      unblock();
      read.mockRestore();
    }
  });

  it.each(["une saisie", "un renvoi"])(
    "garde le bon focus après %s pendant un saut de recherche",
    async (interruption) => {
      stubBlobUrls();
      const book = sample();
      const fragment = book.fragments.find(({ id }) => id === "sibling-a")!;
      fragment.html = fragment.html.replace(
        "<p>",
        '<p id="destination" tabindex="-1">',
      );
      const entry = await saveEdition(book);
      const controls = makeControls();
      reader = startReader(controls);
      await reader.open(entry);
      const original = storage.readFragment;
      let release = () => {};
      let waiting = false;
      const loading = new Promise<void>((resolve) => (release = resolve));
      const delayed = vi
        .spyOn(storage, "readFragment")
        .mockImplementation(async (key, id, signal) => {
          if (id === "sibling-a" && !waiting) {
            waiting = true;
            await loading;
          }
          return original(key, id, signal);
        });
      try {
        const { panel, field, count } = controls.search;
        panel.open = true;
        panel.dispatchEvent(new Event("toggle"));
        field.value = "Autre section";
        field.dispatchEvent(new Event("input"));
        await vi.waitFor(() =>
          expect(delayed).toHaveBeenCalledWith(
            entry.key,
            "sibling-a",
            expect.any(AbortSignal),
          ),
        );
        if (interruption === "un renvoi") {
          history.pushState(
            null,
            "",
            readerHash({
              book: entry.key,
              fragment: "sibling-a",
              anchor: "destination",
            }),
          );
          window.dispatchEvent(new PopStateEvent("popstate"));
          await vi.waitFor(() =>
            expect(document.activeElement?.id).toBe("destination"),
          );
        } else {
          field.value = "";
          field.dispatchEvent(new Event("input"));
        }
        release();
        await vi.waitFor(() =>
          expect(controls.contents.textContent).toContain("Autre section."),
        );
        const focused =
          interruption === "un renvoi"
            ? controls.contents.querySelector("#destination")
            : field;
        expect(document.activeElement).toBe(focused);
        expect(count.textContent).toBe(
          interruption === "un renvoi" ? "1/1" : "",
        );
      } finally {
        release();
        delayed.mockRestore();
      }
    },
  );

  it("returns from an open book to the library when a sync removes its edition", async () => {
    stubBlobUrls();
    const entry = await saveEdition(sample());
    const controls = makeControls();
    reader = startReader(controls);
    await reader.open(entry);
    expect(controls.panel.hidden).toBe(false);
    expect(await reader.refreshAfterSync()).toBe(false);
    await storage.removeLocalEdition(entry.key);
    expect(await reader.refreshAfterSync()).toBe(true);
    expect(controls.panel.hidden).toBe(true);
    expect(controls.library.hidden).toBe(false);
    expect(location.hash).toBe("");
  });

  it("rend le focus au titre en tête après un rafraîchissement de la bibliothèque", async () => {
    stubBlobUrls();
    const entry = await saveEdition(sample());
    const controls = makeControls();
    const resume = document.createElement("button");
    resume.dataset.bookKey = entry.key;
    resume.dataset.bookAction = "open";
    controls.library.append(resume);
    reader = startReader(controls);
    resume.focus();
    await reader.open(entry);

    const updatedResume = resume.cloneNode() as HTMLButtonElement;
    resume.replaceWith(updatedResume);
    controls.returnToLibrary.focus();
    controls.returnToLibrary.click();
    expect(document.activeElement).toBe(updatedResume);
  });

  it("does not replace a newer reading choice when an earlier resume finishes late", async () => {
    stubBlobUrls();
    const older = await saveEdition(sample("Ancien ouvrage"));
    const newer = await saveEdition(sample("Nouvel ouvrage"));
    const controls = makeControls();
    reader = startReader(controls);
    type State = Awaited<ReturnType<typeof storage.readProgress>>;
    let finishReading!: (state: State) => void;
    const pending = new Promise<State>((resolve) => {
      finishReading = resolve;
    });
    const read = vi.spyOn(storage, "readProgress").mockReturnValueOnce(pending);
    try {
      const obsolete = reader.open(older);
      await vi.waitFor(() => expect(read.mock.calls[0]?.[0]).toBe(older.key));
      await reader.open(newer);
      finishReading({
        observations: {},
        modes: {},
        last: { fragmentId: "parent-a" },
      });
      await obsolete;
      expect(controls.heading.textContent).toBe(newer.title);
    } finally {
      read.mockRestore();
    }
  });

  it("opens a previously consulted book at the saved position when its title is clicked", async () => {
    stubBlobUrls();
    const entry = await saveEdition(sample());
    await storage.updateProgress(entry.key, (state) => ({
      state: { ...state, last: { fragmentId: "parent-b" } },
    }));
    const controls = makeControls();
    reader = startReader(controls);
    await reader.open(entry);

    expect(controls.contents.textContent).toContain("Suite du parent.");
    expect(controls.contents.textContent).not.toContain("Contenu propre.");
  });

  it("charge un fragment, affiche le sommaire paresseusement et suit l’ordre canonique", async () => {
    const urls = stubBlobUrls();
    const entry = await saveEdition(sample());
    const controls = makeControls();
    reader = startReader(controls);
    await reader.open(entry);
    expect(controls.panel.hidden).toBe(false);
    expect(controls.library.hidden).toBe(true);
    expect(controls.heading.textContent).toBe(entry.title);
    expect(controls.contents.textContent).toContain("Contenu propre. 中文");
    expect(urls.create).toHaveBeenCalledTimes(1);
    expect(controls.previous.disabled).toBe(true);
    expect(controls.next.disabled).toBe(false);
    const branch = controls.outline.querySelector(".outline-subsections")!;
    expect(branch.querySelectorAll("button")).toHaveLength(0);
    controls.outline
      .querySelector<HTMLButtonElement>(".outline-disclosure")!
      .click();
    expect(branch.querySelector(".outline-navigation")?.textContent).toBe(
      "Même titre",
    );

    controls.next.click();
    await vi.waitFor(() =>
      expect(controls.contents.textContent).toContain("Suite du parent."),
    );
    expect(urls.revoke).toHaveBeenCalledTimes(1);
    controls.next.click();
    await vi.waitFor(() =>
      expect(controls.contents.textContent).toContain("Texte de la note."),
    );
    controls.next.click();
    await vi.waitFor(() =>
      expect(controls.contents.textContent).toContain("Autre section."),
    );
    expect(controls.next.disabled).toBe(true);
    expect(urls.create).toHaveBeenCalledTimes(2);
  });

  it("donne la priorité à l’ouverture la plus récente", async () => {
    const urls = stubBlobUrls();
    const first = await saveEdition(sample("Premier ouvrage"));
    const second = await saveEdition(sample("Second ouvrage"));
    const controls = makeControls();
    reader = startReader(controls);
    await Promise.all([reader.open(first), reader.open(second)]);
    expect(controls.heading.textContent).toBe("Second ouvrage");
    expect(controls.contents.textContent).toContain("Contenu propre.");
    expect(urls.create).toHaveBeenCalledTimes(1);
  });

  it("passe aux entrées récentes et précédentes de l’historique sans perdre les fragments", async () => {
    stubBlobUrls();
    const entry = await saveEdition(sample());
    const controls = makeControls();
    reader = startReader(controls);
    await reader.open(entry);
    controls.next.click();
    await vi.waitFor(() =>
      expect(controls.contents.textContent).toContain("Suite du parent."),
    );
    history.back();
    await vi.waitFor(() =>
      expect(controls.contents.textContent).toContain("Contenu propre."),
    );
    history.forward();
    await vi.waitFor(() =>
      expect(controls.contents.textContent).toContain("Suite du parent."),
    );
  });

  it("rétablit le retour explicite après reconstruction du lecteur sur la même entrée", async () => {
    stubBlobUrls();
    const entry = await saveEdition(sample());
    const controls = makeControls();
    reader = startReader(controls);
    await reader.open(entry);
    controls.contents
      .querySelector<HTMLAnchorElement>("a[data-target-anchor=note]")!
      .click();
    await vi.waitFor(() =>
      expect(controls.contents.textContent).toContain("Texte de la note."),
    );
    reader.dispose();
    document.body.replaceChildren();
    const reloaded = makeControls();
    reader = startReader(reloaded);
    await vi.waitFor(() =>
      expect(reloaded.returnToReference.hidden).toBe(false),
    );
    reloaded.returnToReference.click();
    await vi.waitFor(() =>
      expect(document.activeElement?.textContent).toBe("Note"),
    );
  });

  it("signale un ouvrage ou un fragment manquant et permet de revenir à la bibliothèque", async () => {
    const entry = await saveEdition(sample());
    const controls = makeControls();
    reader = startReader(controls);
    await reader.open({ ...entry, key: "import-inexistant" });
    expect(controls.status.textContent).toContain("Ouvrage indisponible");
    await reader.open({ ...entry, firstFragmentId: "fragment-inexistant" });
    expect(controls.status.textContent).toContain("Passage indisponible");
    expect(controls.previous.disabled).toBe(true);
    expect(controls.next.disabled).toBe(true);
    controls.returnToLibrary.click();
    expect(controls.library.hidden).toBe(false);
  });

  it("révèle et marque la section courante lorsque le sommaire est ouvert", async () => {
    stubBlobUrls();
    const entry = await saveEdition(sample());
    const controls = makeControls();
    reader = startReader(controls);
    await reader.open({ ...entry, firstFragmentId: "child-a" });
    expect(controls.outline.querySelector("[aria-current]")).toBeNull();
    controls.outlinePanel.open = true;
    controls.outlinePanel.dispatchEvent(new Event("toggle"));
    const branch = controls.outline.querySelector<HTMLElement>(
      ".outline-subsections",
    )!;
    expect(branch.hidden).toBe(false);
    expect(
      branch.querySelector(".outline-navigation")?.getAttribute("aria-current"),
    ).toBe("location");
    controls.outline
      .querySelector<HTMLButtonElement>(".outline-navigation")!
      .click();
    await vi.waitFor(() =>
      expect(controls.contents.textContent).toContain("Contenu propre."),
    );
    expect(branch.querySelector("[aria-current]")).toBeNull();
  });

  it("garde les liens externes sans href et ouvre seulement celui explicitement activé", async () => {
    const fixture = sample();
    fixture.fragments[1]!.html = `<a data-external-url="https://example.com/notice">Notice</a><a data-external-url="${location.origin}/">Application</a><a data-external-url="./fichier">Relatif</a><a data-target-anchor="constructor">Renvoi absent</a>`;
    const entry = await saveEdition(fixture);
    const controls = makeControls();
    const openWindow = vi.spyOn(window, "open").mockReturnValue(null);
    try {
      reader = startReader(controls);
      await reader.open({ ...entry, firstFragmentId: "parent-b" });
      expect(controls.contents.querySelectorAll("[href]")).toHaveLength(0);
      expect(openWindow).not.toHaveBeenCalled();
      const links = controls.contents.querySelectorAll("a");
      links[1]!.click();
      links[2]!.click();
      links[3]!.click();
      expect(controls.status.textContent).toBe("Renvoi indisponible.");
      expect(openWindow).not.toHaveBeenCalled();
      links[0]!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      );
      expect(openWindow).toHaveBeenCalledExactlyOnceWith(
        "https://example.com/notice",
        "_blank",
        "noopener,noreferrer",
      );
    } finally {
      openWindow.mockRestore();
    }
  });

  it("suit un renvoi interfragment et revient à l’appel exact au clavier", async () => {
    stubBlobUrls();
    const entry = await saveEdition(sample());
    const controls = makeControls();
    reader = startReader(controls);
    await reader.open(entry);
    const call = controls.contents.querySelector<HTMLAnchorElement>(
      "a[data-target-anchor=note]",
    )!;
    expect(call.getAttribute("href")).toContain("#lecture?");
    call.click();
    await vi.waitFor(() =>
      expect(controls.contents.textContent).toContain("Texte de la note."),
    );
    expect(document.activeElement?.id).toBe("blacture-anchor-note");
    expect(document.activeElement?.getAttribute("tabindex")).toBe("-1");
    expect(controls.returnToReference.hidden).toBe(false);
    controls.returnToReference.click();
    await vi.waitFor(() =>
      expect(controls.contents.textContent).toContain("Contenu propre."),
    );
    expect(document.activeElement?.textContent).toBe("Note");
    expect(controls.returnToReference.hidden).toBe(true);
  });

  it("garde les renvois anonymes distincts quand le titre et le passage voisin sont montés ensemble", async () => {
    stubBlobUrls();
    const source = sample();
    source.fragments[0]!.html =
      '<h1><a data-target-anchor="note">Titre</a></h1>';
    source.fragments[0]!.resourceIds = [];
    source.fragments[1]!.html =
      '<p>Suite. <a data-target-anchor="note">Appel du texte</a></p>';
    const entry = await saveEdition(source);
    const controls = makeControls();
    reader = startReader(controls);
    await reader.open(entry);
    expect(
      controls.contents.querySelectorAll("[id='blacture-reference-1']"),
    ).toHaveLength(0);
    controls.contents.querySelectorAll<HTMLAnchorElement>("a")[1]?.click();
    await vi.waitFor(() =>
      expect(controls.contents.textContent).toContain("Texte de la note."),
    );
    controls.returnToReference.click();
    await vi.waitFor(() =>
      expect(document.activeElement?.textContent).toBe("Appel du texte"),
    );
  });

  it("referme le retour local quand le lien éditorial vise le sup de l’appel", async () => {
    stubBlobUrls();
    const fixture = sample();
    fixture.fragments[0]!.html =
      '<p>Passage <sup id="blacture-anchor-appel"><a data-target-anchor="note">Appel</a></sup></p>';
    fixture.fragments[2]!.html +=
      '<a data-target-anchor="appel">Retour éditorial</a>';
    fixture.destinations.appel = {
      fragmentId: "parent-a",
      elementId: "blacture-anchor-appel",
    };
    const entry = await saveEdition(fixture);
    const controls = makeControls();
    reader = startReader(controls);
    await reader.open(entry);
    controls.contents
      .querySelector<HTMLAnchorElement>("a[data-target-anchor=note]")!
      .click();
    await vi.waitFor(() =>
      expect(controls.contents.textContent).toContain("Texte de la note."),
    );
    controls.contents
      .querySelector<HTMLAnchorElement>("a[data-target-anchor=appel]")!
      .click();
    await vi.waitFor(() =>
      expect(controls.contents.textContent).toBe("Passage Appel"),
    );
    expect(controls.returnToReference.hidden).toBe(true);
    expect(document.activeElement?.textContent).toBe("Appel");
  });

  it("conserve le retour au passage quand le fragment d’un renvoi est absent", async () => {
    stubBlobUrls();
    const fixture = sample();
    fixture.destinations.note!.fragmentId = "fragment-absent";
    const entry = await saveEdition(fixture);
    const controls = makeControls();
    reader = startReader(controls);
    await reader.open(entry);
    controls.contents
      .querySelector<HTMLAnchorElement>("a[data-target-anchor=note]")!
      .click();
    await vi.waitFor(() =>
      expect(controls.status.textContent).toContain("Passage indisponible"),
    );
    expect(controls.returnToReference.hidden).toBe(false);
    controls.returnToReference.click();
    await vi.waitFor(() =>
      expect(document.activeElement?.textContent).toBe("Note"),
    );
  });

  it("ouvre une cible dans un détail replié sans recharger le fragment ni son image", async () => {
    const urls = stubBlobUrls();
    const entry = await saveEdition(sample());
    const controls = makeControls();
    reader = startReader(controls);
    await reader.open(entry);
    controls.contents
      .querySelector<HTMLAnchorElement>("a[data-target-anchor=local]")!
      .click();
    await vi.waitFor(() =>
      expect(document.activeElement?.id).toBe("blacture-anchor-local"),
    );
    expect(controls.contents.querySelector("details")?.open).toBe(true);
    expect(urls.create).toHaveBeenCalledTimes(1);
    controls.returnToReference.click();
    await vi.waitFor(() =>
      expect(document.activeElement?.textContent).toBe("Dans le fragment"),
    );
    expect(urls.revoke).not.toHaveBeenCalled();
  });

  it("relit l’adresse locale et la préférence de taille, et revient à la bibliothèque", async () => {
    const entry = await saveEdition(sample("Œuvre #1"));
    await saveFontSize(16);
    history.replaceState(
      null,
      "",
      `#lecture?${new URLSearchParams({ book: entry.key, fragment: "child-a" })}`,
    );
    const controls = makeControls();
    reader = startReader(controls);
    await vi.waitFor(() =>
      expect(controls.contents.textContent).toContain("Texte de la note."),
    );
    expect(controls.fontSize.value).toBe("16");
    expect(controls.contents.style.getPropertyValue("--reader-font-size")).toBe(
      "1rem",
    );
    controls.fontSize.value = "24";
    controls.fontSize.dispatchEvent(new Event("change"));
    await vi.waitFor(async () =>
      expect(await readFontSize("Œuvre #1")).toBe(24),
    );
    expect(await readFontSize()).toBe(16);
    expect(controls.contents.style.getPropertyValue("--reader-font-size")).toBe(
      "1.5rem",
    );
    controls.returnToLibrary.click();
    expect(controls.library.hidden).toBe(false);
    expect(controls.panel.hidden).toBe(true);
    expect(controls.contents.textContent).toBe("");
    expect(location.hash).toBe("");
  });

  it("enregistre la préférence et la correction avant un changement de version", async () => {
    stubBlobUrls();
    const book = sample();
    for (const fragment of book.fragments) {
      fragment.blockIds = [fragment.id];
      fragment.html = fragment.html.replace(
        "<p>",
        `<p data-block-id="${fragment.id}">`,
      );
    }
    const entry = await saveEdition(book);
    const controls = makeControls();
    reader = startReader(controls);
    await reader.open(entry);
    const marked = reader.setBookMode(entry, "read");
    controls.fontSize.value = "24";
    controls.fontSize.dispatchEvent(new Event("change"));
    const release = await reader.prepareUpdate();
    expect(controls.panel.inert).toBe(true);
    expect(controls.progress.toolbar.inert).toBe(true);
    expect(await readFontSize(book.workId)).toBe(24);
    release();
    expect(controls.panel.inert).toBe(false);
    expect(controls.progress.toolbar.inert).toBe(false);
    await marked;
    expect(await storage.readProgress(entry.key)).toMatchObject({
      modes: {},
      observations: Object.fromEntries(
        book.fragments.map(({ id }) => [
          id,
          { elapsedMs: READING_TIME_MS, coverage: FULL_COVERAGE },
        ]),
      ),
    });
  });

  it("corrige la progression d’une autre section depuis le sommaire sans navigation", async () => {
    const book = await import("../src/import").then(({ importMarkdown }) =>
      importMarkdown(
        "# Premier chapitre\n\nPremier texte.\n\n# Autre chapitre\n\nAutre texte.",
      ),
    );
    const entry = await saveEdition(book);
    const controls = makeControls();
    const journalChanged = vi.fn();
    reader = startReader(controls, undefined, journalChanged);
    await reader.open(entry);
    const outlineEntry = [
      ...controls.outline.querySelectorAll(".outline-entry"),
    ].find(
      (item) =>
        item.querySelector(".outline-title")?.firstChild?.textContent ===
        "Autre chapitre",
    );
    const checkbox =
      outlineEntry?.querySelector<HTMLButtonElement>("[role=checkbox]");
    const section = book.sections.find(
      ({ title }) => title === "Autre chapitre",
    )!;
    const scope = section.id;
    const block =
      storage.indexFromBook(book).fragments[section.fragmentIds[0]!]![0]!.id;
    await vi.waitFor(() => expect(checkbox?.disabled).toBe(false));
    const currentPosition = location.hash;
    journalChanged.mockClear();
    checkbox!.click();
    await vi.waitFor(() =>
      expect(checkbox?.getAttribute("aria-checked")).toBe("true"),
    );
    expect((await storage.readProgress(entry.key)).observations[block]).toEqual(
      { elapsedMs: READING_TIME_MS, coverage: FULL_COVERAGE },
    );
    expect(journalChanged).toHaveBeenCalled();
    expect(location.hash).toBe(currentPosition);
    expect(
      controls.outline.querySelector("[aria-current] .outline-title")
        ?.firstChild?.textContent,
    ).toBe("Premier chapitre");

    checkbox!.click();
    await vi.waitFor(() =>
      expect(checkbox?.getAttribute("aria-checked")).toBe("false"),
    );
    expect(
      (await storage.readProgress(entry.key)).observations[block],
    ).toBeUndefined();
    expect(location.hash).toBe(currentPosition);

    const reset = outlineEntry!.querySelector<HTMLButtonElement>(
      ".outline-reset-mode",
    )!;
    expect(reset.hidden).toBe(true);
    expect((await storage.readProgress(entry.key)).modes).toEqual({
      [scope]: "auto",
    });
    const journal = await storage.readProgressJournal(entry.key);
    expect(journal?.events.at(-1)).toMatchObject({
      kind: "reset",
      scopeId: scope,
      resetId: expect.any(String),
    });
    expect(location.hash).toBe(currentPosition);
  });

  it("reprend au dernier bloc observé après un rechargement de version", async () => {
    const book = await import("../src/import").then(({ importMarkdown }) =>
      importMarkdown("# Chapitre\n\nPremier passage.\n\nSecond passage."),
    );
    const entry = await saveEdition(book);
    const watch = vi
      .spyOn(readingObserver, "watchReading")
      .mockImplementation((_contents, _toolbar, units, onSample) => {
        const second = units.at(-1)!;
        onSample({ id: second.id, elapsedMs: 0, coverage: 0 });
        return () => {};
      });
    try {
      const controls = makeControls();
      reader = startReader(controls);
      await reader.open(entry);
      await vi.waitFor(() => expect(watch).toHaveBeenCalledOnce());
      await reader.prepareUpdate();
      expect(location.hash).not.toContain("block=");
      reader.preservePositionForReload();
      const position = await storage.readProgress(entry.key);
      expect(position.last?.blockId).toBeDefined();
      expect(
        new URLSearchParams(location.hash.split("?")[1]).get("block"),
      ).toBe(position.last?.blockId);
      const otherRoute = `#lecture?book=${encodeURIComponent(entry.key)}&fragment=autre`;
      history.replaceState(null, "", otherRoute);
      reader.preservePositionForReload();
      expect(location.hash).toBe(otherRoute);
    } finally {
      watch.mockRestore();
    }
  });

  it("rétablit le lecteur si une préférence en cours échoue pendant la préparation", async () => {
    const controls = makeControls();
    reader = startReader(controls);
    const savePreference = vi
      .spyOn(storage, "saveFontSize")
      .mockRejectedValueOnce(
        new DOMException("Disque plein", "QuotaExceededError"),
      );
    try {
      controls.fontSize.value = "24";
      controls.fontSize.dispatchEvent(new Event("change"));
      await expect(reader.prepareUpdate()).rejects.toThrow(/taille du texte/);
      expect(controls.status.textContent).toContain("Impossible d’enregistrer");
      expect(controls.panel.inert).toBe(false);
      const retry = await reader.prepareUpdate();
      retry();
    } finally {
      savePreference.mockRestore();
    }
  });
});
