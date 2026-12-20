import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { type BrowserContext, type Page, type Route } from "playwright-core";
import { launchChrome } from "./chrome-launch.ts";
import { build, preview } from "vite";
import {
  addBookmarkHere,
  bookmarkRows,
  openBookmarks,
} from "./bookmark-actions.ts";
import {
  bookActions,
  bookOpener,
  chooseBookAction,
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
const readerImage =
  "iVBORw0KGgoAAAANSUhEUgAAAAwAAAAICAIAAABChommAAAAFUlEQVR4nGPQja9FQ89O9KAhhlFFAIjAnJFx1hCGAAAAAElFTkSuQmCC";
const accountId = "synthetic-account";
const consentMock = `window.google={accounts:{oauth2:{initTokenClient(config){
 if(config.scope!=="https://www.googleapis.com/auth/drive.file"||config.include_granted_scopes){
  throw new Error("Unexpected OAuth scope");
 }
 return { requestAccessToken({prompt} = {}) {
  window.driveAuthorizationRequests = (window.driveAuthorizationRequests ?? 0) + 1;
  (window.driveAuthorizationPrompts ??= []).push(prompt);
  if (window.closeNextDriveAuthorization) {
   delete window.closeNextDriveAuthorization;
   config.error_callback({type:"popup_closed"});
   return;
  }
  if (prompt === "none") {
   const failure = sessionStorage.getItem("fixtureDriveAutoFailure");
   if (failure === "popup_failed_to_open") {
    config.error_callback({type:failure});
    return;
   }
   if (failure === "interaction_required") {
    config.callback({error:failure});
    return;
   }
  }
  config.callback({access_token:"fake-browser-token",expires_in:3600,scope:config.scope});
 }};
}}}};`;

type Descriptor = {
  id: string;
  name: string;
  mimeType?: string;
  parents?: string[];
  shared?: boolean;
  appProperties: {
    blacture?: string;
    blactureFolder?: string;
    kind?: string;
    edition?: string;
  };
};

const folderMimeType = "application/vnd.google-apps.folder";

function listedOnDrive(metadata: Descriptor, query: string) {
  const folder = /key='blactureFolder' and value='([^']+)'/u.exec(query)?.[1];
  const parent = /'([A-Za-z0-9_-]+)' in parents/u.exec(query)?.[1];
  const kinds = [...query.matchAll(/key='kind' and value='([^']+)'/gu)].map(
    (match) => match[1],
  );
  const properties = metadata.appProperties;
  const parents = metadata.parents ?? ["root"];
  return (
    (!parent || parents.includes(parent)) &&
    (folder
      ? metadata.mimeType === folderMimeType &&
        properties.blactureFolder === folder
      : properties.blacture === "1" &&
        (kinds.length === 0 || kinds.includes(properties.kind)))
  );
}

function isReadingBatch(metadata: Descriptor, body: Buffer) {
  return (
    metadata.appProperties.kind === "progress" &&
    body.includes('"indexFingerprint":')
  );
}

