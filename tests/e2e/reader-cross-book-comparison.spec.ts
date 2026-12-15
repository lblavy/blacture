import assert from "node:assert/strict";
import { after, before, test, type TestContext } from "node:test";
import type { Browser, Locator, Page } from "playwright-core";
import { preview, type PreviewServer } from "vite";
import { launchChrome } from "./chrome-launch.ts";
import {
  addBookmarkHere,
  bookmarkRows,
  centerBookmarkParagraph,
  openBookmarks,
} from "./bookmark-actions.ts";
import { bookOpener, chooseImport } from "./library-actions.ts";
import {
  currentOutlineSection,
  expectSectionProgress,
} from "./reader-actions.ts";

const river = {
  title: "Carnet du fleuve",
  start: "Les quais",
  next: "Le pont",
};
const forest = {
  title: "Carnet de la forêt",
  start: "La clairière",
  next: "Les fougères",
};
const coast = {
  title: "Carnet du rivage",
  start: "Les dunes",
  next: "Le phare",
};
const firstPane = "#reader-column";
const secondPane = "#reader-comparison-secondary";
const layoutLabel = "Disposition de comparaison";
const compareLabel = "Comparer avec un autre ouvrage";
const stoneLink = "Voir la stèle gravée";
const stonePassage = "Une inscription sur la stèle borde le sentier.";
const searchTerm = "lucioles précieuses";

type FixtureBook = typeof river;
type ParagraphPosition = { height: number; offset: number };

let server: PreviewServer;
let browser: Browser;
let origin: string;

before(async () => {
  server = await preview({
    build: { outDir: process.env.BLACTURE_TEST_BUILD_DIR ?? "dist" },
    preview: { host: "127.0.0.1", port: 0, strictPort: true },
  });
  const address = server.httpServer.address();
  assert.ok(address && typeof address !== "string");
  origin = `http://127.0.0.1:${address.port}`;
  browser = await launchChrome();
});

after(async () => {
  await browser?.close();
  await server?.close();
});

async function importFixture(
  page: Page,
  book: FixtureBook,
  withAnchor = false,
) {
  const text = "Une lumière douce traverse le paysage avant la pluie. ".repeat(
    70,
  );
  const sections = [
    `# ${book.start} {#depart}`,
    ...(withAnchor ? [`[${stoneLink}](#stele)`] : []),
    text,
    ...(withAnchor ? [`<p id="stele">${stonePassage}</p>`] : []),
    `Repère de ${book.start}. ${text}`,
    ...(book === forest ? [`Sur le sentier, ${searchTerm} dansent.`] : []),
    `[Aller à ${book.next}](#suite)`,
    text,
    `# ${book.next} {#suite}`,
    `Un signet pour ${book.next}.`,
    `Quelques ${searchTerm} apparaissent après la pluie.`,
    `Repère de ${book.next}. ${text}`,
    text,
  ];
  await chooseImport(page, {
    name: `${book.title}.md`,
    mimeType: "text/markdown",
    buffer: Buffer.from(sections.join("\n\n")),
  });
  await bookOpener(page, book.title).waitFor();
}

async function createReader(t: TestContext, width: number) {
  const context = await browser.newContext({
    viewport: { width, height: 760 },
    hasTouch: width < 500,
    isMobile: width < 500,
  });
  t.after(() => context.close());
  await context.route(
    (url) => url.origin !== origin,
    (route) => route.abort(),
  );
  const page = await context.newPage();
  page.setDefaultTimeout(7_500);
  await page.goto(origin);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await importFixture(page, river);
  await importFixture(page, forest, true);
  return page;
}

function tab(page: Page, name: string) {
  return page
    .getByRole("navigation", { name: "Onglets de lecture" })
    .getByRole("button", { name, exact: true });
}

function marker(page: Page, pane: string, section: string) {
  return page.locator(`${pane} article p`).filter({
    hasText: `Repère de ${section}.`,
  });
}

async function positionAt(
  page: Page,
  pane: string,
  section: string,
  offset: number,
) {
  const paragraph = marker(page, pane, section);
  await paragraph.waitFor();
  const position = await paragraph.evaluate((paragraph, offset) => {
    const pane = paragraph.closest<HTMLElement>("[data-reader-scroll-pane]");
    const header = document.querySelector("#site-header");
    if (!header) throw new Error("Missing reader header");
    const top = Math.max(
      header.getBoundingClientRect().bottom,
      pane ? pane.getBoundingClientRect().top + pane.clientTop : 0,
    );
    const bounds = paragraph.getBoundingClientRect();
    const delta = bounds.top + offset - top;
    if (pane) pane.scrollTop += delta;
    else window.scrollBy({ top: delta, behavior: "instant" });
    return { height: bounds.height, offset };
  }, offset);
  await expectPosition(page, pane, section, position);
  return position;
}

