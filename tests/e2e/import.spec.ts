import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Browser, Page } from "playwright-core";
import { launchChrome } from "./chrome-launch.ts";
import { preview, type PreviewServer } from "vite";
import {
  bookActions,
  bookOpener,
  chooseImport,
  chooseImportAction,
  chooseReplacement,
  importChoice,
  recentBook,
} from "./library-actions.ts";
import { openOutline } from "./reader-actions.ts";

const png =
  "iVBORw0KGgoAAAANSUhEUgAAAAwAAAAICAIAAABChommAAAAFUlEQVR4nGPQja9FQ89O9KAhhlFFAIjAnJFx1hCGAAAAAElFTkSuQmCC";
const validBook = [
  "# Jardin synthétique {#jardin}",
  "Une promenade imaginaire. 道、山、水.",
  `![Croquis synthétique](data:image/png;base64,${png})`,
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

async function loadImportPage(page: Page): Promise<void> {
  page.setDefaultTimeout(10_000);
  await page.goto(origin);
  await page.getByRole("button", { name: "Importer", exact: true }).waitFor();
}

async function selectMarkdown(
  page: Page,
  title: string,
  buffer: Buffer,
): Promise<void> {
  await chooseImport(page, {
    name: `${title}.md`,
    mimeType: "text/markdown",
    buffer,
  });
}

function catalogBook(page: Page, title: string) {
  return page
    .locator("#catalog")
    .getByRole("button", { name: title, exact: true });
}

async function importSyntheticGarden(page: Page): Promise<void> {
  await selectMarkdown(page, "Jardin synthétique", Buffer.from(validBook));
  try {
    await catalogBook(page, "Jardin synthétique").waitFor();
  } catch (error) {
    const state = await page.locator("#import-status").textContent();
    const diagnostics = await page.locator("#import-diagnostics").textContent();
    throw new Error(`Import state: ${state ?? ""} ${diagnostics ?? ""}`, {
      cause: error,
    });
  }
}

async function expectImportMessage(page: Page, pattern: RegExp): Promise<void> {
  await page.waitForFunction(
    ({ source, flags }) =>
      new RegExp(source, flags).test(
        document.querySelector("#import-status")?.textContent ?? "",
      ),
    { source: pattern.source, flags: pattern.flags },
  );
}

async function expectGardenFragment(page: Page): Promise<void> {
  await catalogBook(page, "Jardin synthétique").click();
  const proof = page.locator("#fragment-preview");
  await proof
    .getByText("Une promenade imaginaire. 道、山、水.", { exact: true })
    .waitFor();
  const image = proof.getByRole("img", { name: "Croquis synthétique" });
  await image.waitFor();
  const imageLoaded = await image.evaluate(async (element) => {
    const raster = element as HTMLImageElement;
    await raster.decode();
    return raster.naturalWidth > 0 && raster.naturalHeight > 0;
  });
  assert.equal(imageLoaded, true);
}

async function bookMenuLayout(page: Page, title: string) {
  const actions = page.getByLabel(`Actions pour ${title}`, { exact: true });
  await actions.click();
  assert.equal(
    await actions
      .locator("..")
      .getByRole("button", { name: "Remplacer l’édition", includeHidden: true })
      .count(),
    0,
  );
  const exportBackup = actions.locator("..").getByRole("button", {
    name: "Exporter la sauvegarde",
    exact: true,
  });
  const layout = await exportBackup.evaluate((button) => {
    const label = document.createRange();
    label.selectNodeContents(button);
    const bounds = button.getBoundingClientRect();
    const viewport = document.documentElement.clientWidth;
    const actions = button.closest(".catalog-actions")!;
    const title = actions
      .closest("li")!
      .querySelector(".catalog-entry button")!;
    const surface = getComputedStyle(button.parentElement!).backgroundColor;
    return {
      singleLine: label.getClientRects().length === 1,
      insideViewport: bounds.left >= 0 && bounds.right <= viewport,
      noHorizontalOverflow: document.documentElement.scrollWidth <= viewport,
      distinctSurface:
        surface !== "rgba(0, 0, 0, 0)" &&
        surface !== getComputedStyle(title).backgroundColor,
      flatAction: getComputedStyle(button).borderTopWidth === "0px",
    };
  });
  await exportBackup.press("Escape");
  await exportBackup.waitFor({ state: "hidden" });
  assert.equal(
    await actions.evaluate((menu) => menu === document.activeElement),
    true,
  );
  await actions.press("Enter");
  await exportBackup.waitFor();
  await actions.press("Shift+Tab");
  await exportBackup.waitFor({ state: "hidden" });
  return layout;
}

test("Chrome fits catalog actions in one desktop row and keeps the book menu and edition choices readable", async (t) => {
  const context = await browser.newContext({
    viewport: { width: 1024, height: 780 },
  });
  t.after(() => context.close());
  const page = await context.newPage();
  const title = "Carnet synthétique des chemins de la forêt et du ruisseau";
  const source =
    "# Le ruisseau\n\nUne pierre marque l’entrée.\n\n# La forêt\n\nLes branches forment un passage.";
  await loadImportPage(page);
  await selectMarkdown(page, title, Buffer.from(source));
  const book = catalogBook(page, title);
  const row = book.locator("xpath=ancestor::li[1]");
  await book.click();
  await page
    .locator("#fragment-preview")
    .getByText("Une pierre marque l’entrée.")
    .waitFor();
  const back = page.locator("#reading-library-tab");
  await back.click();
  const next = "Carnet du village témoin";
  await selectMarkdown(
    page,
    next,
    Buffer.from("# Le village\n\nUn autre itinéraire commence ici."),
  );
  await catalogBook(page, next).click();
  await page
    .getByText("Un autre itinéraire commence ici.", { exact: true })
    .waitFor();
  await back.click();
  const recent = recentBook(page, next);
  await recent.waitFor();
  await row.waitFor();
  assert.equal(await row.getByRole("button").count(), 1);

  const desktop = await row.evaluate((item) => {
    const menu = item.querySelector("summary")!.getBoundingClientRect();
    const title = item
      .querySelector('[data-book-action="open"]')!
      .getBoundingClientRect();
    const status = item
      .querySelector(".catalog-progress")!
      .getBoundingClientRect();
    const row = item.getBoundingClientRect();
    const column = item.closest(".library-content")!.getBoundingClientRect();
    const library = item.closest(".library")!.getBoundingClientRect();
    const center = menu.top + menu.height / 2;
    return {
      actionsFollowTitle: menu.left >= title.right - 1,
      progressBesideTitle:
        status.left >= title.right - 1 &&
        Math.abs(
          status.top + status.height / 2 - (title.top + title.height / 2),
        ) <= 1,
      centeredBesideBook:
        center >= Math.min(title.top, status.top) &&
        center <= Math.max(title.bottom, status.bottom),
      marginsReduced:
        library.left <= 24 &&
        document.documentElement.clientWidth - library.right <= 24 &&
        Math.abs(row.left - column.left) <= 1 &&
        Math.abs(row.right - column.right) <= 1,
    };
  });
  const recentProgressBesideTitle = await recent.evaluate((card) => {
    const title = card
      .querySelector(".recent-reading-title")!
      .getBoundingClientRect();
    const status = card
      .querySelector(".recent-reading-progress")!
      .getBoundingClientRect();
    return (
      status.left >= title.right - 1 &&
      status.top >= title.top &&
      status.bottom <= title.bottom
    );
  });
  assert.equal(recentProgressBesideTitle, true);
  const desktopMenu = await bookMenuLayout(page, title);
  await page.setViewportSize({ width: 320, height: 640 });
  const narrowMenu = await bookMenuLayout(page, title);
  const narrowActionsFit = await row.evaluate((item) => {
    const row = item.getBoundingClientRect();
    const menu = item.querySelector("summary")!.getBoundingClientRect();
    const title = item
      .querySelector(".catalog-entry button")!
      .getBoundingClientRect();
    return [title, menu].every(
      ({ left, right }) => left >= row.left && right <= row.right,
    );
  });
  assert.deepEqual(
    { desktop, desktopMenu, narrowMenu, narrowActionsFit },
    {
      desktop: {
        actionsFollowTitle: true,
        progressBesideTitle: true,
        centeredBesideBook: true,
        marginsReduced: true,
      },
      desktopMenu: {
        singleLine: true,
        insideViewport: true,
        noHorizontalOverflow: true,
        distinctSurface: true,
        flatAction: true,
      },
      narrowMenu: {
        singleLine: true,
        insideViewport: true,
        noHorizontalOverflow: true,
        distinctSurface: true,
        flatAction: true,
      },
      narrowActionsFit: true,
    },
  );

  await selectMarkdown(
    page,
    title,
    Buffer.from(`${source}\n\nUn nouvel arbre borde le sentier.`),
  );
  const choice = importChoice(page);
  await choice.waitFor();
  assert.ok(
    await choice.evaluate((dialog) => {
      const bounds = dialog.getBoundingClientRect();
      return (
        bounds.left >= 0 &&
        bounds.right <= innerWidth &&
        dialog.scrollWidth <= dialog.clientWidth
      );
    }),
  );
  await chooseImportAction(page, "Remplacer l’édition");
  await expectImportMessage(page, /Ouvrage remplacé/iu);
  await book.click();
  await (
    await openOutline(page)
  )
    .getByRole("button", { name: "La forêt", exact: true })
    .click();
  await page
    .locator("#fragment-preview")
    .getByText("Un nouvel arbre borde le sentier.")
    .waitFor();
});

test("Chrome reopens a saved fragment and its image in a new offline tab", async (t) => {
  const context = await browser.newContext();
  t.after(() => context.close());
  const page = await context.newPage();
  await loadImportPage(page);
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));

  await importSyntheticGarden(page);
  await page.close();

  await context.setOffline(true);
  const offlinePage = await context.newPage();
  await loadImportPage(offlinePage);
  await expectGardenFragment(offlinePage);
});

