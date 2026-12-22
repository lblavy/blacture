import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Browser, BrowserContext, Page } from "playwright-core";
import { preview, type PreviewServer } from "vite";
import { launchChrome } from "./chrome-launch.ts";
import {
  bookOpener,
  chooseImport,
  closeSettings,
  openSettings,
} from "./library-actions.ts";

const privateTitle = "Bibliothèque synthétique B52";
const folder = "Dossier de démonstration temporaire";
const servers: PreviewServer[] = [];
let browser: Browser;
let demo: string;
let personal: string;

async function serve(outDir: string) {
  const server = await preview({
    build: { outDir },
    preview: { host: "127.0.0.1", port: 0, strictPort: true },
  });
  servers.push(server);
  const address = server.httpServer.address();
  assert.ok(address && typeof address !== "string");
  return `http://127.0.0.1:${address.port}`;
}

before(async () => {
  demo = await serve(process.env.BLACTURE_TEST_DEMO_DIR ?? "dist-demo");
  personal = await serve(process.env.BLACTURE_TEST_BUILD_DIR ?? "dist");
  assert.notEqual(demo, personal);
  browser = await launchChrome();
});

after(async () => {
  await browser?.close();
  await Promise.all(servers.map((server) => server.close()));
});

async function guard(context: BrowserContext) {
  const origins = new Set([demo, personal]);
  const unexpected = new Set<string>();
  context.on("request", (request) => {
    const { origin } = new URL(request.url());
    if (!origins.has(origin)) unexpected.add(origin);
  });
  await context.route("**/*", (route) =>
    origins.has(new URL(route.request().url()).origin)
      ? route.continue()
      : route.abort(),
  );
  return unexpected;
}

async function assertWidth(page: Page) {
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
    "Aucun débordement horizontal",
  );
}

function demoBooks(page: Page) {
  return page.locator('#library [data-book-action="open"]');
}

async function assertCatalog(page: Page) {
  await page.locator("#latest-reading").waitFor();
  await demoBooks(page).nth(2).waitFor();
  const names = await demoBooks(page).allTextContents();
  assert.equal(names.length, 3);
  assert.equal(new Set(names).size, 3);
  for (const title of [
    /vingt mille lieues/i,
    /île mystérieuse/i,
    /tour du monde/i,
  ])
    assert.ok(names.some((name) => title.test(name)));
  assert.equal(await bookOpener(page, privateTitle).count(), 0);
  assert.equal(await page.locator("#import-form").isVisible(), false);
  assert.equal(await page.locator("#markdown-file:enabled").count(), 0);
  assert.match(await page.locator("#library-title").innerText(), /démo/i);
  await assertWidth(page);
}

async function checkNavigation(page: Page) {
  await page.locator(".recent-reading-title").click();
  await page.locator("#fragment-preview").waitFor();
  await page.waitForFunction(
    () =>
      (document.querySelector("#fragment-preview")?.textContent?.trim()
        .length ?? 0) > 30,
  );
  await assertWidth(page);
  await page
    .getByRole("navigation", { name: "Onglets de lecture" })
    .getByRole("button", { name: "Bibliothèque", exact: true })
    .click();
  await assertCatalog(page);
}

async function reset(page: Page, confirm: boolean) {
  const settings = await openSettings(page);
  assert.ok(await settings.locator("#appearance-mode").isVisible());
  assert.equal(await settings.locator("#drive-panel").isVisible(), false);
  assert.equal(
    await settings.locator("#demo-open-app").getAttribute("href"),
    "https://blacture.blavy.eu/",
  );
  await assertWidth(page);
  const answer = page.waitForEvent("dialog").then(async (dialog) => {
    const type = dialog.type();
    if (confirm) await dialog.accept();
    else await dialog.dismiss();
    assert.equal(type, "confirm");
  });
  await Promise.all([answer, settings.locator("#demo-reset").click()]);
}