async function expectPosition(
  page: Page,
  pane: string,
  section: string,
  position: ParagraphPosition,
) {
  await page.waitForFunction(
    ({ pane, section, position }) => {
      const paragraph = [
        ...document.querySelectorAll(`${pane} article p`),
      ].find((node) => node.textContent?.startsWith(`Repère de ${section}.`));
      const header = document.querySelector("#site-header");
      if (!paragraph || !header) return false;
      const scroll = paragraph.closest<HTMLElement>(
        "[data-reader-scroll-pane]",
      );
      const top = Math.max(
        header.getBoundingClientRect().bottom,
        scroll ? scroll.getBoundingClientRect().top + scroll.clientTop : 0,
      );
      const bounds = paragraph.getBoundingClientRect();
      const expected = (bounds.height / position.height) * position.offset;
      return Math.abs(top - bounds.top - expected) < 4;
    },
    { pane, section, position },
  );
}

async function openLayoutMenu(page: Page) {
  const menu = page.locator("#reader-comparison-layout");
  if ((await menu.getAttribute("open")) === null)
    await menu.getByLabel(layoutLabel, { exact: true }).click();
  return menu;
}

async function openComparisonPicker(page: Page) {
  const menu = await openLayoutMenu(page);
  await menu.getByRole("button", { name: compareLabel, exact: true }).click();
  const dialog = page.getByRole("dialog", { name: compareLabel });
  await dialog.waitFor();
  return dialog;
}

function bookChoice(container: Locator, book: FixtureBook) {
  return container.getByRole("button").filter({ hasText: book.title });
}

function readerLayout(page: Page, layout: "side" | "stack" | "normal") {
  return layout === "normal"
    ? page.locator("#reader-layout:not([data-comparison-layout])")
    : page.locator(`#reader-layout[data-comparison-layout="${layout}"]`);
}

async function openOutline(page: Page) {
  const panel = page.locator("#reader-toc-panel");
  if ((await panel.getAttribute("open")) === null) {
    await page
      .locator("#reader-toolbar")
      .getByLabel("Sommaire", { exact: true })
      .and(page.locator(":visible"))
      .click();
  }
  return panel;
}

async function selectSection(page: Page, section: string) {
  const panel = await openOutline(page);
  await panel
    .getByRole("button", { name: new RegExp(`^${section}(?: \\(|$)`, "u") })
    .click();
}

async function activatePane(page: Page, pane: string) {
  const panel = page.locator(pane);
  await panel.click({ position: { x: 16, y: 30 } });
  await panel.and(page.locator('[data-comparison-active="true"]')).waitFor();
}

async function scrollPane(page: Page, pane: string) {
  const panel = page.locator(pane);
  const scrollTop = await panel.evaluate((element) => element.scrollTop);
  await panel.hover({ position: { x: 16, y: 60 } });
  await page.mouse.wheel(0, 340);
  await page.waitForFunction(
    ({ pane, scrollTop }) =>
      (document.querySelector(pane)?.scrollTop ?? 0) > scrollTop,
    { pane, scrollTop },
  );
}

