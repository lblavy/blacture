import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { test } from "node:test";
import {
  chromium,
  type BrowserContext,
  type Page,
  type Route,
} from "playwright-core";
import { build, preview } from "vite";
import {
  bookActions,
  bookOpener,
  chooseImport,
  chooseReplacement,
  closeSettings,
  openSettings,
  recentBook,
} from "./library-actions.ts";
import {
  expectSectionProgress,
  markSectionRead as markInOutline,
  openOutline,
  sectionCheck,
} from "./reader-actions.ts";

const bookTitle = "Carnet synthétique Drive";
const markdown = `# ${bookTitle}

Un premier passage de test.

# Deuxième passage

Un deuxième passage de test.`;
const accountId = "synthetic-account";
const consentMock = `window.google={accounts:{oauth2:{initTokenClient(config){
 if(config.scope!=="https://www.googleapis.com/auth/drive.file"||config.include_granted_scopes){
  throw new Error("Unexpected OAuth scope");
 }
 return { requestAccessToken() {
  window.driveAuthorizationRequests = (window.driveAuthorizationRequests ?? 0) + 1;
  if (window.closeNextDriveAuthorization) {
   delete window.closeNextDriveAuthorization;
   config.error_callback({type:"popup_closed"});
   return;
  }
  config.callback({access_token:"fake-browser-token",expires_in:3600,scope:config.scope});
 }};
}}}};`;

type Descriptor = { id: string; name: string; appProperties: { kind: string } };

function googleFixture(origin: string) {
  const files = new Map<string, { metadata: Descriptor; body: Buffer }>();
  const pending = new Map<string, Descriptor>();
  let nextId = 0;
  let expire = false;
  const headers = {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "GET,POST,PUT,OPTIONS",
    "access-control-allow-headers":
      "authorization,content-type,content-range,x-upload-content-type,x-upload-content-length",
    "access-control-expose-headers": "Location,Range",
  };
  const describe = ({
    metadata,
    body,
  }: {
    metadata: Descriptor;
    body: Buffer;
  }) => ({ ...metadata, size: String(body.length) });

  async function upload(route: Route, url: URL, method: string) {
    if (method === "POST") {
      const metadata = route.request().postDataJSON() as Descriptor;
      if (files.has(metadata.id))
        return route.fulfill({ status: 409, headers });
      pending.set(metadata.id, metadata);
      const location = new URL(url.origin + url.pathname);
      location.searchParams.set("upload_id", metadata.id);
      return route.fulfill({
        headers: { ...headers, location: location.href },
      });
    }
    const id = url.searchParams.get("upload_id") ?? "";
    const completed = files.get(id);
    if (completed) return route.fulfill({ headers, json: describe(completed) });
    const metadata = pending.get(id);
    if (!metadata) return route.fulfill({ headers, status: 404 });
    const range = route.request().headers()["content-range"] ?? "";
    if (range.startsWith("bytes */"))
      return route.fulfill({ headers, status: 308 });
    if (expire && metadata.appProperties.kind === "progress") {
      expire = false;
      return route.fulfill({ headers, status: 401 });
    }
    const body = route.request().postDataBuffer();
    assert.ok(body);
    assert.equal(range, `bytes 0-${body.length - 1}/${body.length}`);
    files.set(id, { metadata, body });
    pending.delete(id);
    return route.fulfill({ headers, json: describe({ metadata, body }) });
  }

  async function handle(route: Route) {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    if (method === "OPTIONS") return route.fulfill({ status: 204, headers });
    assert.equal(
      request.headers()["authorization"],
      "Bearer fake-browser-token",
    );
    if (url.pathname === "/upload/drive/v3/files")
      return upload(route, url, method);
    if (url.pathname === "/drive/v3/about")
      return route.fulfill({
        headers,
        json: { user: { permissionId: accountId } },
      });
    if (url.pathname === "/drive/v3/files/generateIds")
      return route.fulfill({
        headers,
        json: { ids: [`synthetic_${++nextId}`] },
      });
    if (url.pathname === "/drive/v3/files")
      return route.fulfill({
        headers,
        json: { files: [...files.values()].map(describe) },
      });
    const file = files.get(url.pathname.split("/").at(-1) ?? "");
    if (!file) return route.fulfill({ headers, status: 404 });
    return url.searchParams.get("alt") === "media"
      ? route.fulfill({
          headers,
          body: file.body,
          contentType: "application/octet-stream",
        })
      : route.fulfill({ headers, json: describe(file) });
  }
  async function attach(context: BrowserContext) {
    await context.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin === origin) return route.continue();
      if (url.href === "https://accounts.google.com/gsi/client")
        return route.fulfill({
          contentType: "application/javascript",
          body: consentMock,
        });
      if (url.origin === "https://www.googleapis.com") return handle(route);
      return route.abort();
    });
  }
  return {
    attach,
    expireNextProgressUpload() {
      expire = true;
    },
    editions() {
      return [...files.values()].filter(
        ({ metadata }) => metadata.appProperties.kind === "edition",
      ).length;
    },
    hasUnreadChange() {
      return [...files.values()].some(
        ({ metadata, body }) =>
          metadata.appProperties.kind === "progress" &&
          body.toString("utf8").includes('"mode":"unread"'),
      );
    },
  };
}

