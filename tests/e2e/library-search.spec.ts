import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Browser, Locator, Page } from "playwright-core";
import { preview, type PreviewServer } from "vite";
import { launchChrome } from "./chrome-launch.ts";
import { bookOpener, chooseImport } from "./library-actions.ts";
import { parseReaderRoute } from "../../src/reader/route.ts";

const firstTitle = "Carnet synthétique de la rive";
const secondTitle = "Carnet synthétique des réflexions";
const relatedText =
  "L’humilité permet d’apprendre des autres ; celui qui prétend tout connaître ne peut plus recevoir leur enseignement.";
const relatedEnglish =
  "A wise person knows that admitting ignorance is the beginning of genuine learning.";
const exactText = "Écho du port, puis **ÉCHO** DU *PORT*.";
const books = [
  {
    title: firstTitle,
    text: [
      "# Départ",
      "Le voyageur arrive à la gare et achète un billet pour poursuivre son chemin vers le nord.",
      "# Sur la rive",
      exactText,
      "# Enseignement",
      relatedText,
    ].join("\n\n"),
  },
  {
    title: secondTitle,
    text: [
      "# Le verger",
      "Les arbres du verger donnent des fruits mûrs et attirent les oiseaux en été.",
      "# Dialogue",
      relatedEnglish,
      "# Dernier passage",
      "Les marins entendent un écho du port.",
    ].join("\n\n"),
  },
];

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

const tab = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Onglets de lecture" })
    .getByRole("button", { name, exact: true });
const resultRows = (page: Page) => page.locator("#library-search-results > li");
const searchQuery = (page: Page) => page.locator("#library-search-query");

async function importBooks(page: Page) {
  await page.goto(origin);
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  for (const { title, text } of books) {
    await chooseImport(page, {
      name: `${title}.md`,
      mimeType: "text/markdown",
      buffer: Buffer.from(text),
    });
    await bookOpener(page, title).waitFor();
  }
}

async function openSearch(page: Page) {
  await page.locator("#library-search-open").click();
  await page.locator("#library-search").waitFor();
}

async function query(page: Page, text: string, mode = "text") {
  await page.locator("#library-search-mode").selectOption(mode);
  await searchQuery(page).fill(text);
  await page.locator("#library-search-form button[type=submit]").click();
  await page.locator("#library-search-cancel").waitFor({ state: "hidden" });
}

async function openMarkedResult(page: Page, row: Locator, expected: string) {
  const marks = await row.locator("span mark").allTextContents();
  assert.equal(marks.length, 1, "One highlighted passage per result");
  const highlighted = marks[0]!.replace(/\s+/gu, " ").trim();
  assert.ok(highlighted.includes(expected), highlighted);
  await row.getByRole("button").click();
  await page.waitForFunction((text) => {
    const [range] = CSS.highlights.get("reader-search-match") ?? [];
    if (!(range instanceof Range)) return false;
    const bounds = range.getBoundingClientRect();
    return (
      document
        .querySelector("#fragment-preview")
        ?.contains(range.startContainer) &&
      range.toString().replace(/\s+/gu, " ").trim() === text &&
      bounds.bottom > 0 &&
      bounds.top < window.innerHeight
    );
  }, highlighted);
}