test("Chrome recognizes identical Markdown, imports an unrelated title and replaces a recognized edition", async (t) => {
  const context = await browser.newContext();
  t.after(() => context.close());
  const page = await context.newPage();
  await loadImportPage(page);
  const title = "Carnet aux deux chemins";
  const original = Buffer.from(
    "# Chemin du lac\n\nUne barque traverse le lac.\n\n# Chemin des pins\n\nUne allée longe la pinède.",
  );
  const reader = page.locator("#reader");
  const back = page.locator("#reading-library-tab");

  await selectMarkdown(page, title, original);
  const before = await bookActions(page, title).getAttribute("data-book-key");
  assert.ok(before);
  await bookOpener(page, title).click();
  const pins = (await openOutline(page)).getByRole("button", {
    name: "Chemin des pins",
    exact: true,
  });
  const selectedPins = pins.and(page.locator('[aria-current="location"]'));
  await pins.click();
  await selectedPins.waitFor();
  await back.click();

  await selectMarkdown(page, "Renommage du même fichier", original);
  await reader.waitFor();
  await selectedPins.waitFor();
  await back.click();
  assert.equal(
    await bookActions(page, title).getAttribute("data-book-key"),
    before,
  );
  assert.equal(await bookActions(page, "Renommage du même fichier").count(), 0);

  await selectMarkdown(
    page,
    title,
    Buffer.from("# Copie du lac\n\nUne autre barque se détache du quai."),
  );
  await chooseImportAction(page, "Créer une copie");
  const copy = `${title} (copie)`;
  const copyKey = await bookActions(page, copy).getAttribute("data-book-key");
  assert.ok(copyKey && copyKey !== before);
  await bookOpener(page, copy).click();
  await reader
    .getByText("Une autre barque se détache du quai.", { exact: true })
    .waitFor();
  await back.click();

  const unrelated = "Révision renommée";
  await selectMarkdown(
    page,
    unrelated,
    Buffer.from("# Chemin révisé\n\nLe sentier franchit la jetée."),
  );
  await bookActions(page, unrelated).waitFor();
  assert.equal(await importChoice(page).isVisible(), false);
  assert.equal(
    await page
      .getByRole("button", { name: "Choisir un ouvrage à remplacer" })
      .count(),
    0,
  );
  assert.equal(
    await bookActions(page, title).getAttribute("data-book-key"),
    before,
  );

  const updatedText = "Une passerelle relie les rives du lac.";
  await chooseReplacement(
    page,
    title,
    Buffer.from(`${original.toString()}\n\n${updatedText}`),
    true,
  );
  await expectImportMessage(page, /Ouvrage remplacé/iu);
  await bookOpener(page, title).click();
  await reader.getByText(updatedText, { exact: true }).waitFor();
  await back.click();
  assert.equal(
    await bookActions(page, copy).getAttribute("data-book-key"),
    copyKey,
  );
  assert.equal(await bookActions(page, unrelated).count(), 1);
});