test("Chrome wide compares two open books from their saved positions and restores both after exploration", async (t) => {
  const page = await createReader(t, 1320);
  await importFixture(page, coast);
  await bookOpener(page, forest.title).click();
  await openOutline(page);
  const forestPosition = await positionAt(page, firstPane, forest.start, 124);
  await tab(page, "Bibliothèque").click();
  await bookOpener(page, river.title).click();
  await openOutline(page);
  const riverPosition = await positionAt(page, firstPane, river.start, 82);

  const cancelled = await openComparisonPicker(page);
  await page.keyboard.press("Escape");
  await cancelled.waitFor({ state: "hidden" });
  await expectPosition(page, firstPane, river.start, riverPosition);

  const picker = await openComparisonPicker(page);
  const openBooks = picker.locator("#reader-compare-book-tabs");
  const forestChoice = bookChoice(openBooks, forest);
  await forestChoice.waitFor();
  assert.match(await forestChoice.innerText(), /La clairière/u);
  assert.equal(await bookChoice(openBooks, river).count(), 0);
  const catalogueChoice = bookChoice(
    picker.locator("#reader-compare-book-library"),
    coast,
  );
  await catalogueChoice.waitFor({ state: "hidden" });
  await picker
    .getByRole("button", { name: "Choisir dans la bibliothèque", exact: true })
    .click();
  await catalogueChoice.waitFor();
  await forestChoice.click();
  await readerLayout(page, "side").waitFor();
  await expectPosition(page, firstPane, river.start, riverPosition);
  await expectPosition(page, secondPane, forest.start, forestPosition);
  const [left, right] = await Promise.all([
    page.locator(firstPane).boundingBox(),
    page.locator(secondPane).boundingBox(),
  ]);
  assert.ok(left && right && left.x < right.x);

  await activatePane(page, secondPane);
  await currentOutlineSection(page, forest.start).waitFor();
  const outline = await openOutline(page);
  assert.equal(
    await outline.getByRole("button", { name: /^Les quais/u }).count(),
    0,
  );
  await selectSection(page, forest.next);
  await currentOutlineSection(page, forest.next).waitFor();
  await scrollPane(page, secondPane);
  await expectPosition(page, firstPane, river.start, riverPosition);
  await activatePane(page, firstPane);
  await selectSection(page, river.next);
  await currentOutlineSection(page, river.next).waitFor();
  await scrollPane(page, firstPane);

  const menu = await openLayoutMenu(page);
  await menu.getByRole("button", { name: "Fermer la comparaison" }).click();
  await readerLayout(page, "normal").waitFor();
  await expectPosition(page, firstPane, river.start, riverPosition);
  await expectSectionProgress(page, river.next, "Non commencé");
  await tab(page, forest.title).click();
  await expectPosition(page, firstPane, forest.start, forestPosition);
  await expectSectionProgress(page, forest.next, "Non commencé");
});

test("Chrome touch offline chooses a book from the library, stacks the panes and adopts only the chosen passage", async (t) => {
  const page = await createReader(t, 390);
  await bookOpener(page, river.title).tap();
  const riverPosition = await positionAt(page, firstPane, river.start, 96);
  await page.context().setOffline(true);
  await page.waitForFunction(() => !navigator.onLine);
  assert.equal(await tab(page, forest.title).count(), 0);

  const picker = await openComparisonPicker(page);
  await bookChoice(
    picker.locator("#reader-compare-book-library"),
    forest,
  ).tap();
  await readerLayout(page, "stack").waitFor();
  const [upper, lower] = await Promise.all([
    page.locator(firstPane).boundingBox(),
    page.locator(secondPane).boundingBox(),
  ]);
  assert.ok(upper && lower);
  assert.ok(lower.y >= upper.y + upper.height - 1);
  assert.ok(Math.abs(lower.x - upper.x) < 2);
  const menu = page.locator("#reader-comparison-layout");
  await menu.getByLabel(layoutLabel, { exact: true }).tap();
  assert.equal(await menu.getByRole("button", { name: "Bascule" }).count(), 0);
  await menu.getByLabel(layoutLabel, { exact: true }).tap();

  const divider = page
    .getByRole("separator")
    .and(page.locator("#reader-comparison-divider"));
  await divider.press("ArrowUp");
  await page.waitForFunction((initialHeight) => {
    const pane = document.querySelector("#reader-column");
    return !!pane && pane.getBoundingClientRect().height < initialHeight;
  }, upper.height);

  await activatePane(page, secondPane);
  await page
    .locator(secondPane)
    .getByRole("link", { name: `Aller à ${forest.next}`, exact: true })
    .tap();
  const adopted = await positionAt(page, secondPane, forest.next, 114);
  assert.equal(await tab(page, forest.title).count(), 0);
  await page
    .getByRole("button", { name: "Ouvrir ce passage dans son onglet" })
    .tap();
  await readerLayout(page, "normal").waitFor();
  await expectPosition(page, firstPane, forest.next, adopted);
  assert.equal(
    await tab(page, forest.title).getAttribute("aria-current"),
    "page",
  );
  await tab(page, river.title).tap();
  await expectPosition(page, firstPane, river.start, riverPosition);
  await page.reload();
  await expectPosition(page, firstPane, river.start, riverPosition);
  await tab(page, forest.title).tap();
  await expectPosition(page, firstPane, forest.next, adopted);
});