test("Chrome desktop: text search opens exact occurrences without advancing reading and retains its tab", async (t) => {
  const context = await browser.newContext({
    viewport: { width: 1200, height: 800 },
  });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  await importBooks(page);
  await bookOpener(page, firstTitle).click();
  await page
    .locator("#fragment-preview")
    .getByRole("heading", { name: "Départ" })
    .waitFor();
  const initial = parseReaderRoute(new URL(page.url()).hash);
  assert.ok(initial?.fragment);
  await tab(page, "Bibliothèque").click();
  await context.setOffline(true);
  await openSearch(page);
  await query(page, "echo DU PORT");
  await page.waitForFunction(() =>
    document
      .querySelector("#library-search-status")
      ?.textContent?.includes("3 résultats"),
  );
  assert.equal(await resultRows(page).count(), 3);
  const firstResults = resultRows(page).filter({ hasText: firstTitle });
  assert.equal(await firstResults.count(), 2);
  assert.ok((await firstResults.first().innerText()).includes("Sur la rive"));
  assert.deepEqual(await firstResults.locator("span mark").allTextContents(), [
    "Écho du port",
    "ÉCHO DU PORT",
  ]);
  await openMarkedResult(page, firstResults.nth(1), "ÉCHO DU PORT");
  assert.equal(
    await page.locator("#reader-skim").getAttribute("aria-pressed"),
    "true",
  );
  const destination = parseReaderRoute(new URL(page.url()).hash);
  assert.notEqual(destination?.fragment, initial.fragment);
  await tab(page, "Recherche").click();
  assert.equal(await searchQuery(page).inputValue(), "echo DU PORT");
  assert.equal(await resultRows(page).count(), 3);
  await tab(page, "Bibliothèque").click();
  await openSearch(page);
  assert.equal(await tab(page, "Recherche").count(), 1);
  assert.equal(await resultRows(page).count(), 3);
  await tab(page, `Fermer l’onglet ${firstTitle}`).click();
  await tab(page, "Bibliothèque").click();
  await bookOpener(page, firstTitle).click();
  await page.waitForFunction(
    (fragment) => new URL(location.href).hash.includes(fragment),
    initial.fragment,
  );
  assert.equal(
    await page.locator("#reader-skim").getAttribute("aria-pressed"),
    "false",
  );
});

test("Chrome mobile viewport: semantic search and selected-passage retrieval work offline after model download", async (t) => {
  const context = await browser.newContext({
    viewport: { width: 360, height: 640 },
    hasTouch: true,
  });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(30_000);
  await importBooks(page);
  await openSearch(page);
  assert.deepEqual(
    await page.locator("#library-search-mode option").allTextContents(),
    ["Textuelle", "Sémantique"],
  );
  await query(page, "Reconnaître que l’on ignore quelque chose", "semantic");
  await page.waitForFunction(() =>
    document
      .querySelector("#library-search-status")
      ?.textContent?.includes("Passages les plus pertinents"),
  );
  assert.match(
    (await resultRows(page).allTextContents()).slice(0, 3).join(" "),
    /enseignement|ignorance/i,
  );
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    ),
    true,
  );
  await context.setOffline(true);
  await page.reload();
  await openSearch(page);
  await query(page, "Reconnaître que l’on ignore quelque chose", "semantic");
  await page.waitForFunction(() =>
    document
      .querySelector("#library-search-status")
      ?.textContent?.includes("Passages les plus pertinents"),
  );
  assert.match(
    (await resultRows(page).allTextContents()).slice(0, 3).join(" "),
    /enseignement|ignorance/i,
  );
  await openMarkedResult(
    page,
    resultRows(page).filter({ hasText: relatedText }),
    relatedText,
  );
  const passage = page
    .locator("#fragment-preview p")
    .filter({ hasText: relatedText });
  await passage.waitFor();
  await passage.evaluate((paragraph) => {
    const range = document.createRange();
    range.selectNodeContents(paragraph);
    const selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
  });
  await page.locator("#reader-selection-related").click();
  await page.locator("#library-search-source").waitFor();
  await page.waitForFunction(() =>
    document
      .querySelector("#library-search-status")
      ?.textContent?.includes("Passages les plus pertinents"),
  );
  assert.equal(await searchQuery(page).inputValue(), relatedText);
  const results = await resultRows(page).allTextContents();
  assert.ok(
    results.some(
      (row) => row.includes(secondTitle) && row.includes("ignorance"),
    ),
  );
  assert.ok(!results.some((row) => row.includes(relatedText)));
  assert.equal(await tab(page, "Recherche").count(), 1);
  await openMarkedResult(
    page,
    resultRows(page).filter({ hasText: relatedEnglish }),
    relatedEnglish,
  );
});