test("Chrome imports a fresh Markdown file from one picker after launching the PWA shell offline", async (t) => {
  const context = await browser.newContext();
  t.after(() => context.close());
  const preparationPage = await context.newPage();
  await loadImportPage(preparationPage);
  await preparationPage.waitForFunction(() =>
    Boolean(navigator.serviceWorker.controller),
  );
  await preparationPage.close();

  await context.setOffline(true);
  const page = await context.newPage();
  await loadImportPage(page);
  await page.waitForFunction(
    () => !navigator.onLine && navigator.serviceWorker.controller !== null,
  );
  const file = page.getByLabel("Fichier à importer");
  assert.equal(await file.isVisible(), false);
  assert.match(
    (await file.getAttribute("accept")) ?? "",
    /\.md[^.].*\.blacture/iu,
  );
  await importSyntheticGarden(page);
  await expectGardenFragment(page);
});

test("Chrome dismisses settings by keyboard, close button and backdrop on wide and narrow screens", async (t) => {
  const context = await browser.newContext({
    viewport: { width: 320, height: 640 },
    hasTouch: true,
  });
  t.after(() => context.close());
  const page = await context.newPage();
  await loadImportPage(page);

  const trigger = page.getByRole("button", { name: "Paramètres", exact: true });
  await trigger.focus();
  assert.equal(await page.locator("#persistence-status").isVisible(), false);
  const panel = page.getByRole("dialog", { name: "Paramètres" });
  await page.keyboard.press("Enter");
  await panel.waitFor();
  await panel.getByText(/^Version \d+\.\d+(?:\.\d+)?$/u).waitFor();
  assert.equal(
    await panel.getByText("Stockage local", { exact: true }).count(),
    0,
  );
  await panel
    .locator("#persistence-status")
    .getByText(/stockage/iu)
    .waitFor();
  assert.ok(
    await panel.evaluate((node) => node.scrollWidth <= node.clientWidth),
  );
  assert.equal(
    await panel.getByText("Restaurer une sauvegarde", { exact: true }).count(),
    0,
  );
  await page.keyboard.press("Escape");
  await panel.waitFor({ state: "hidden" });
  assert.equal(
    await trigger.evaluate((node) => node === document.activeElement),
    true,
  );

  await trigger.click();
  await panel.waitFor();
  await page.touchscreen.tap(4, 320);
  await panel.waitFor({ state: "hidden", timeout: 1000 });

  await page.setViewportSize({ width: 1100, height: 760 });
  await trigger.click();
  await panel.waitFor();
  assert.ok(
    await panel.evaluate((node) => {
      const bounds = node.getBoundingClientRect();
      return bounds.left >= 0 && bounds.right <= innerWidth;
    }),
  );
  await panel.getByRole("button", { name: "Fermer les paramètres" }).click();
  await panel.waitFor({ state: "hidden" });

  await trigger.click();
  await panel.getByRole("heading", { name: "Paramètres" }).click();
  assert.equal(await panel.isVisible(), true);
  await page.mouse.click(4, 380);
  await panel.waitFor({ state: "hidden", timeout: 1000 });
  assert.equal(
    await trigger.evaluate((node) => node === document.activeElement),
    true,
  );
});

