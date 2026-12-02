import assert from "node:assert/strict";
import { after, before, test, type TestContext } from "node:test";
import type { Browser, Page } from "playwright-core";
import { preview, type PreviewServer } from "vite";
import { parseReaderRoute } from "../../src/reader/route.ts";
import { launchChrome } from "./chrome-launch.ts";
import { bookOpener, chooseImport } from "./library-actions.ts";

const title = "Carnet synthétique B20";
const farHeading = "Le dernier cap";
const distantPassage = "Au cap surgit ÉCHO DU PORT dans le brouillard.";
const editorialNote = "Note fictive sur le paysage 山川.";
const source = [
  "# La première rive",
  "Sur la rive, Écho du *port* accompagne les marcheurs.",
  "Au bassin, écho du port accompagne les barques.",
  ...Array.from(
    { length: 18 },
    (_, index) =>
      `# Escale fictive ${index + 1}\n\nLes marcheurs suivent la rive basse entre les rochers.`,
  ),
  `# ${farHeading}`,
  ...Array.from(
    { length: 14 },
    (_, index) =>
      `Repère synthétique ${index + 1}. Les falaises dominent le chemin et la houle couvre le bruit des pas.`,
  ),
  distantPassage,
  "# Annexe du carnet",
  `<details><summary>Repères éditoriaux</summary><p>${editorialNote}</p></details>`,
].join("\n\n");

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

async function openOfflineBook(t: TestContext) {
  const context = await browser.newContext({
    viewport: { width: 320, height: 640 },
    hasTouch: true,
  });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  await page.goto(origin);
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await chooseImport(page, {
    name: `${title}.md`,
    mimeType: "text/markdown",
    buffer: Buffer.from(source),
  });
  await bookOpener(page, title).waitFor();
  await context.setOffline(true);
  await page.waitForFunction(() => !navigator.onLine);
  await page.clock.install();
  await bookOpener(page, title).tap();
  return page;
}

function searchControls(page: Page) {
  return {
    open: page.getByLabel("Rechercher dans l’ouvrage", { exact: true }),
    query: page.getByRole("searchbox", { name: "Texte à rechercher" }),
    previous: page.getByRole("button", { name: "Résultat précédent" }),
    next: page.getByRole("button", { name: "Résultat suivant" }),
    close: page.getByRole("button", { name: "Fermer la recherche" }),
  };
}

async function expectSearchMatch(
  page: Page,
  count: string,
  excerpt: string,
  passage: string,
) {
  await page
    .locator("#reader-search-count")
    .filter({ hasText: count })
    .waitFor();
  await page.waitForFunction(
    ({ excerpt, passage }) => {
      const [range] = CSS.highlights.get("reader-search-match") ?? [];
      if (!(range instanceof Range)) return false;
      const paragraph = range.startContainer.parentElement?.closest(
        "#fragment-preview p",
      );
      const bounds = range.getBoundingClientRect();
      return (
        range.toString() === excerpt &&
        paragraph?.textContent.includes(passage) &&
        bounds.bottom > 0 &&
        bounds.top < window.innerHeight
      );
    },
    { excerpt, passage },
  );
  assert.equal(
    (await page.locator("#reader-search-count").textContent())?.trim(),
    count,
  );
}

test("Chrome searches unmounted passages offline and navigates to the exact highlighted result at 320 pixels", async (t) => {
  const page = await openOfflineBook(t);
  const article = page.getByRole("article", { name: "Contenu de l’ouvrage" });
  await article.getByRole("heading", { name: "La première rive" }).waitFor();
  assert.equal(await article.getByText(distantPassage).count(), 0);
  const initial = parseReaderRoute(new URL(page.url()).hash);
  assert.ok(initial?.fragment);

  const search = searchControls(page);
  await search.open.tap();
  await search.query.fill("eCHO DU PORT");
  await expectSearchMatch(page, "1/3", "Écho du port", "Sur la rive");

  await search.next.tap();
  await expectSearchMatch(page, "2/3", "écho du port", "Au bassin");
  await search.query.press("Enter");
  await expectSearchMatch(page, "3/3", "ÉCHO DU PORT", distantPassage);
  await article.getByText(distantPassage, { exact: true }).waitFor();
  const distant = parseReaderRoute(new URL(page.url()).hash);
  assert.ok(distant?.fragment);
  assert.equal(distant.book, initial.book);
  assert.notEqual(distant.fragment, initial.fragment);
  await page.clock.runFor(12_000);
  assert.equal(
    await page
      .locator('#reader-toc [aria-label="Lecture de Le dernier cap"]')
      .getAttribute("aria-checked"),
    "false",
  );

  await search.query.press("Shift+Enter");
  await expectSearchMatch(page, "2/3", "écho du port", "Au bassin");
  await search.previous.tap();
  await expectSearchMatch(page, "1/3", "Écho du port", "Sur la rive");

  await search.query.fill("Terme synthétique inexistant");
  await page.getByText(/aucun résultat/i).waitFor();
  assert.equal(await search.next.isDisabled(), true);
  assert.equal(await search.previous.isDisabled(), true);
  await page.waitForFunction(() => !CSS.highlights.has("reader-search-match"));

  await search.query.fill("山川");
  await expectSearchMatch(page, "1/1", "山川", editorialNote);
  await article.getByText(editorialNote, { exact: true }).waitFor();

  await search.query.press("Escape");
  await search.query.waitFor({ state: "hidden" });
  await page.waitForFunction(() => !CSS.highlights.has("reader-search-match"));
  await search.open.tap();
  assert.equal(await search.query.inputValue(), "山川");
  await expectSearchMatch(page, "1/1", "山川", editorialNote);
  await search.close.tap();
  await search.query.waitFor({ state: "hidden" });
});
