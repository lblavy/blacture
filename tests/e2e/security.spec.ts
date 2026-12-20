import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Browser, BrowserContext, Page } from "playwright-core";
import { preview, type PreviewServer } from "vite";
import { launchChrome } from "./chrome-launch.ts";
import {
  bookOpener,
  chooseBookAction,
  chooseImport,
  openSettings,
} from "./library-actions.ts";

const marker = "BlactureSyntheticB49Privacy8q9";
const title = "Carnet synthétique B49";
const book = [
  "# Jardin",
  `${marker}. Les arbres du verger donnent des fruits mûrs et attirent les oiseaux en été.`,
  "# Mer",
  "Les marins attendent la marée haute et observent les nuages.",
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

interface NetworkEvidence {
  origin: string;
  path: string;
  method: string;
  containsMarker: boolean;
  bodyBytes: number;
}

async function guard(context: BrowserContext) {
  const requests: NetworkEvidence[] = [];
  context.on("request", (request) => {
    const url = new URL(request.url());
    requests.push({
      origin: url.origin,
      path: url.pathname,
      method: request.method(),
      containsMarker:
        request.url().includes(marker) ||
        Boolean(request.postData()?.includes(marker)),
      bodyBytes: request.postDataBuffer()?.length ?? 0,
    });
  });
  await context.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin
      ? route.continue()
      : route.abort(),
  );
  return requests;
}

function assertLocalReadOnly(requests: NetworkEvidence[]) {
  assert.equal(
    requests.filter((request) => request.origin !== origin).length,
    0,
  );
  assert.equal(
    requests.filter(
      (request) => request.containsMarker || request.bodyBytes > 0,
    ).length,
    0,
  );
  assert.ok(requests.every((request) => request.method === "GET"));
}

async function openApp(page: Page) {
  page.setDefaultTimeout(20_000);
  await page.goto(origin);
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
}

async function indexSize(page: Page) {
  return page.evaluate(async () => {
    if (
      !(await indexedDB.databases()).some(
        (db) => db.name === "blacture-semantic-index",
      )
    )
      return 0;
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("blacture-semantic-index");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise<number>((resolve, reject) => {
        const count = db
          .transaction("fragments")
          .objectStore("fragments")
          .count();
        count.onsuccess = () => resolve(count.result);
        count.onerror = () => reject(count.error);
      });
    } finally {
      db.close();
    }
  });
}

async function modelCachePaths(page: Page) {
  return page.evaluate(async () => {
    const names = (await caches.keys()).filter((name) =>
      name.startsWith("blacture-embeddings:"),
    );
    const paths = await Promise.all(
      names.map(async (name) =>
        (await (await caches.open(name)).keys()).map(
          (request) => new URL(request.url).pathname,
        ),
      ),
    );
    return paths.flat().sort();
  });
}

async function openSearch(page: Page) {
  await page.locator("#library-search-open").click();
  await page.locator("#library-search").waitFor();
}

async function query(page: Page, text: string, mode: "text" | "semantic") {
  await page.locator("#library-search-mode").selectOption(mode);
  await page.locator("#library-search-query").fill(text);
  await page.locator("#library-search-form button[type=submit]").click();
  await page.locator("#library-search-cancel").waitFor({ state: "hidden" });
}

const results = (page: Page) => page.locator("#library-search-results li");

async function awaitSemanticResults(page: Page) {
  await page
    .locator("#library-search-status")
    .filter({ hasText: "Passages les plus pertinents" })
    .waitFor();
  assert.ok((await results(page).count()) > 0);
}

async function until(condition: () => Promise<boolean>, description: string) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await condition()) return;
    await new Promise<void>((resolve) => setTimeout(resolve, 100));
  }
  assert.fail(description);
}

async function assertEmptyProfile(page: Page) {
  assert.equal(await bookOpener(page, title).count(), 0);
  await openSearch(page);
  await query(page, marker, "text");
  assert.equal(await results(page).count(), 0);
  assert.equal(await indexSize(page), 0);
  assert.deepEqual(await modelCachePaths(page), []);
}