test("Chrome highlights the last local consultation and resumes the revised title offline", async (t) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  t.after(() => context.close());
  const page = await context.newPage();
  const morning = "Carnet du ruisseau";
  const evening = "Carnet de la lande";
  const passage = "Une pierre claire marque l’entrée du chemin.";
  const addition = "Un nouveau repère a été gravé sur le muret.";
  const firstEdition = `# Le chemin\n\n${passage}`;
  const latest = page.locator("#latest-reading");
  await loadImportPage(page);
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  assert.equal(await latest.isVisible(), false);

  await selectMarkdown(page, morning, Buffer.from(firstEdition));
  await catalogBook(page, morning).waitFor();
  await selectMarkdown(
    page,
    evening,
    Buffer.from("# Les bruyères\n\nUne note sur les premières gelées."),
  );
  await catalogBook(page, evening).waitFor();
  assert.equal(await latest.isVisible(), false);

  const back = page.locator("#reading-library-tab");
  for (const [index, title] of [morning, evening, morning].entries()) {
    await page.clock.setFixedTime(new Date(2026, 0, 1, 8, index));
    await bookOpener(page, title).tap();
    await page.locator("#fragment-preview p").first().waitFor();
    await back.tap();
    await latest.getByText(title, { exact: true }).waitFor();
    assert.equal(await catalogBook(page, title).count(), 0);
    await catalogBook(page, title === morning ? evening : morning).waitFor();
  }

  const keyBefore = await bookActions(page, morning).getAttribute(
    "data-book-key",
  );
  assert.ok(keyBefore);
  await chooseReplacement(
    page,
    morning,
    Buffer.from(`${firstEdition}\n\n${addition}`),
    true,
  );
  await expectImportMessage(page, /Ouvrage remplacé/iu);
  await page.waitForFunction((key) => {
    const books = document.querySelectorAll<HTMLElement>(
      ":is(#catalog, #latest-reading) summary[data-book-key]",
    );
    return (
      books.length === 2 &&
      !Array.from(books).some((book) => book.dataset.bookKey === key)
    );
  }, keyBefore);
  await page.close();

  await context.setOffline(true);
  const offline = await context.newPage();
  await loadImportPage(offline);
  await offline.waitForFunction(
    () => !navigator.onLine && navigator.serviceWorker.controller !== null,
  );
  const offlineLatest = offline.locator("#latest-reading");
  await offlineLatest.getByText(morning, { exact: true }).waitFor();
  await catalogBook(offline, evening).waitFor();
  assert.equal(await catalogBook(offline, morning).count(), 0);
  assert.equal(await offlineLatest.getByRole("button").count(), 1);
  const actions = bookActions(offline, morning);
  await actions.tap();
  const exportBackup = actions
    .locator("..")
    .getByRole("button", { name: "Exporter la sauvegarde", exact: true });
  await exportBackup.waitFor();
  const bounds = await exportBackup.boundingBox();
  assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 390);
  await exportBackup.press("Escape");
  await bookOpener(offline, morning).tap();
  const article = offline.locator("#fragment-preview");
  await article.getByText(passage, { exact: true }).waitFor();
  await article.getByText(addition, { exact: true }).waitFor();
});