test("Chrome adopts the first pane in its existing tab and resumes normal reading", async (t) => {
  const page = await createReader(t, 1320);
  await bookOpener(page, river.title).click();
  await openOutline(page);
  const skim = page.locator("#reader-skim");
  await skim.click();
  assert.equal(await skim.getAttribute("aria-pressed"), "true");

  const picker = await openComparisonPicker(page);
  await bookChoice(
    picker.locator("#reader-compare-book-library"),
    forest,
  ).click();
  await readerLayout(page, "side").waitFor();
  await selectSection(page, river.next);
  await currentOutlineSection(page, river.next).waitFor();
  const adopted = await positionAt(page, firstPane, river.next, 102);

  await page
    .getByRole("button", { name: "Ouvrir ce passage dans son onglet" })
    .click();
  await readerLayout(page, "normal").waitFor();
  await expectPosition(page, firstPane, river.next, adopted);
  await skim.waitFor();
  assert.equal(await skim.getAttribute("aria-pressed"), "false");
  assert.equal(
    await tab(page, river.title).getAttribute("aria-current"),
    "page",
  );
  assert.equal(await tab(page, forest.title).count(), 0);
});

test("Chrome opens a closed book at its last named anchor without registering a tab during comparison", async (t) => {
  const page = await createReader(t, 1320);
  await bookOpener(page, forest.title).click();
  const reference = page
    .locator(firstPane)
    .getByRole("link", { name: stoneLink, exact: true });
  await reference.click();
  const anchorInFirstPane = page
    .locator(firstPane)
    .getByText(stonePassage, { exact: true });
  await waitForPassageInViewport(anchorInFirstPane);

  await tab(page, `Fermer l’onglet ${forest.title}`).click();
  await bookOpener(page, river.title).click();
  const picker = await openComparisonPicker(page);
  await bookChoice(
    picker.locator("#reader-compare-book-library"),
    forest,
  ).click();
  await readerLayout(page, "side").waitFor();
  await waitForPassageInViewport(
    page.locator(secondPane).getByText(stonePassage, { exact: true }),
  );
  assert.equal(await tab(page, forest.title).count(), 0);

  await activatePane(page, secondPane);
  await page
    .getByRole("button", { name: "Ouvrir ce passage dans son onglet" })
    .click();
  await readerLayout(page, "normal").waitFor();
  await waitForPassageInViewport(anchorInFirstPane);
  assert.equal(
    await tab(page, forest.title).getAttribute("aria-current"),
    "page",
  );
});

async function waitForPassageInViewport(passage: Locator) {
  await passage.waitFor();
  const element = await passage.elementHandle();
  assert.ok(element);
  try {
    await passage.page().waitForFunction((node) => {
      const bounds = node.getBoundingClientRect();
      const pane = node.closest("[data-reader-scroll-pane]");
      const area = pane?.getBoundingClientRect();
      const header = document.querySelector("#site-header");
      if (!node.isConnected || !header) return false;
      const top = Math.max(
        header.getBoundingClientRect().bottom,
        area?.top ?? 0,
      );
      const bottom = Math.min(innerHeight, area?.bottom ?? innerHeight);
      return bounds.top >= top - 1 && bounds.bottom <= bottom + 1;
    }, element);
  } finally {
    await element.dispose();
  }
}

async function compareWithLocalForest(page: Page) {
  const chooser = await openComparisonPicker(page);
  await bookChoice(
    chooser.locator("#reader-compare-book-library"),
    forest,
  ).click();
  await chooser.waitFor({ state: "hidden" });
}

async function expectPaneSearchMatch(page: Page, pane: string, count: string) {
  await page.waitForFunction(
    ({ pane, count, searchTerm }) => {
      const [range] = CSS.highlights.get("reader-search-match") ?? [];
      return (
        range instanceof Range &&
        range.toString() === searchTerm &&
        range.startContainer.parentElement?.closest(pane) &&
        document.querySelector("#reader-search-count")?.textContent === count
      );
    },
    { pane, count, searchTerm },
  );
}

function paneGeometry(page: Page, pane: string, section: string) {
  return marker(page, pane, section).evaluate((paragraph) => {
    const pane = paragraph.closest<HTMLElement>("[data-reader-scroll-pane]");
    const bounds = paragraph.getBoundingClientRect();
    return {
      offset:
        Math.max(
          document.querySelector("#site-header")!.getBoundingClientRect()
            .bottom,
          pane ? pane.getBoundingClientRect().top + pane.clientTop : 0,
        ) - bounds.top,
      height: bounds.height,
      scrollTop: pane?.scrollTop ?? scrollY,
    };
  });
}

