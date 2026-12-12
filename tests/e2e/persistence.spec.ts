import assert from "node:assert/strict";
import { after, before, test, type TestContext } from "node:test";
import type { Browser, Page } from "playwright-core";
import { launchChrome } from "./chrome-launch.ts";
import { preview, type PreviewServer } from "vite";
import {
  chooseImport,
  closeSettings,
  openSettings,
} from "./library-actions.ts";

type BrowserStorage =
  "grant" | "denied" | "unsupported" | "granted" | "unconfirmed";

const passage = "Une lecture fictive qui reste disponible sur cet appareil.";
const active = /^Stockage persistant activé\.?$/u;
const denied = /n’a pas accordé|refus/iu;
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
  origin = `http://127.0.0.1:${address.port}/`;
  browser = await launchChrome();
});

after(async () => {
  await browser?.close();
  await server?.close();
});

async function visit(t: TestContext, initial: BrowserStorage) {
  const context = await browser.newContext();
  t.after(() => context.close());
  await context.addInitScript((initial) => {
    function mode() {
      return sessionStorage.getItem("qa-persistence-mode") ?? initial;
    }
    async function persist() {
      const requests = Number(
        sessionStorage.getItem("qa-persistence-requests"),
      );
      sessionStorage.setItem("qa-persistence-requests", String(requests + 1));
      if (mode() === "denied") return false;
      if (mode() === "unconfirmed") return true;
      sessionStorage.setItem("qa-persistence-mode", "granted");
      return true;
    }
    Object.defineProperty(navigator, "storage", {
      configurable: true,
      value:
        mode() === "unsupported"
          ? undefined
          : {
              persist,
              persisted: async () => mode() === "granted",
            },
    });
  }, initial);
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  await page.goto(origin);
  return page;
}

function book(page: Page, title: string) {
  return page
    .locator("#catalog")
    .getByRole("button", { name: title, exact: true });
}

async function importBook(page: Page, title: string) {
  await chooseImport(page, {
    name: `${title}.md`,
    mimeType: "text/markdown",
    buffer: Buffer.from(`# Un chapitre\n\n${passage}`),
  });
  await book(page, title).waitFor();
}

async function checkStatus(page: Page, wording: RegExp) {
  const settings = await openSettings(page);
  await settings.locator("#persistence-status").getByText(wording).waitFor();
  await closeSettings(page);
}

async function assertRequests(page: Page, count: number) {
  assert.equal(
    await page.evaluate(() =>
      Number(sessionStorage.getItem("qa-persistence-requests")),
    ),
    count,
  );
}

async function assertNoStorageNotice(page: Page) {
  const notices = page.locator("#notifications");
  const entries = notices.locator("#notification-list > li");
  // A Drive-enabled build can keep showing an unrelated notification.
  await entries
    .filter({
      has: page.getByRole("heading", {
        name: "Stockage local",
        exact: true,
        includeHidden: true,
      }),
    })
    .waitFor({ state: "detached" });
  assert.equal(await notices.isVisible(), (await entries.count()) > 0);
}

test("Chrome requests persistence only after publishing the first imported book", async (t) => {
  const page = await visit(t, "grant");
  await checkStatus(page, /non activé|premier import/iu);
  await assertRequests(page, 0);

  await chooseImport(page, {
    name: "Fichier invalide.md",
    mimeType: "text/markdown",
    buffer: Buffer.from([0xc3, 0x28]),
  });
  await page.locator("#import-status").getByText(/UTF-8/iu).waitFor();
  await assertRequests(page, 0);

  await importBook(page, "Premier carnet de persistance");
  await checkStatus(page, active);
  await assertRequests(page, 1);
  assert.equal(await page.evaluate(() => navigator.storage.persisted()), true);
});

test("Chrome requests persistence on launching with a library already on this origin", async (t) => {
  const page = await visit(t, "unsupported");
  await importBook(page, "Carnet présent avant la mise à jour");
  await checkStatus(page, /ne propose pas|indisponible/iu);
  await assertRequests(page, 0);
  await assertNoStorageNotice(page);

  await page.evaluate(() =>
    sessionStorage.setItem("qa-persistence-mode", "grant"),
  );
  await page.reload();
  await book(page, "Carnet présent avant la mise à jour").waitFor();
  await checkStatus(page, active);
  await assertRequests(page, 1);
});

test("Chrome confirms already persistent storage without requesting again", async (t) => {
  const page = await visit(t, "granted");
  await checkStatus(page, active);
  await importBook(page, "Carnet déjà protégé");
  await checkStatus(page, active);
  await assertRequests(page, 0);
  await assertNoStorageNotice(page);
});

test("Chrome reports a grant as unconfirmed while the stored state remains false", async (t) => {
  const page = await visit(t, "unconfirmed");
  await importBook(page, "Carnet sans confirmation de persistance");
  await checkStatus(page, /non confirmé|n’a pas confirmé/iu);
  await assertRequests(page, 1);
  assert.equal(await page.evaluate(() => navigator.storage.persisted()), false);
  const notices = page.locator("#notifications");
  await notices.locator("summary").click();
  await notices
    .getByRole("button", { name: "Réessayer", exact: true })
    .waitFor();
});

test("Chrome remembers a refusal after reload and retries from Notifications while reading stays available", async (t) => {
  const page = await visit(t, "denied");
  const title = "Carnet conservé après refus";
  await importBook(page, title);
  await checkStatus(page, denied);
  await assertRequests(page, 1);

  await page.reload();
  await checkStatus(page, /Stockage persistant non activé/iu);
  await assertRequests(page, 1);
  await book(page, title).click();
  await page
    .locator("#fragment-preview")
    .getByText(passage, { exact: true })
    .waitFor();
  await page.locator("#reading-library-tab").click();

  await page.evaluate(() =>
    sessionStorage.setItem("qa-persistence-mode", "grant"),
  );
  const notices = page.locator("#notifications");
  await notices.locator("summary").click();
  const retry = notices.getByRole("button", { name: "Réessayer", exact: true });
  assert.equal(await retry.getAttribute("id"), "retry-persistence");
  await retry.click();
  await checkStatus(page, active);
  await assertRequests(page, 2);
  await assertNoStorageNotice(page);
});