function googleFixture(origin: string) {
  const files = new Map<string, { metadata: Descriptor; body: Buffer }>();
  const pending = new Map<string, Descriptor>();
  let nextId = 0;
  let expire = false;
  let resourceDownload: Promise<void> | undefined;
  const movedFiles: string[] = [];
  const readingDownloads: { context: BrowserContext; id: string }[] = [];
  const closedTabDownloads: { context: BrowserContext; id: string }[] = [];
  const listQueries: { context: BrowserContext; query: string }[] = [];
  const headers = {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "GET,POST,PUT,PATCH,OPTIONS",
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
    const body = route.request().postDataBuffer();
    assert.ok(body);
    if (expire && isReadingBatch(metadata, body)) {
      expire = false;
      return route.fulfill({ headers, status: 401 });
    }
    assert.equal(range, `bytes 0-${body.length - 1}/${body.length}`);
    files.set(id, { metadata, body });
    pending.delete(id);
    return route.fulfill({ headers, json: describe({ metadata, body }) });
  }

  function trackDownload(
    context: BrowserContext,
    file: { metadata: Descriptor; body: Buffer },
  ) {
    if (isReadingBatch(file.metadata, file.body))
      readingDownloads.push({ context, id: file.metadata.id });
    if (
      file.metadata.appProperties.kind === "progress" &&
      file.body.includes('"opening":') &&
      file.body.includes('"kind":"closed"')
    )
      closedTabDownloads.push({ context, id: file.metadata.id });
  }

  async function respondWithFile(route: Route, url: URL) {
    const id = url.pathname.split("/").at(-1) ?? "";
    const file = files.get(id);
    if (!file) return route.fulfill({ headers, status: 404 });
    if (route.request().method() === "PATCH") {
      assert.equal(file.metadata.appProperties.blacture, "1");
      const parent = url.searchParams.get("addParents");
      assert.ok(
        parent && files.get(parent)?.metadata.mimeType === folderMimeType,
      );
      const previous = file.metadata.parents ?? ["root"];
      assert.equal(url.searchParams.get("removeParents"), previous.join(","));
      file.metadata.parents = [parent];
      movedFiles.push(id);
    }
    if (url.searchParams.get("alt") !== "media")
      return route.fulfill({ headers, json: describe(file) });
    trackDownload(route.request().frame().page().context(), file);
    if (file.metadata.appProperties.kind === "resource") await resourceDownload;
    return route.fulfill({
      headers,
      body: file.body,
      contentType: "application/octet-stream",
    });
  }

  async function folderOrFileList(route: Route, url: URL) {
    if (route.request().method() === "POST") {
      const descriptor = route.request().postDataJSON() as Omit<
        Descriptor,
        "id"
      >;
      assert.equal(descriptor.mimeType, folderMimeType);
      const metadata = {
        ...descriptor,
        id: `synthetic_${++nextId}`,
        parents: descriptor.parents ?? ["root"],
        shared: false,
      };
      files.set(metadata.id, { metadata, body: Buffer.alloc(0) });
      return route.fulfill({ headers, json: metadata });
    }
    const query = url.searchParams.get("q") ?? "";
    listQueries.push({
      context: route.request().frame().page().context(),
      query,
    });
    return route.fulfill({
      headers,
      json: {
        files: [...files.values()]
          .filter(({ metadata }) => listedOnDrive(metadata, query))
          .map(describe),
      },
    });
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
    if (url.pathname === "/drive/v3/files") return folderOrFileList(route, url);
    return respondWithFile(route, url);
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
    downloadedTabClosures: (context: BrowserContext) =>
      new Set(
        closedTabDownloads
          .filter((entry) => entry.context === context)
          .map(({ id }) => id),
      ).size,
    seedOldRootFiles(ids?: readonly string[]) {
      const moved: string[] = [];
      for (const { metadata } of files.values()) {
        if (metadata.appProperties.blacture !== "1") continue;
        if (ids && !ids.includes(metadata.id)) continue;
        metadata.parents = ["root"];
        moved.push(metadata.id);
      }
      return moved;
    },
    seedUnrelatedFile() {
      const metadata: Descriptor = {
        id: "synthetic-unrelated",
        name: "blacture-progress-unrelated",
        parents: ["root"],
        appProperties: {},
      };
      files.set(metadata.id, { metadata, body: Buffer.from("Unrelated") });
      return metadata.id;
    },
    storedFiles: () =>
      [...files.values()].map(({ metadata }) => structuredClone(metadata)),
    movedFiles,
    readingBatchIds: () =>
      [...files.values()]
        .filter(({ metadata, body }) => isReadingBatch(metadata, body))
        .map(({ metadata }) => metadata.id),
    readingDownloads: (context: BrowserContext) =>
      readingDownloads
        .filter((entry) => entry.context === context)
        .map(({ id }) => id),
    listQueries: (context: BrowserContext) =>
      listQueries
        .filter((entry) => entry.context === context)
        .map(({ query }) => query),
    pauseResourceDownloads() {
      let release!: () => void;
      resourceDownload = new Promise<void>((resolve) => {
        release = resolve;
      });
      return () => {
        resourceDownload = undefined;
        release();
      };
    },
    expireNextProgressUpload() {
      expire = true;
    },
    editions() {
      return [...files.values()].filter(
        ({ metadata }) => metadata.appProperties.kind === "edition",
      ).length;
    },
    hasProgressReset() {
      return [...files.values()].some(
        ({ metadata, body }) =>
          metadata.appProperties.kind === "progress" &&
          body.toString("utf8").includes('"kind":"reset"'),
      );
    },
    bookmarkUploads() {
      const published = Array.from(files.values());
      const editionScopes = new Set(
        published
          .filter(({ metadata }) => metadata.appProperties.kind === "edition")
          .map(({ metadata }) => metadata.appProperties.edition),
      );
      return published.filter(({ metadata, body }) => {
        if (metadata.appProperties.kind !== "progress") return false;
        const document = JSON.parse(body.toString("utf8")) as object;
        const snapshot =
          Object.hasOwn(document, "workId") &&
          Object.hasOwn(document, "records");
        if (snapshot) {
          assert.ok(metadata.appProperties.edition);
          assert.ok(!editionScopes.has(metadata.appProperties.edition));
        }
        return snapshot;
      }).length;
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

async function openDriveSettings(page: Page) {
  const settings = await openSettings(page);
  const drive = settings.locator("#drive-panel");
  await drive.waitFor();
  if ((await drive.getAttribute("open")) === null)
    await drive.getByText("Google Drive", { exact: true }).click();
  return drive;
}

async function waitForDriveSync(page: Page) {
  await page
    .locator("#drive-status")
    .getByText(/Bibliothèque et progression synchronisées/u)
    .waitFor({ state: "attached" });
}

async function connect(page: Page, legacy = false) {
  if (legacy) await prepareLegacyBinding(page);
  else await openDriveSettings(page);
  await page
    .getByRole("button", { name: "Connecter Google Drive", exact: true })
    .click();
  await waitForDriveSync(page);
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
  await readingTab(page, "Bibliothèque").click();
}

async function focus(page: Page) {
  await page.bringToFront();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
}

function readingTab(page: Page, name: string) {
  return page
    .getByRole("navigation", { name: "Onglets de lecture" })
    .getByRole("button", { name, exact: true });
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
  await expectSectionProgress(
    page,
    "Deuxième passage",
    /^Non commencé(?:\.|$)/u,
  );
  await readingTab(page, "Bibliothèque").click();
  await focus(page);
  for (
    let attempt = 0;
    attempt < 100 && !google.hasProgressReset();
    attempt++
  ) {
    await new Promise((done) => setTimeout(done, 100));
  }
  assert.ok(
    google.hasProgressReset(),
    "The simulated Drive received the section reset",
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
    .getByText(/Modifications enregistrées.*synchronisation en attente/iu)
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
  await notices
    .locator(".notification-item > h3")
    .filter({ hasText: /^Google Drive$/u })
    .waitFor({ state: "detached" });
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
  await expectSectionProgress(
    reader,
    "Troisième passage",
    /^Non commencé(?:\.|$)/u,
  );
}

async function waitForBookmarkUpload(
  google: ReturnType<typeof googleFixture>,
  before: number,
) {
  for (
    let attempt = 0;
    attempt < 100 && google.bookmarkUploads() <= before;
    attempt++
  ) {
    await new Promise((done) => setTimeout(done, 100));
  }
  assert.ok(
    google.bookmarkUploads() > before,
    "The simulated Drive received the bookmark change",
  );
}

async function checkSyncedBookmarks(
  a: Page,
  b: Page,
  google: ReturnType<typeof googleFixture>,
) {
  const excerpt = "Un ajout inédit.";
  const editions = google.editions();
  await focus(b);
  await bookOpener(b, bookTitle).click();
  await (
    await openOutline(b)
  )
    .getByRole("button", { name: "Troisième passage", exact: true })
    .click();
  await b
    .locator("#fragment-preview")
    .getByText(excerpt, { exact: true })
    .waitFor();
  await b.context().setOffline(true);
  await b.waitForFunction(() => !navigator.onLine);
  const beforeAdding = google.bookmarkUploads();
  const originalBookmark = await addBookmarkHere(b, excerpt);
  assert.equal(google.bookmarkUploads(), beforeAdding);
  await b.context().setOffline(false);
  await focus(b);
  await waitForBookmarkUpload(google, beforeAdding);

  await focus(a);
  await bookOpener(a, bookTitle).click();
  await openBookmarks(a);
  const receivedBookmark = bookmarkRows(a).filter({ hasText: excerpt });
  await receivedBookmark.waitFor();
  await a.context().setOffline(true);
  await a.waitForFunction(() => !navigator.onLine);
  const beforeRemoving = google.bookmarkUploads();
  await receivedBookmark
    .getByRole("button", { name: /^Supprimer le signet/u })
    .click();
  await receivedBookmark.waitFor({ state: "detached" });
  assert.equal(google.bookmarkUploads(), beforeRemoving);
  await a.context().setOffline(false);
  await focus(a);
  await waitForBookmarkUpload(google, beforeRemoving);

  await focus(b);
  await originalBookmark.waitFor({ state: "detached" });
  await b.reload();
  await b.locator("#fragment-preview p").first().waitFor();
  const reloadedPanel = await openBookmarks(b);
  await reloadedPanel
    .getByRole("button", { name: "Ajouter un signet ici", exact: true })
    .and(reloadedPanel.locator("button:enabled"))
    .waitFor();
  assert.equal(await bookmarkRows(b).count(), 0);
  assert.equal(google.editions(), editions);
}

async function withDriveFixture(
  scenario: (
    browser: Awaited<ReturnType<typeof launchChrome>>,
    origin: string,
    google: ReturnType<typeof googleFixture>,
  ) => Promise<void>,
) {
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
    const browser = await launchChrome();
    try {
      const address = server.httpServer.address();
      assert.ok(address && typeof address !== "string");
      const origin = `http://127.0.0.1:${address.port}`;
      const google = googleFixture(origin);
      await scenario(browser, origin, google);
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
}

async function readerLayout(page: Page) {
  return page.evaluate(async () => {
    await new Promise<void>((done) => {
      requestAnimationFrame(() => requestAnimationFrame(() => done()));
    });
    const toolbar = document.getElementById("reader-toolbar")!;
    return {
      headerHeight: document.getElementById("site-header")!.offsetHeight,
      toolbarRight: toolbar.getBoundingClientRect().right,
      skimLeft: document.getElementById("reader-skim")!.getBoundingClientRect()
        .left,
      passageTop: document
        .querySelector("#fragment-preview p:nth-of-type(16)")!
        .getBoundingClientRect().top,
      scrollY: window.scrollY,
    };
  });
}

test("Chrome keeps the reading position and toolbar still during background Drive checks", async (t) => {
  await withDriveFixture(async (browser, origin, google) => {
    for (const width of [320, 1120]) {
      await t.test(`viewport ${width}px`, async (t) => {
        const context = await browser.newContext({
          viewport: { width, height: 640 },
          hasTouch: width === 320,
          isMobile: width === 320,
          serviceWorkers: "block",
        });
        t.after(() => context.close());
        await google.attach(context);
        const page = await context.newPage();
        page.setDefaultTimeout(10_000);
        await page.goto(origin);
        const title = `Carnet de lecture ${width}`;
        const text = "Le sentier continue au bord de la rivière.\n\n".repeat(
          32,
        );
        await chooseImport(page, {
          name: `${title}.md`,
          mimeType: "text/markdown",
          buffer: Buffer.from(`# ${title}\n\n${text}`),
        });
        await bookOpener(page, title).waitFor();
        await connect(page);
        await closeSettings(page);
        await bookOpener(page, title).click();
        const passage = page.locator("#fragment-preview p:nth-of-type(16)");
        await passage.scrollIntoViewIfNeeded();
        const activity = page.locator("#drive-sync-activity");
        const indicator = page.locator("#drive-sync-indicator svg");
        await page.waitForFunction(
          () => !document.getElementById("drive-sync-activity")?.textContent,
        );

        const idle = await readerLayout(page);
        assert.ok(idle.scrollY > 0);
        let release!: () => void;
        const reply = new Promise<void>((resolve) => {
          release = resolve;
        });
        await page.route(
          "https://www.googleapis.com/drive/v3/files?*",
          async (route) => {
            await reply;
            await route.fallback();
          },
        );
        try {
          await focus(page);
          await activity
            .getByText("Synchronisation en cours", { exact: true })
            .waitFor({ state: "attached" });
          assert.deepEqual(await readerLayout(page), idle);
          await indicator.waitFor();
          const icon = await indicator.boundingBox();
          const tabBar = await page.locator(".site-tab-bar").boundingBox();
          assert.ok(icon && tabBar);
          assert.ok(
            icon.y >= tabBar.y &&
              icon.y + icon.height <= tabBar.y + tabBar.height,
          );
        } finally {
          release();
        }
        await page.waitForFunction(
          () => !document.getElementById("drive-sync-activity")?.textContent,
        );
        assert.equal(await indicator.isVisible(), false);
        assert.deepEqual(await readerLayout(page), idle);
      });
    }
  });
});

test("Chrome starts a manual sync and shows each book before the remaining downloads finish", async () => {
  await withDriveFixture(async (browser, origin, google) => {
    const [receiver, publisher] = await Promise.all([
      browser.newContext({
        viewport: { width: 320, height: 640 },
        serviceWorkers: "block",
      }),
      browser.newContext({ serviceWorkers: "block" }),
    ]);
    await google.attach(receiver);
    await google.attach(publisher);
    const receiving = await receiver.newPage();
    const publishing = await publisher.newPage();
    receiving.setDefaultTimeout(10_000);
    publishing.setDefaultTimeout(10_000);
    await receiving.goto(origin);
    await connect(receiving);
    const drive = await openDriveSettings(receiving);
    await receiving.clock.install();
    await receiving.clock.pauseAt(new Date(Date.now() + 500));

    const first = "Bergerie synthétique";
    const second = "Galerie synthétique";
    await publishing.goto(origin);
    for (const [title, body] of [
      [first, "Un premier texte à recevoir."],
      [second, `![Image synthétique](data:image/png;base64,${readerImage})`],
    ] as const) {
      await chooseImport(publishing, {
        name: `${title}.md`,
        mimeType: "text/markdown",
        buffer: Buffer.from(`# ${title}\n\n${body}`),
      });
      await bookOpener(publishing, title).waitFor();
    }
    await connect(publishing);
    assert.equal(google.editions(), 2);

    const release = google.pauseResourceDownloads();
    try {
      await receiving.bringToFront();
      const syncNow = drive.getByRole("button", {
        name: "Synchroniser maintenant",
      });
      await syncNow.waitFor({ timeout: 2_000 });
      assert.equal(await syncNow.isEnabled(), true);
      await syncNow.evaluate((button: HTMLButtonElement) => {
        button.focus();
        button.click();
      });
      await receiving.clock.resume();
      await drive
        .locator("#drive-status")
        .getByText(/récupération de l’ouvrage/iu)
        .waitFor();
      assert.equal(await syncNow.isDisabled(), true);
      assert.equal(
        await syncNow.evaluate((button) => button === document.activeElement),
        true,
      );
      await closeSettings(receiving);
      const activity = receiving.locator("#drive-sync-activity");
      await activity
        .getByText(/récupération de l’ouvrage/iu)
        .waitFor({ state: "attached" });
      await receiving
        .locator("#drive-sync-indicator .drive-sync-download")
        .waitFor();
      assert.equal(
        await receiving
          .locator("#notification-list")
          .getByText(/synchronisation en cours|récupération de l’ouvrage/iu)
          .count(),
        0,
      );
      await bookOpener(receiving, first).waitFor();
      assert.equal(await bookOpener(receiving, second).isVisible(), false);
      assert.equal(
        await receiving.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
    } finally {
      release();
    }
    await bookOpener(receiving, second).waitFor();
    await receiving
      .locator("#drive-sync-indicator svg")
      .waitFor({ state: "hidden" });
    const settings = await openDriveSettings(receiving);
    await settings
      .getByRole("button", { name: "Synchroniser maintenant" })
      .and(settings.locator('button:enabled:not([aria-disabled="true"])'))
      .waitFor();
  });
});

async function connectedReaderPair(
  browser: Awaited<ReturnType<typeof launchChrome>>,
  origin: string,
  google: ReturnType<typeof googleFixture>,
) {
  const first = await browser.newContext({ serviceWorkers: "block" });
  const second = await browser.newContext({ serviceWorkers: "block" });
  await Promise.all([google.attach(first), google.attach(second)]);
  const a = await first.newPage();
  const b = await second.newPage();
  a.setDefaultTimeout(10_000);
  b.setDefaultTimeout(10_000);
  await a.goto(origin);
  await chooseImport(a, {
    name: `${bookTitle}.md`,
    mimeType: "text/markdown",
    buffer: Buffer.from(
      `${markdown}\n\n![Image synthétique](data:image/png;base64,${readerImage})`,
    ),
  });
  await markSectionRead(a);
  await connect(a);
  return { a, b, first, second };
}

test("Chrome organizes existing Drive files only after confirmation and preserves the library on another profile", async () => {
  await withDriveFixture(async (browser, origin, google) => {
    const { a, b, second } = await connectedReaderPair(browser, origin, google);
    const settings = await openDriveSettings(a);
    const organize = settings.getByRole("button", {
      name: "Ranger les fichiers existants",
      exact: true,
    });
    assert.equal(await organize.isVisible(), false);
    await closeSettings(a);
    const beforeRanging = new Map(
      google.storedFiles().map((file) => [file.id, file.parents]),
    );
    const oldIds = google.seedOldRootFiles();
    const unrelatedId = google.seedUnrelatedFile();
    await openDriveSettings(a);
    await organize.waitFor({ state: "visible" });
    assert.deepEqual(google.movedFiles, []);
    const dismissed = a.waitForEvent("dialog").then(async (dialog) => {
      assert.equal(dialog.type(), "confirm");
      await dialog.dismiss();
    });
    await Promise.all([dismissed, organize.click()]);
    assert.deepEqual(google.movedFiles, []);

    const accepted = a.waitForEvent("dialog").then((dialog) => dialog.accept());
    await Promise.all([accepted, organize.click()]);
    await settings.getByText(/fichiers Blacture déplacés/iu).waitFor();
    await organize.waitFor({ state: "hidden" });
    const files = google.storedFiles();
    const root = files.filter(
      ({ appProperties }) => appProperties.blactureFolder === "library",
    );
    const progress = files.filter(
      ({ appProperties }) => appProperties.blactureFolder === "progress",
    );
    const appFiles = files.filter(
      ({ appProperties }) => appProperties.blacture === "1",
    );
    assert.ok(
      appFiles.some(({ appProperties }) => appProperties.kind === "resource"),
    );
    assert.ok(
      appFiles.some(({ appProperties }) => appProperties.kind === "edition"),
    );
    assert.ok(
      appFiles.some(({ appProperties }) => appProperties.kind === "progress"),
    );
    assert.equal(root.length, 1);
    assert.equal(progress.length, 1);
    assert.deepEqual(root[0]!.parents, ["root"]);
    assert.deepEqual(progress[0]!.parents, [root[0]!.id]);
    assert.deepEqual([...google.movedFiles].sort(), [...oldIds].sort());
    for (const id of oldIds) {
      const file = files.find((item) => item.id === id);
      assert.ok(file);
      assert.deepEqual(file.parents, [
        file.appProperties.kind === "progress" ? progress[0]!.id : root[0]!.id,
      ]);
      assert.deepEqual(file.parents, beforeRanging.get(id));
    }
    assert.deepEqual(files.find(({ id }) => id === unrelatedId)?.parents, [
      "root",
    ]);

    await b.goto(origin);
    await connect(b);
    const otherSettings = await openDriveSettings(b);
    assert.equal(
      await otherSettings
        .getByRole("button", {
          name: "Ranger les fichiers existants",
        })
        .isVisible(),
      false,
    );
    await closeSettings(b);
    await bookOpener(b, bookTitle).click();
    await openOutline(b);
    await expectSectionProgress(b, bookTitle, /^Terminé$/u);
    await second.setOffline(true);
    await b.waitForFunction(() => !navigator.onLine);
    await expectSectionProgress(
      b,
      "Deuxième passage",
      /^Non commencé(?:\.|$)/u,
    );
    await markInOutline(b, "Deuxième passage");
    await readingTab(b, "Bibliothèque").click();
    const previousBatches = new Set(google.readingBatchIds());
    await second.setOffline(false);
    await waitForDriveSync(b);
    const created = google
      .readingBatchIds()
      .filter((id) => !previousBatches.has(id));
    assert.equal(created.length, 1);
    const after = google.storedFiles();
    assert.deepEqual(after.find(({ id }) => id === created[0])?.parents, [
      progress[0]!.id,
    ]);
    assert.deepEqual(
      after
        .filter(({ appProperties }) => appProperties.blactureFolder)
        .map(({ id }) => id),
      [root[0]!.id, progress[0]!.id],
    );
  });
});

test("Chrome reconnects without downloading unchanged reading batches or listing image resources", async () => {
  await withDriveFixture(async (browser, origin, google) => {
    const { a, b, first, second } = await connectedReaderPair(
      browser,
      origin,
      google,
    );
    await b.goto(origin);
    await connect(b);
    assert.ok(google.readingBatchIds().length > 0);
    await b.reload();
    const resume = await waitForResumeAction(b);
    const priorDownloads = google.readingDownloads(second).length;
    const priorQueries = google.listQueries(second).length;
    await resume.click();
    await waitForDriveSync(b);
    assert.deepEqual(google.readingDownloads(second).slice(priorDownloads), []);
    const queries = google
      .listQueries(second)
      .slice(priorQueries)
      .filter(
        (query) =>
          query.includes("key='blacture'") &&
          !query.includes("'root' in parents"),
      );
    assert.ok(queries.length > 0);
    for (const query of queries) {
      assert.match(query, /key='kind' and value='(?:edition|progress)'/u);
      assert.doesNotMatch(query, /key='kind' and value='resource'/u);
    }

    const oldBatches = new Set(google.readingBatchIds());
    await focus(a);
    await first.setOffline(true);
    await a.waitForFunction(() => !navigator.onLine);
    await markSectionRead(a, true);
    await first.setOffline(false);
    await waitForDriveSync(a);
    const newBatches = google
      .readingBatchIds()
      .filter((id) => !oldBatches.has(id));
    assert.equal(newBatches.length, 1);
    assert.deepEqual(google.seedOldRootFiles(newBatches), newBatches);

    const beforeNewBatch = google.readingDownloads(second).length;
    await closeSettings(b);
    await focus(b);
    await recentBook(b, bookTitle)
      .getByText("Terminé", { exact: true })
      .waitFor();
    assert.deepEqual(
      google.readingDownloads(second).slice(beforeNewBatch),
      newBatches,
    );
  });
});

test(
  "Chrome synchronizes its library, offline progression and bookmark deletions across two profiles",
  { timeout: 60_000 },
  async () => {
    await withDriveFixture(async (browser, origin, google) => {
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
      await readingTab(b, "Bibliothèque").click();
      const previousProgress = await recentBook(b, bookTitle)
        .locator(".recent-reading-progress")
        .textContent();
      assert.match(previousProgress ?? "", /^En cours · \d+ % · <1min$/u);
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
      // Check focus in one DOM query, as another sync can replace the menu
      // between resolving a locator and evaluating its element handle.
      assert.equal(await markComplete.and(b.locator(":focus")).count(), 1);
      await markComplete.click();
      await recentBook(b, bookTitle)
        .getByText("Terminé", { exact: true })
        .waitFor();
      await focus(a);
      await recentBook(a, bookTitle)
        .getByText("Terminé", { exact: true })
        .waitFor();
      assert.equal(google.editions(), 2);
      await checkSyncedBookmarks(a, b, google);
    });
  },
);

async function authorizationPrompts(page: Page): Promise<string[]> {
  return page.evaluate(
    () =>
      (Reflect.get(window, "driveAuthorizationPrompts") as
        string[] | undefined) ?? [],
  );
}

async function waitForResumeAction(page: Page) {
  const settings = await openDriveSettings(page);
  const button = settings.getByRole("button", {
    name: /^Reprendre .*Google Drive/u,
  });
  await button.and(settings.locator("button:enabled")).waitFor();
  return button;
}

async function autoReconnectCheckbox(page: Page) {
  return (await openDriveSettings(page)).getByRole("checkbox", {
    name: /reconnexion.*ouverture/iu,
  });
}

async function saveAutoReconnect(page: Page, enabled: boolean) {
  const checkbox = await autoReconnectCheckbox(page);
  await checkbox.setChecked(enabled);
  await checkbox.and(page.locator("input:enabled")).waitFor();
}

async function assertManualRecoveryAfterAutoFailure(
  page: Page,
  failure: string,
) {
  await page.evaluate(
    (value) => sessionStorage.setItem("fixtureDriveAutoFailure", value),
    failure,
  );
  await page.reload();
  const manual = await waitForResumeAction(page);
  await page.waitForFunction(() =>
    (
      Reflect.get(window, "driveAuthorizationPrompts") as string[] | undefined
    )?.includes("none"),
  );
  await focus(page);
  await focus(page);
  assert.deepEqual(await authorizationPrompts(page), ["none"]);
  assert.equal(await (await autoReconnectCheckbox(page)).isChecked(), true);
  await manual.click();
  await waitForDriveSync(page);
  const prompts = await authorizationPrompts(page);
  assert.equal(prompts.length, 2);
  assert.notEqual(prompts[1], "none");
}

test(
  "Chrome attempts Google Drive reconnection only after the stored opt-in, with manual recovery",
  { timeout: 60_000 },
  async () => {
    await withDriveFixture(async (browser, origin, google) => {
      const context = await browser.newContext({ serviceWorkers: "block" });
      await google.attach(context);
      const page = await context.newPage();
      page.setDefaultTimeout(10_000);
      await page.goto(origin);
      await page.waitForLoadState("networkidle");
      assert.equal(
        await page.evaluate(() => Reflect.has(window, "google")),
        false,
      );
      const settings = await openSettings(page);
      const panel = settings.locator("#drive-panel");
      await panel.waitFor();
      assert.equal(
        await panel.evaluate((element: HTMLDetailsElement) => element.open),
        true,
      );
      await panel.locator("summary").click();
      await closeSettings(page);
      await openSettings(page);
      assert.equal(
        await panel.evaluate((element: HTMLDetailsElement) => element.open),
        false,
      );
      const initial = await openDriveSettings(page);
      await initial
        .getByRole("button", { name: "Connecter Google Drive", exact: true })
        .and(initial.locator("button:enabled"))
        .waitFor();
      assert.deepEqual(await authorizationPrompts(page), []);
      assert.equal(
        await (await autoReconnectCheckbox(page)).isVisible(),
        false,
      );

      await connect(page);
      const checkbox = await autoReconnectCheckbox(page);
      await checkbox.waitFor();
      assert.equal(await checkbox.isChecked(), false);
      const explanation = await checkbox.evaluate((input) => {
        const ids =
          input.getAttribute("aria-describedby")?.trim().split(/\s+/u) ?? [];
        return ids
          .map((id) => document.getElementById(id)?.textContent ?? "")
          .join(" ");
      });
      assert.match(explanation, /en cochant|vous choisissez/iu);
      assert.match(explanation, /Google/u);
      assert.match(explanation, /geste|clic|action/iu);
      assert.match(explanation, /Reprendre/iu);

      await page.reload();
      await waitForResumeAction(page);
      assert.deepEqual(await authorizationPrompts(page), []);
      await saveAutoReconnect(page, true);
      assert.deepEqual(await authorizationPrompts(page), []);
      await closeSettings(page);
      await chooseImport(page, {
        name: `${bookTitle}.md`,
        mimeType: "text/markdown",
        buffer: Buffer.from(markdown),
      });
      await bookOpener(page, bookTitle).waitFor();
      assert.equal(google.editions(), 0);

      await page.reload();
      await waitForDriveSync(page);
      assert.deepEqual(await authorizationPrompts(page), ["none"]);
      assert.equal(google.editions(), 1);
      assert.equal(await (await autoReconnectCheckbox(page)).isChecked(), true);

      for (const failure of ["popup_failed_to_open", "interaction_required"])
        await assertManualRecoveryAfterAutoFailure(page, failure);

      await saveAutoReconnect(page, false);
      await page.reload();
      await waitForResumeAction(page);
      assert.deepEqual(await authorizationPrompts(page), []);
      assert.equal(
        await (await autoReconnectCheckbox(page)).isChecked(),
        false,
      );

      await saveAutoReconnect(page, true);
      const drive = await openDriveSettings(page);
      await drive
        .getByRole("button", { name: "Déconnecter Google Drive", exact: true })
        .click();
      await drive
        .getByRole("button", { name: "Connecter Google Drive", exact: true })
        .waitFor();
      await page.reload();
      await connect(page);
      assert.equal(
        await (await autoReconnectCheckbox(page)).isChecked(),
        false,
      );
      assert.ok(
        (await authorizationPrompts(page)).every((prompt) => prompt !== "none"),
      );
      assert.equal(google.editions(), 1);
    });
  },
);

async function openAndReturn(page: Page, title: string) {
  await focus(page);
  await bookOpener(page, title).click();
  await page
    .locator("#reader-title")
    .getByText(title, { exact: true })
    .waitFor();
  await page.locator("#fragment-preview p").first().waitFor();
  await readingTab(page, "Bibliothèque").click();
  await recentBook(page, title).waitFor();
}

async function shareConsultation(page: Page, title: string) {
  await openAndReturn(page, title);
  await synchronizeNow(page);
}

async function synchronizeNow(page: Page) {
  const drive = await openDriveSettings(page);
  await drive.getByRole("button", { name: "Synchroniser maintenant" }).click();
  await waitForDriveSync(page);
  await closeSettings(page);
}

async function waitForTabClosure(
  page: Page,
  google: ReturnType<typeof googleFixture>,
  count: number,
) {
  const context = page.context();
  for (
    let attempt = 0;
    attempt < 100 && google.downloadedTabClosures(context) < count;
    attempt++
  ) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.ok(
    google.downloadedTabClosures(context) >= count,
    "The active reader downloaded the tab closure after reconnecting",
  );
  await page.waitForFunction(
    () => !document.getElementById("drive-sync-activity")?.textContent,
  );
}

test(
  "Chrome with synthetic Drive shares reading tabs, defers passive closure and preserves newer reading after a delayed closure",
  { timeout: 60_000 },
  async () => {
    await withDriveFixture(async (browser, origin, google) => {
      const { a, b, second } = await connectedReaderPair(
        browser,
        origin,
        google,
      );
      const primary = "Balade le long de la rivière";
      const other = "Sentier des crêtes";
      const paragraph = "Les bouleaux bordent le chemin vers le nord. ".repeat(
        110,
      );
      const positionMarker = "Repère central du sentier de la rivière.";

      await closeSettings(a);
      for (const title of [primary, other]) {
        await chooseImport(a, {
          name: `${title}.md`,
          mimeType: "text/markdown",
          buffer: Buffer.from(
            `# Une randonnée\n\nCette randonnée est extraite de « ${title} ». ${paragraph}\n\n${title === primary ? positionMarker : "Un point de vue sur les crêtes."} ${paragraph}\n\n${paragraph}`,
          ),
        });
        await bookOpener(a, title).waitFor();
      }

      await bookOpener(a, primary).click();
      await a
        .locator("#fragment-preview p")
        .filter({ hasText: positionMarker })
        .evaluate((node) => {
          const header = document.querySelector("#site-header")!;
          window.scrollBy({
            top:
              node.getBoundingClientRect().top -
              header.getBoundingClientRect().bottom +
              129,
            behavior: "instant",
          });
        });
      const readGeometry = (node: Element) => {
        const header = document.querySelector("#site-header")!;
        return {
          gap:
            node.getBoundingClientRect().top -
            header.getBoundingClientRect().bottom,
          height: node.getBoundingClientRect().height,
          scrollY,
          width: innerWidth,
        };
      };
      const source = await a
        .locator("#fragment-preview p")
        .filter({ hasText: positionMarker })
        .evaluate(readGeometry);
      assert.ok(source.gap < -100 && source.gap > -150, JSON.stringify(source));
      await readingTab(a, "Bibliothèque").click();
      await bookOpener(a, other).click();
      await readingTab(a, "Bibliothèque").click();
      await synchronizeNow(a);

      await b.goto(origin);
      await focus(b);
      await connect(b);
      await closeSettings(b);
      await b.locator("#library").waitFor();
      await readingTab(b, other).waitFor();
      await readingTab(b, primary).click();
      const marker = b
        .locator("#fragment-preview p")
        .filter({ hasText: positionMarker });
      const anchor = await marker.elementHandle();
      assert.ok(anchor);
      await b.waitForFunction(
        ({ node, gap }) => {
          const header = document.querySelector("#site-header")!;
          return (
            Math.abs(
              node.getBoundingClientRect().top -
                header.getBoundingClientRect().bottom -
                gap,
            ) <= 3
          );
        },
        { node: anchor, gap: source.gap },
      );
      await second.setOffline(true);
      await focus(a);
      await readingTab(a, `Fermer l’onglet ${primary}`).click();
      await synchronizeNow(a);

      await second.setOffline(false);
      await focus(b);
      await waitForTabClosure(b, google, 1);
      await b.locator("#reader-title").filter({ hasText: primary }).waitFor();
      assert.ok(await readingTab(b, primary).isVisible());
      const receiving = await anchor.evaluate(readGeometry);
      assert.ok(
        Math.abs(receiving.gap - source.gap) <= 3,
        JSON.stringify(receiving),
      );
      await anchor.dispose();
      await readingTab(b, other).click();
      await readingTab(b, primary).waitFor({ state: "detached" });
      await b.locator("#reader-title").filter({ hasText: other }).waitFor();

      await focus(a);
      await openAndReturn(a, primary);
      await synchronizeNow(a);
      await focus(b);
      await readingTab(b, primary).waitFor();
      await b.locator("#reader-title").filter({ hasText: other }).waitFor();
      await readingTab(b, primary).click();
      await marker.waitFor();
      await b.locator("#reader-title").filter({ hasText: primary }).waitFor();
      await second.setOffline(true);
      await focus(a);
      await readingTab(a, `Fermer l’onglet ${primary}`).click();
      await synchronizeNow(a);
      await focus(b);
      const beforeWheel = await b.evaluate(() => scrollY);
      await b.mouse.move(640, 450);
      assert.equal(
        await b.evaluate(
          () => document.elementFromPoint(640, 450)?.closest("#reader")?.id,
        ),
        "reader",
        "The wheel points into the active book",
      );
      await b.mouse.wheel(0, 164);
      await b.waitForFunction((y) => scrollY >= y + 100, beforeWheel);
      const afterWheel = await marker.evaluate(readGeometry);
      await second.setOffline(false);
      await waitForTabClosure(b, google, 2);
      assert.ok(
        Math.abs((await marker.evaluate(readGeometry)).gap - afterWheel.gap) <=
          3,
      );
      await readingTab(b, other).click();
      await b.locator("#reader-title").filter({ hasText: other }).waitFor();
      await readingTab(b, primary).waitFor();
      await readingTab(b, "Bibliothèque").click();
      await synchronizeNow(b);
      await focus(a);
      await readingTab(a, primary).waitFor();
      await a.locator("#library").waitFor();
    });
  },
);

test(
  "Chrome shares the last consulted book and an offline deletion survives stale reading and reloads",
  { timeout: 60_000 },
  async () => {
    await withDriveFixture(async (browser, origin, google) => {
      const keptTitle = "Un autre carnet Drive";
      const first = await browser.newContext({ serviceWorkers: "block" });
      const second = await browser.newContext({ serviceWorkers: "block" });
      await Promise.all([google.attach(first), google.attach(second)]);
      const a = await first.newPage();
      const b = await second.newPage();
      a.setDefaultTimeout(10_000);
      b.setDefaultTimeout(10_000);
      await Promise.all([a.goto(origin), b.goto(origin)]);
      await focus(a);
      await chooseImport(a, {
        name: `${bookTitle}.md`,
        mimeType: "text/markdown",
        buffer: Buffer.from(markdown),
      });
      await bookOpener(a, bookTitle).waitFor();
      await chooseImport(a, {
        name: `${keptTitle}.md`,
        mimeType: "text/markdown",
        buffer: Buffer.from(`# ${keptTitle}\n\nUne autre lecture.`),
      });
      await bookOpener(a, keptTitle).waitFor();
      await openAndReturn(a, bookTitle);
      await connect(a);
      await closeSettings(a);

      await focus(b);
      await connect(b);
      await closeSettings(b);
      await shareConsultation(b, keptTitle);
      await focus(a);
      await recentBook(a, keptTitle).waitFor();

      await shareConsultation(a, bookTitle);
      await focus(b);
      await recentBook(b, bookTitle).waitFor();
      assert.equal(await recentBook(b, keptTitle).count(), 0);

      await bookOpener(b, bookTitle).click();
      await b.locator("#fragment-preview p").first().waitFor();
      const anotherWindow = await first.newPage();
      await anotherWindow.goto(origin);
      await bookOpener(anotherWindow, bookTitle).click();
      await anotherWindow.locator("#fragment-preview p").first().waitFor();
      await Promise.all([first.setOffline(true), second.setOffline(true)]);
      await Promise.all([
        a.waitForFunction(() => !navigator.onLine),
        b.waitForFunction(() => !navigator.onLine),
      ]);
      await focus(a);
      const [confirmed] = await Promise.all([
        a.waitForEvent("dialog").then(async (dialog) => {
          const confirmation = {
            type: dialog.type(),
            message: dialog.message(),
          };
          await dialog.accept();
          return confirmation;
        }),
        chooseBookAction(a, bookTitle, "Supprimer sur tous mes appareils"),
      ]);
      assert.equal(confirmed.type, "confirm");
      assert.ok(confirmed.message.includes(bookTitle));
      await bookOpener(a, bookTitle).waitFor({ state: "detached" });
      await recentBook(a, keptTitle).waitFor();
      await anotherWindow.locator("#library").waitFor();
      await bookOpener(anotherWindow, bookTitle).waitFor({ state: "detached" });
      await anotherWindow.close();

      await focus(b);
      await openOutline(b);
      await markInOutline(b, bookTitle);
      await expectSectionProgress(b, bookTitle, /^Terminé$/u);

      await first.setOffline(false);
      await focus(a);
      await waitForDriveSync(a);
      await second.setOffline(false);
      await focus(b);
      await b.locator("#library").waitFor();
      await bookOpener(b, bookTitle).waitFor({ state: "detached" });
      await recentBook(b, keptTitle).waitFor();
      await waitForDriveSync(b);

      for (const page of [a, b]) {
        await focus(page);
        await page.reload();
        await recentBook(page, keptTitle).waitFor();
        assert.equal(await bookOpener(page, bookTitle).count(), 0);
        await (await waitForResumeAction(page)).click();
        await waitForDriveSync(page);
        await closeSettings(page);
        assert.equal(await bookOpener(page, bookTitle).count(), 0);
        await recentBook(page, keptTitle).waitFor();
      }

      const newProfile = await browser.newContext({ serviceWorkers: "block" });
      await google.attach(newProfile);
      const newDevice = await newProfile.newPage();
      newDevice.setDefaultTimeout(10_000);
      await newDevice.goto(origin);
      await focus(newDevice);
      await connect(newDevice);
      await closeSettings(newDevice);
      await recentBook(newDevice, keptTitle).waitFor();
      assert.equal(await bookOpener(newDevice, bookTitle).count(), 0);
    });
  },
);