test("Chrome rejects a standalone HTML file even when the chooser filter is bypassed", async (t) => {
  const context = await browser.newContext();
  t.after(() => context.close());
  const page = await context.newPage();
  await loadImportPage(page);
  await importSyntheticGarden(page);

  await chooseImport(page, {
    name: "Document HTML.html",
    mimeType: "text/html",
    buffer: Buffer.from("<h1>Document HTML</h1>\n\n<p>Texte synthétique.</p>"),
  });
  await expectImportMessage(page, /fichier Markdown|format.*pris en charge/iu);
  await page.reload();
  await catalogBook(page, "Jardin synthétique").waitFor();
  assert.equal(
    await page.locator('#catalog button[data-book-action="open"]').count(),
    1,
  );
});

test("Chrome keeps the committed catalog intact after a UTF-8 decoding error", async (t) => {
  const context = await browser.newContext();
  t.after(() => context.close());
  const page = await context.newPage();
  await loadImportPage(page);
  await importSyntheticGarden(page);

  const malformedUtf8 = Buffer.concat([
    Buffer.from("# Décodage invalide\n\n"),
    Buffer.from([0xc3, 0x28]),
  ]);
  await selectMarkdown(page, "Décodage invalide", malformedUtf8);
  await expectImportMessage(page, /utf-8|encodage|échec|impossible|erreur/iu);
  await page.locator("#notifications-toggle").click();
  await page
    .locator("#notification-list")
    .getByText(/utf-8|encodage/iu)
    .waitFor();
  await page.reload();
  await catalogBook(page, "Jardin synthétique").waitFor();
  assert.equal(
    await page.locator('#catalog button[data-book-action="open"]').count(),
    1,
  );
});