async function prepareLegacyBinding(page: Page) {
  await page.evaluate(
    (account) =>
      new Promise<void>((resolve, reject) => {
        const opening = indexedDB.open("blacture-library");
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const database = opening.result;
          const transaction = database.transaction("preferences", "readwrite");
          transaction
            .objectStore("preferences")
            .put(account, "drive-account-binding");
          transaction.oncomplete = () => {
            database.close();
            resolve();
          };
          transaction.onabort = () => {
            database.close();
            reject(transaction.error);
          };
        };
      }),
    accountId,
  );
  await page.reload();
  await page.locator("#notifications-toggle").click();
  await page.locator("#drive-notification-settings").click();
}

async function connect(page: Page, legacy = false) {
  if (legacy) await prepareLegacyBinding(page);
  else {
    const settings = await openSettings(page);
    await settings.getByText("Google Drive", { exact: true }).click();
  }
  await page
    .getByRole("button", { name: "Connecter Google Drive", exact: true })
    .click();
  await page
    .locator("#drive-status")
    .getByText(/Bibliothèque et progression synchronisées/u)
    .waitFor();
}

async function markSectionRead(page: Page, next = false) {
  await closeSettings(page);
  await bookOpener(page, bookTitle).click();
  if (next) {
    const outline = await openOutline(page);
    await outline
      .getByRole("button", { name: "Deuxième passage", exact: true })
      .click();
  }
  await markInOutline(page, next ? "Deuxième passage" : bookTitle);
  await page.getByRole("button", { name: "Retour à la bibliothèque" }).click();
}

async function focus(page: Page) {
  await page.bringToFront();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
}

async function waitForEditions(
  google: ReturnType<typeof googleFixture>,
  count: number,
) {
  for (let attempt = 0; attempt < 100 && google.editions() < count; attempt++) {
    await new Promise((done) => setTimeout(done, 100));
  }
  assert.equal(google.editions(), count);
}

async function publishUnreadSection(
  page: Page,
  google: ReturnType<typeof googleFixture>,
) {
  await focus(page);
  await bookOpener(page, bookTitle).click();
  await openOutline(page);
  await expectSectionProgress(page, "Deuxième passage", /^Terminé$/u);
  await sectionCheck(page, "Deuxième passage").click();
  await expectSectionProgress(page, "Deuxième passage", /^Non commencé$/u);
  await page.getByRole("button", { name: "Retour à la bibliothèque" }).click();
  await focus(page);
  for (let attempt = 0; attempt < 100 && !google.hasUnreadChange(); attempt++) {
    await new Promise((done) => setTimeout(done, 100));
  }
  assert.ok(
    google.hasUnreadChange(),
    "The simulated Drive received the manual section change",
  );
}