test("La démo reste isolée, disponible et réinitialisable hors ligne à 360 px", async (t) => {
  const context = await browser.newContext({
    viewport: { width: 360, height: 720 },
    isMobile: true,
    hasTouch: true,
  });
  t.after(() => context.close());
  context.setDefaultTimeout(20_000);
  const external = await guard(context);
  const account = await context.newPage();
  await account.goto(personal);
  await chooseImport(account, {
    name: `${privateTitle}.md`,
    mimeType: "text/markdown",
    buffer: Buffer.from(
      "# Carnet témoin\n\nCe texte appartient au profil local.",
    ),
  });
  await bookOpener(account, privateTitle).waitFor();
  await account.waitForFunction(() => !!navigator.serviceWorker.controller);
  const page = await context.newPage();
  await page.goto(demo);
  await assertCatalog(page);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await checkNavigation(page);
  const folderButton = page.locator(
    `[aria-label="Ouvrir le dossier ${folder}"]`,
  );
  await page.getByRole("button", { name: "Nouveau dossier" }).click();
  await page.getByLabel("Nom du dossier").fill(folder);
  await page.getByRole("button", { name: "Créer", exact: true }).click();
  await folderButton.waitFor();
  await page.reload();
  await assertCatalog(page);
  await folderButton.waitFor();
  await reset(page, false);
  await closeSettings(page);
  await folderButton.waitFor();
  await reset(page, true);
  await folderButton.waitFor({ state: "detached" });
  await assertCatalog(page);
  await page.reload();
  await assertCatalog(page);
  assert.equal(await folderButton.count(), 0);
  await account.reload();
  await bookOpener(account, privateTitle).waitFor();
  assert.equal(await demoBooks(account).count(), 1);
  assert.equal(await account.locator("#demo-reset").isVisible(), false);
  assert.deepEqual([...external], []);
});

test("La recherche sémantique de la démo écarte les sujets absents hors ligne", async (t) => {
  const context = await browser.newContext({
    viewport: { width: 360, height: 720 },
    isMobile: true,
    hasTouch: true,
  });
  t.after(() => context.close());
  const external = await guard(context);
  const page = await context.newPage();
  await page.goto(demo);
  await assertCatalog(page);
  await page.locator("#library-search-open").click();
  await page.locator("#library-search-mode").selectOption("semantic");
  const results = page.locator("#library-search-results");
  async function search(query: string) {
    await page.locator("#library-search-query").fill(query);
    await page.locator("#library-search-form button[type=submit]").click();
    await page.locator("#library-search-cancel").waitFor({
      state: "hidden",
      timeout: 60_000,
    });
    return page.locator("#library-search-status").innerText();
  }

  await search("le capitaine Nemo");
  const matches = await results.innerText();
  assert.match(matches, /Vingt mille lieues/i);
  assert.match(matches, /Île mystérieuse/i);
  await context.setOffline(true);
  const statuses: Record<string, string> = {};
  for (const query of [
    "taoïste",
    "quantique",
    "batman",
    "les aventures de batman dans les rues de gotham",
  ]) {
    statuses[query] = await search(query);
  }
  assert.deepEqual(statuses, {
    taoïste: "Aucun résultat.",
    quantique: "Aucun résultat.",
    batman: "Aucun résultat.",
    "les aventures de batman dans les rues de gotham": "Aucun résultat.",
  });
  assert.equal(await results.locator("li").count(), 0);

  await search("énergie électrique");
  const firstResult = results.locator("li").first();
  const firstExcerpt = await firstResult.locator("span").innerText();
  assert.match(firstExcerpt, /Il est un agent puissant/i);
  assert.doesNotMatch(firstExcerpt, /énergie|électrique/i);
  const marks = await firstResult.locator("span mark").allTextContents();
  assert.equal(marks.length, 1);
  const highlighted = marks[0]!.replace(/\s+/gu, " ").trim();
  assert.match(highlighted, /électricité/i);
  await firstResult.getByRole("button").click();
  await page.waitForFunction(
    (text) =>
      [...(CSS.highlights.get("reader-search-match") ?? [])].some(
        (range) => range.toString().replace(/\s+/gu, " ").trim() === text,
      ),
    highlighted,
  );
  assert.deepEqual([...external], []);
});

test("Une interruption du premier chargement permet de reprendre sans doublon", async (t) => {
  const context = await browser.newContext({ serviceWorkers: "block" });
  t.after(() => context.close());
  context.setDefaultTimeout(20_000);
  const external = await guard(context);
  const page = await context.newPage();
  const missing = `${demo}/demo/ile.md`;
  await page.route(missing, (route) =>
    route.fulfill({ status: 503, body: "" }),
  );
  await page.goto(demo);
  const retry = page.locator("#demo-retry");
  await retry.waitFor();
  await page.unroute(missing);
  await retry.click();
  await assertCatalog(page);
  assert.deepEqual([...external], []);
});