test("Chrome can cancel an active import before publishing a catalog entry", async (t) => {
  const context = await browser.newContext();
  t.after(() => context.close());
  const page = await context.newPage();
  await loadImportPage(page);
  await importSyntheticGarden(page);

  // Invoke the real cancel control after the picker starts the job, before asynchronous writes can publish it.
  await page.locator("#markdown-file").evaluate((input) => {
    input.addEventListener(
      "change",
      () => {
        const cancel =
          document.querySelector<HTMLButtonElement>("#import-cancel");
        if (!cancel || cancel.disabled || cancel.hidden) return;
        document.documentElement.dataset.fixtureCancelled = "true";
        cancel.click();
      },
      { once: true },
    );
  });
  await selectMarkdown(
    page,
    "Import à annuler",
    Buffer.from("# Import à annuler\n\n" + validBook),
  );

  await page.locator('html[data-fixture-cancelled="true"]').waitFor();
  await expectImportMessage(page, /annul/iu);
  await page.reload();
  await catalogBook(page, "Jardin synthétique").waitFor();
  assert.equal(await catalogBook(page, "Import à annuler").count(), 0);
  assert.equal(
    await page.locator('#catalog button[data-book-action="open"]').count(),
    1,
  );
});

test("Chrome rolls back an IndexedDB error raised during publication", async (t) => {
  const context = await browser.newContext();
  t.after(() => context.close());
  const page = await context.newPage();
  await loadImportPage(page);
  await importSyntheticGarden(page);

  // Wait for a real successful write request, then fail the surrounding transaction.
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function (
      value: unknown,
      key?: IDBValidKey,
    ) {
      const request = original.call(this, value, key);
      if (this.name !== "resources") return request;
      IDBObjectStore.prototype.add = original;
      request.addEventListener(
        "success",
        () => {
          document.documentElement.dataset.fixtureTransactionAborted = "true";
          this.transaction.abort();
        },
        { once: true },
      );
      return request;
    };
  });
  const secondBook = validBook.replace(
    "Jardin synthétique",
    "Gazebo synthétique",
  );
  await selectMarkdown(page, "Gazebo synthétique", Buffer.from(secondBook));
  await page.locator('html[data-fixture-transaction-aborted="true"]').waitFor();
  await expectImportMessage(page, /transaction|échec|impossible|erreur/iu);
  await page.reload();
  await catalogBook(page, "Jardin synthétique").waitFor();
  assert.equal(
    await page.locator('#catalog button[data-book-action="open"]').count(),
    1,
  );
});

test("Chrome does not fetch illustrative remote URLs supplied by an imported document", async (t) => {
  const context = await browser.newContext();
  t.after(() => context.close());
  const networkAttempts: string[] = [];
  await context.route("https://blacture-fixture.invalid/**", (route) => {
    networkAttempts.push(route.request().url());
    return route.abort();
  });
  const page = await context.newPage();
  await loadImportPage(page);
  const source =
    '# Ressource externe\n\n<img alt="Dessin" src="https://blacture-fixture.invalid/image.png">';
  await selectMarkdown(page, "Ressource externe", Buffer.from(source));
  await expectImportMessage(
    page,
    /Import arrêté\. Une image manque ou son format est incompatible.*ligne 3.*Markdown/u,
  );
  assert.equal(await page.locator("#import-diagnostics").isVisible(), false);
  assert.equal(await catalogBook(page, "Ressource externe").count(), 0);
  assert.deepEqual(networkAttempts, []);
});

test("Chrome reports only reading problems after a successful Markdown import", async (t) => {
  const context = await browser.newContext();
  t.after(() => context.close());
  const page = await context.newPage();
  await loadImportPage(page);
  const diagnostics = page.locator("#import-diagnostics");

  await selectMarkdown(
    page,
    "Présentation décorative",
    Buffer.from(
      '# Présentation\n\n<p style="background: white">Le texte reste lisible.</p>',
    ),
  );
  await expectImportMessage(page, /^Import terminé\.$/u);
  await catalogBook(page, "Présentation décorative").waitFor();
  assert.equal(await diagnostics.isVisible(), false);

  await selectMarkdown(
    page,
    "Lien Markdown",
    Buffer.from(
      "# Lien\n\n[Appeler](tel:0900000000)\n\n[Autre chapitre](chapitre.md)",
    ),
  );
  await expectImportMessage(page, /^Import terminé\.$/u);
  await diagnostics
    .getByText(/2 liens ne fonctionnent pas.*ligne 3.*adresse web complète/u)
    .waitFor();
  await catalogBook(page, "Lien Markdown").waitFor();
});