async function resumePendingProgress(page: Page) {
  const button = page.locator("#drive-progress-resume");
  const notices = page.locator("#notifications");
  await button.waitFor();
  const viewport = page.viewportSize();
  await page.setViewportSize({ width: 320, height: 640 });
  await page.reload();
  await button.waitFor();
  assert.equal(await notices.getAttribute("open"), null);
  assert.equal(
    await page.evaluate(() =>
      Reflect.get(window, "driveAuthorizationRequests"),
    ),
    undefined,
  );
  const bounds = await button.boundingBox();
  assert.ok(
    bounds &&
      bounds.x >= 0 &&
      bounds.x + bounds.width <= 320 &&
      bounds.height >= 44,
  );

  await page.locator("#notifications-toggle").click();
  await notices
    .getByText(/Progression enregistrée.*synchronisation en attente/iu)
    .waitFor();
  await page.keyboard.press("Escape");
  await page.evaluate(() =>
    Reflect.set(window, "closeNextDriveAuthorization", true),
  );
  await button.click();
  await page.waitForFunction(() =>
    document
      .querySelector("#drive-status")
      ?.textContent?.includes("interrompue"),
  );
  await button.click();
  await page.waitForFunction(
    () =>
      document.querySelector("#drive-status")?.textContent ===
      "Bibliothèque et progression synchronisées.",
  );
  await button.waitFor({ state: "hidden" });
  assert.equal(
    await page.evaluate(() =>
      Reflect.get(window, "driveAuthorizationRequests"),
    ),
    2,
  );
  if (viewport) await page.setViewportSize(viewport);
}
async function adoptRevisedBook(
  publisher: Page,
  reader: Page,
  google: ReturnType<typeof googleFixture>,
) {
  const localBook = bookActions(reader, bookTitle);
  const previousKey = await localBook.getAttribute("data-book-key");
  assert.ok(previousKey);

  await focus(publisher);
  await closeSettings(publisher);
  await chooseReplacement(
    publisher,
    bookTitle,
    Buffer.from(`${markdown}\n\n# Troisième passage\n\nUn ajout inédit.`),
    true,
  );
  await publisher
    .locator("#import-status")
    .getByText(/Ouvrage remplacé/u)
    .waitFor();
  await waitForEditions(google, 2);
  await focus(reader);
  try {
    await reader.waitForFunction(
      ({ previousKey, bookTitle }) => {
        const editions = document.querySelectorAll<HTMLElement>(
          ":is(#catalog, #latest-reading) summary[data-book-key]",
        );
        return Array.from(editions).some(
          (edition) =>
            edition
              .getAttribute("aria-label")
              ?.startsWith(`Actions pour ${bookTitle}`) &&
            edition.dataset.bookKey !== previousKey,
        );
      },
      { previousKey, bookTitle },
    );
    await localBook.click();
    const previousExport = localBook.locator("..").getByRole("button", {
      name: "Exporter l’édition précédente",
      exact: true,
    });
    await previousExport.waitFor();
    await previousExport.press("Escape");
  } catch (error) {
    throw new Error(
      `Adoption: ${await reader.locator("#drive-status").textContent()}`,
      { cause: error },
    );
  }

  assert.equal(await localBook.count(), 1);
  await bookOpener(reader, bookTitle).click();
  await (
    await openOutline(reader)
  )
    .getByRole("button", { name: bookTitle, exact: true })
    .click();
  await expectSectionProgress(reader, bookTitle, /^Terminé$/u);
  await reader.getByRole("button", { name: "Passage suivant" }).click();
  await reader
    .locator("#fragment-preview")
    .getByText("Un deuxième passage de test.")
    .waitFor();
  await expectSectionProgress(reader, "Deuxième passage", /^Terminé$/u);
  await reader.getByRole("button", { name: "Passage suivant" }).click();
  await reader
    .locator("#fragment-preview")
    .getByText("Un ajout inédit.")
    .waitFor();
  await expectSectionProgress(reader, "Troisième passage", /^Non commencé$/u);
}