test("private synthetic reading and searches stay local, isolated and disappear after offline deletion", async (t) => {
  const first = await browser.newContext({
    viewport: { width: 360, height: 640 },
    hasTouch: true,
  });
  t.after(() => first.close());
  const trace = await guard(first);
  const page = await first.newPage();
  await openApp(page);
  await first.setOffline(true);
  await chooseImport(page, {
    name: `${title}.md`,
    mimeType: "text/markdown",
    buffer: Buffer.from(book),
  });
  await bookOpener(page, title).click();
  await page
    .locator("#fragment-preview")
    .getByText(marker, { exact: false })
    .waitFor();
  await page
    .getByRole("navigation", { name: "Onglets de lecture" })
    .getByRole("button", { name: "Bibliothèque", exact: true })
    .click();
  await openSearch(page);
  await query(page, marker, "text");
  await results(page).first().waitFor();
  await first.setOffline(false);
  await query(page, "arbres jardin", "semantic");
  await awaitSemanticResults(page);
  assert.ok((await indexSize(page)) > 0);
  assert.deepEqual(await modelCachePaths(page), [
    "/semantic-model/model.safetensors",
    "/semantic-model/tokenizer.json",
  ]);
  assert.equal(
    trace.filter((request) => request.path.startsWith("/semantic-model/"))
      .length,
    2,
  );

  const second = await browser.newContext();
  t.after(() => second.close());
  const otherTrace = await guard(second);
  const separatePage = await second.newPage();
  await openApp(separatePage);
  await assertEmptyProfile(separatePage);
  assertLocalReadOnly(otherTrace);

  await first.setOffline(true);
  await page.reload();
  await openSearch(page);
  const beforeSearch = trace.length;
  await query(page, "arbres et jardin", "semantic");
  await awaitSemanticResults(page);
  assert.equal(trace.length, beforeSearch);

  const sameProfile = await first.newPage();
  await sameProfile.goto(origin);
  await bookOpener(sameProfile, title).waitFor();
  sameProfile.on("dialog", (dialog) => void dialog.accept());
  await chooseBookAction(
    sameProfile,
    title,
    "Supprimer sur tous mes appareils",
  );
  await until(
    async () => !(await bookOpener(sameProfile, title).count()),
    "the catalog still contains the deleted book",
  );
  await until(
    async () => (await indexSize(sameProfile)) === 0,
    "derived index retains the deleted book",
  );
  await until(
    async () => (await results(page).count()) === 0,
    "stale search results remain in another tab",
  );
  await page.reload();
  await openSearch(page);
  await query(page, marker, "semantic");
  assert.equal(await results(page).count(), 0);
  assert.equal(await indexSize(page), 0);
  assertLocalReadOnly(trace);
});

test("privacy information opens from settings offline and private fields disable browser text services", async (t) => {
  const context = await browser.newContext({
    viewport: { width: 360, height: 640 },
    hasTouch: true,
  });
  t.after(() => context.close());
  await guard(context);
  const page = await context.newPage();
  await openApp(page);
  const fields = page.locator(
    'input[type="search"], input[type="text"], textarea',
  );
  assert.ok((await fields.count()) >= 4);
  for (const field of await fields.all()) {
    assert.equal(await field.getAttribute("spellcheck"), "false");
    assert.equal(await field.getAttribute("autocorrect"), "off");
    assert.equal(await field.getAttribute("autocomplete"), "off");
  }
  await context.setOffline(true);
  const settings = await openSettings(page);
  const [policyPage] = await Promise.all([
    context.waitForEvent("page"),
    settings
      .getByRole("link", { name: "Sécurité et confidentialité", exact: true })
      .click(),
  ]);
  await policyPage
    .getByRole("heading", {
      name: "Sécurité, confidentialité et limites de Blacture",
    })
    .waitFor();
  assert.equal(new URL(policyPage.url()).pathname, "/security/");
  await policyPage
    .getByRole("heading", {
      name: "Google Drive, une synchronisation facultative",
    })
    .waitFor();
  await policyPage
    .getByRole("heading", { name: "Ouvrages, sauvegardes et suppression" })
    .waitFor();
  await policyPage
    .getByRole("link", { name: "signalement privé GitHub" })
    .waitFor();
  assert.equal(await policyPage.locator("script").count(), 0);
  assert.ok(
    await policyPage.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    ),
  );
});