test("Chrome touch searches only the active book offline during a cross-book comparison", async (t) => {
  const page = await createReader(t, 390);
  await bookOpener(page, river.title).tap();
  await positionAt(page, firstPane, river.start, 98);
  await page.context().setOffline(true);
  await page.waitForFunction(() => !navigator.onLine);
  await compareWithLocalForest(page);
  await readerLayout(page, "stack").waitFor();
  await page.locator("#reader-skim").waitFor({ state: "hidden" });

  const search = page.getByLabel("Rechercher dans l’ouvrage", { exact: true });
  const query = page.getByRole("searchbox", { name: "Texte à rechercher" });
  await activatePane(page, secondPane);
  const searchOrigin = await positionAt(page, secondPane, forest.start, 124);
  const before = await paneGeometry(page, firstPane, river.start);
  await search.tap({ timeout: 2_500 });
  await query.fill(searchTerm);
  await expectPaneSearchMatch(page, secondPane, "1/2");
  const firstResult = await paneGeometry(page, firstPane, river.start);
  await page.getByRole("button", { name: "Résultat suivant" }).tap();
  await expectPaneSearchMatch(page, secondPane, "2/2");
  const secondResult = await paneGeometry(page, firstPane, river.start);
  assert.deepEqual(
    { firstResult, secondResult },
    { firstResult: before, secondResult: before },
    "Le premier volet reste en place pendant la recherche du second ouvrage.",
  );

  await page.getByRole("button", { name: "Fermer la recherche" }).tap();
  await page.locator("#reader-history-back").tap();
  await expectPosition(page, secondPane, forest.start, searchOrigin);
  assert.deepEqual(await paneGeometry(page, firstPane, river.start), before);
  await activatePane(page, firstPane);
  await search.tap();
  await query.fill(searchTerm);
  await expectPaneSearchMatch(page, firstPane, "1/1");
  await expectPosition(page, secondPane, forest.start, searchOrigin);
});

async function setBookmarkInNextChapter(page: Page, book: FixtureBook) {
  await tab(page, "Bibliothèque").click();
  await bookOpener(page, book.title).click();
  await selectSection(page, book.next);
  const excerpt = `Un signet pour ${book.next}.`;
  await centerBookmarkParagraph(page, excerpt);
  await addBookmarkHere(page, excerpt);
  await page.locator("#reader-bookmarks > summary").click();
  await selectSection(page, book.start);
}

test("Chrome lists and opens bookmarks from the active book without moving the other pane", async (t) => {
  const page = await createReader(t, 1320);
  await setBookmarkInNextChapter(page, forest);
  await setBookmarkInNextChapter(page, river);
  const original = await positionAt(page, firstPane, river.start, 95);
  const chooser = await openComparisonPicker(page);
  await bookChoice(
    chooser.locator("#reader-compare-book-tabs"),
    forest,
  ).click();
  await chooser.waitFor({ state: "hidden" });
  await readerLayout(page, "side").waitFor();

  await activatePane(page, secondPane);
  await page.locator("#reader-bookmarks > summary").waitFor({ timeout: 2_500 });
  await openBookmarks(page);
  const forestBookmark = bookmarkRows(page).filter({
    hasText: `Un signet pour ${forest.next}.`,
  });
  await forestBookmark.waitFor();
  assert.equal(await bookmarkRows(page).count(), 1);
  await forestBookmark.locator(".bookmark-open").click();
  await waitForPassageInViewport(
    page
      .locator(secondPane)
      .getByText(`Un signet pour ${forest.next}.`, { exact: true }),
  );
  await expectPosition(page, firstPane, river.start, original);

  await activatePane(page, firstPane);
  await openBookmarks(page);
  const riverBookmark = bookmarkRows(page).filter({
    hasText: `Un signet pour ${river.next}.`,
  });
  await riverBookmark.waitFor();
  assert.equal(await bookmarkRows(page).count(), 1);
  const other = await positionAt(page, secondPane, forest.next, 135);
  await riverBookmark.locator(".bookmark-open").click();
  await waitForPassageInViewport(
    page
      .locator(firstPane)
      .getByText(`Un signet pour ${river.next}.`, { exact: true }),
  );
  await expectPosition(page, secondPane, forest.next, other);
});