test(
  "Chrome synchronizes its library and offline progression across two profiles",
  { timeout: 60_000 },
  async () => {
    const root = resolve("work/b06-e2e");
    await mkdir(root, { recursive: true });
    const directory = await mkdtemp(join(root, "drive-browser-"));
    try {
      const previous = process.env.VITE_DRIVE_CLIENT_ID;
      process.env.VITE_DRIVE_CLIENT_ID =
        "blacture-synthetic.apps.googleusercontent.com";
      try {
        await build({ build: { outDir: directory }, logLevel: "error" });
      } finally {
        if (previous === undefined) delete process.env.VITE_DRIVE_CLIENT_ID;
        else process.env.VITE_DRIVE_CLIENT_ID = previous;
      }
      const headers = await readFile(join(directory, "_headers"), "utf8");
      const policy = /^ {2}Content-Security-Policy: (.+)$/m.exec(headers)?.[1];
      assert.ok(policy);
      const server = await preview({
        build: { outDir: directory },
        preview: { host: "127.0.0.1", port: 0, strictPort: true },
        plugins: [
          {
            name: "qa-public-headers",
            configurePreviewServer(server) {
              server.middlewares.use((_req, res, next) => {
                res.setHeader("Content-Security-Policy", policy.trim());
                res.setHeader(
                  "Cross-Origin-Opener-Policy",
                  "same-origin-allow-popups",
                );
                next();
              });
            },
          },
        ],
      });
      const browser = await chromium.launch({ channel: "chrome" });
      try {
        const address = server.httpServer.address();
        assert.ok(address && typeof address !== "string");
        const origin = `http://127.0.0.1:${address.port}`;
        const google = googleFixture(origin);
        const first = await browser.newContext({ serviceWorkers: "block" });
        const second = await browser.newContext({ serviceWorkers: "block" });
        await google.attach(first);
        await google.attach(second);
        const a = await first.newPage();
        const b = await second.newPage();
        a.setDefaultTimeout(10_000);
        b.setDefaultTimeout(10_000);
        await Promise.all([a.goto(origin), b.goto(origin)]);
        await chooseImport(a, {
          name: `${bookTitle}.md`,
          mimeType: "text/markdown",
          buffer: Buffer.from(markdown),
        });
        await markSectionRead(a);
        await connect(a, true);
        assert.equal(google.editions(), 1);
        await connect(b);
        await closeSettings(b);
        await second.setOffline(true);
        await markSectionRead(b, true);
        google.expireNextProgressUpload();
        await second.setOffline(false);
        await focus(b);
        await resumePendingProgress(b);
        await closeSettings(a);
        await focus(a);
        await recentBook(a, bookTitle)
          .getByText("Terminé", { exact: true })
          .waitFor();
        assert.equal(google.editions(), 1);
        await adoptRevisedBook(a, b, google);
        await recentBook(a, bookTitle)
          .getByText(/^En cours/u)
          .waitFor();
        await b
          .getByRole("button", { name: "Retour à la bibliothèque" })
          .click();
        const previousProgress = await recentBook(b, bookTitle)
          .locator(".recent-reading-progress")
          .textContent();
        assert.match(previousProgress ?? "", /^En cours · \d+ %$/u);
        const actions = bookActions(b, bookTitle);
        await actions.click();
        const markComplete = actions
          .locator("..")
          .getByRole("button", { name: "Marquer comme lu", exact: true });
        await markComplete.focus();
        await publishUnreadSection(a, google);
        await focus(b);
        await b.waitForFunction((previous) => {
          const status = document.querySelector(
            ".recent-reading-progress",
          )?.textContent;
          return status?.startsWith("En cours") && status !== previous;
        }, previousProgress);
        assert.ok(await markComplete.isVisible());
        assert.equal(
          await markComplete.evaluate(
            (node) => node === document.activeElement,
          ),
          true,
        );
        await markComplete.click();
        await recentBook(b, bookTitle)
          .getByText("Terminé", { exact: true })
          .waitFor();
        await focus(a);
        await recentBook(a, bookTitle)
          .getByText("Terminé", { exact: true })
          .waitFor();
        assert.equal(google.editions(), 2);
      } finally {
        await browser.close();
        await server.close();
      }
    } finally {
      const scratch = await realpath(directory);
      assert.equal(dirname(scratch), await realpath(root));
      assert.ok(basename(scratch).startsWith("drive-browser-"));
      await rm(scratch, { recursive: true, maxRetries: 3 });
    }
  },
);