test("Chrome stores a selection annotation under the comparison pane's own book", async (t) => {
  const page = await createReader(t, 1320);
  await bookOpener(page, river.title).click();
  await compareWithLocalForest(page);
  await readerLayout(page, "side").waitFor();
  await activatePane(page, secondPane);
  await selectSection(page, forest.next);
  const excerpt = `Un signet pour ${forest.next}.`;
  const passage = page.locator(secondPane).getByText(excerpt, { exact: true });
  await waitForPassageInViewport(passage);
  await passage.evaluate((paragraph) => {
    const range = document.createRange();
    range.selectNodeContents(paragraph);
    const selection = getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
  });
  await page
    .getByRole("button", { name: "Surligner la sélection" })
    .click({ timeout: 2_500 });
  await page.waitForFunction(
    ({ pane, excerpt }) =>
      Array.from(CSS.highlights.get("reader-bookmark-highlight") ?? []).some(
        (range) =>
          range.startContainer.parentElement?.closest(pane) &&
          range.toString() === excerpt,
      ),
    { pane: secondPane, excerpt },
    { timeout: 2_500 },
  );
  await openBookmarks(page);
  await bookmarkRows(page).filter({ hasText: excerpt }).waitFor();
  await activatePane(page, firstPane);
  await openBookmarks(page);
  await bookmarkRows(page)
    .filter({ hasText: excerpt })
    .waitFor({ state: "detached" });
  assert.equal(await bookmarkRows(page).count(), 0);

  const menu = await openLayoutMenu(page);
  await menu.getByRole("button", { name: "Fermer la comparaison" }).click();
  await readerLayout(page, "normal").waitFor();
  await tab(page, "Bibliothèque").click();
  await bookOpener(page, forest.title).click();
  await openBookmarks(page);
  await bookmarkRows(page).filter({ hasText: excerpt }).waitFor();
});

function waitForPaneFontSize(page: Page, primary: string, secondary: string) {
  return page.waitForFunction(
    ({ primary, secondary }) => {
      const a = document.querySelector("#fragment-preview");
      const b = document.querySelector("#reader-comparison-content");
      return (
        a &&
        b &&
        getComputedStyle(a).fontSize === primary &&
        getComputedStyle(b).fontSize === secondary
      );
    },
    { primary, secondary },
  );
}

test("Chrome applies text settings to the active book and keeps its settings on reopening", async (t) => {
  const page = await createReader(t, 1320);
  await bookOpener(page, river.title).click();
  await compareWithLocalForest(page);
  await readerLayout(page, "side").waitFor();
  await waitForPaneFontSize(page, "20px", "20px");
  const settings = page.locator("#reader-settings > summary");
  const size = page.getByRole("slider", { name: "Taille du texte" });
  const spacing = page.getByLabel("Interligne");

  const opposite = await positionAt(page, firstPane, river.start, 112);
  await activatePane(page, secondPane);
  await settings.click();
  await size.press("End");
  await waitForPaneFontSize(page, "20px", "30px");
  await spacing.selectOption("airy");
  await page.waitForFunction(
    () =>
      document
        .querySelector("#reader-comparison-content")
        ?.getAttribute("data-line-spacing") === "airy" &&
      document
        .querySelector("#fragment-preview")
        ?.getAttribute("data-line-spacing") === "standard",
  );
  await expectPosition(page, firstPane, river.start, opposite);

  await activatePane(page, firstPane);
  if (!(await size.isVisible())) await settings.click();
  assert.equal(await size.inputValue(), "20");
  assert.equal(await spacing.inputValue(), "standard");
  await size.press("Home");
  await waitForPaneFontSize(page, "14px", "30px");

  await activatePane(page, secondPane);
  await page
    .getByRole("button", { name: "Ouvrir ce passage dans son onglet" })
    .click();
  await readerLayout(page, "normal").waitFor();
  await page.waitForFunction(
    () =>
      getComputedStyle(document.querySelector("#fragment-preview")!)
        .fontSize === "30px",
  );
  await page.reload();
  await page.waitForFunction(
    () =>
      getComputedStyle(document.querySelector("#fragment-preview")!)
        .fontSize === "30px",
  );
  await tab(page, river.title).click();
  await page.waitForFunction(
    () =>
      getComputedStyle(document.querySelector("#fragment-preview")!)
        .fontSize === "14px",
  );
});
