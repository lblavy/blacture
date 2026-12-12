import assert from "node:assert/strict";
import { after, before, test, type TestContext } from "node:test";
import type { Browser, Locator, Page } from "playwright-core";
import { preview, type PreviewServer } from "vite";
import {
  addBookmarkHere,
  bookmarkPanel,
  bookmarkRows,
  centerBookmarkParagraph,
  openBookmarks,
} from "./bookmark-actions.ts";
import { launchChrome } from "./chrome-launch.ts";
import { bookOpener, chooseImport } from "./library-actions.ts";
import { currentOutlineSection, openOutline } from "./reader-actions.ts";

const title = "Carnet synthétique des annotations";
const quote = "le reflet de la lune";
const selectedParagraph = `À la rive nord, ${quote} traverse l’eau.`;
const source = [
  "# La rive",
  "À la rive nord, le *reflet de la lune* traverse l’eau.",
  `À la rive sud, ${quote} traverse l’eau.`,
  ...Array.from(
    { length: 10 },
    (_, index) =>
      `# Halte ${index + 1}\n\nLes marcheurs atteignent la halte ${index + 1}.`,
  ),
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
  origin = `http://127.0.0.1:${address.port}/`;
  browser = await launchChrome();
});

after(async () => {
  await browser?.close();
  await server?.close();
});

async function openOfflineBook(
  t: TestContext,
  touch: boolean,
  markdown = source,
) {
  const context = await browser.newContext({
    viewport: touch
      ? { width: 320, height: 640 }
      : { width: 1280, height: 800 },
    hasTouch: touch,
    isMobile: touch,
  });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(origin);
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await chooseImport(page, {
    name: `${title}.md`,
    mimeType: "text/markdown",
    buffer: Buffer.from(markdown),
  });
  await bookOpener(page, title).waitFor();
  await context.setOffline(true);
  await page.waitForFunction(() => !navigator.onLine);
  await bookOpener(page, title).click();
  await paragraph(page, selectedParagraph).waitFor();
  return page;
}

function paragraph(page: Page, text: string) {
  return page.locator("#fragment-preview p").filter({ hasText: text });
}

function annotationRows(page: Page) {
  return bookmarkRows(page).filter({ hasText: quote });
}

function bookmarkFilter(page: Page, name: string) {
  return page
    .locator("#reader-bookmark-filters")
    .getByRole("button", { name, exact: true });
}

async function selectQuote(page: Page) {
  const passage = paragraph(page, selectedParagraph);
  await passage.scrollIntoViewIfNeeded();
  await passage.evaluate((element) => {
    const selection = window.getSelection()!;
    const prefix = element.firstChild!;
    const emphasis = element.querySelector("em")!.firstChild!;
    const range = document.createRange();
    range.setStart(prefix, prefix.textContent!.lastIndexOf("le "));
    range.setEnd(emphasis, emphasis.textContent!.length);
    selection.removeAllRanges();
    selection.addRange(range);
  });
  assert.equal(await page.evaluate(() => getSelection()?.toString()), quote);
}

const highlight = "reader-bookmark-highlight";
const review = "reader-bookmark-review";
const combined = "reader-bookmark-combined";

async function expectExactHighlight(page: Page, style: string) {
  await page.waitForFunction(
    ({ quote, selectedParagraph, style }) => {
      const ranges = Array.from(CSS.highlights.get(style) ?? []);
      const range = ranges[0];
      if (!(range instanceof Range)) return false;
      const passage = range.startContainer.parentElement?.closest("p");
      const emphasis = passage?.querySelector("em");
      return (
        ranges.length === 1 &&
        range.toString() === quote &&
        passage?.textContent === selectedParagraph &&
        emphasis &&
        range.intersectsNode(emphasis)
      );
    },
    { quote, selectedParagraph, style },
    { timeout: 5000 },
  );
}

async function expectControlsNearSelection(action: Locator) {
  await action.waitFor();
  await action.evaluate((button) => {
    const selection = getSelection()!.getRangeAt(0).getBoundingClientRect();
    const bounds = button.getBoundingClientRect();
    const dx = Math.max(
      bounds.left - selection.right,
      selection.left - bounds.right,
      0,
    );
    const dy = Math.max(
      bounds.top - selection.bottom,
      selection.top - bounds.bottom,
      0,
    );
    if (dx > 56 || dy > 56)
      throw new Error(`L’action est loin de la sélection (${dx}, ${dy})`);
    if (
      bounds.left < 0 ||
      bounds.top < 0 ||
      bounds.right > innerWidth ||
      bounds.bottom > innerHeight
    )
      throw new Error("L’action déborde du viewport");
  });
}

async function activateMarkedText(page: Page, style: string, touch: boolean) {
  const { x, y } = await page.evaluate((name) => {
    const [range] = CSS.highlights.get(name) ?? [];
    if (!(range instanceof Range)) throw new Error("Surlignage absent");
    const bounds = Array.from(range.getClientRects()).find(
      (rect) => rect.width > 4 && rect.top >= 0 && rect.bottom < innerHeight,
    );
    if (!bounds) throw new Error("Surlignage hors du viewport");
    return {
      x: bounds.left + bounds.width / 2,
      y: bounds.top + bounds.height / 2,
    };
  }, style);
  if (touch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

async function closeBookmarks(page: Page) {
  const panel = bookmarkPanel(page);
  await panel.locator(":scope > summary").press("Escape");
  await panel.locator("#reader-bookmarks-panel").waitFor({ state: "hidden" });
}

async function expectBookmarkGroupLayout(row: Locator) {
  const layout = await row.evaluate((entry) => {
    const opener = entry.querySelector(".bookmark-open")!;
    const note = entry.querySelector(".bookmark-note")!;
    const actions = entry.querySelector(".bookmark-row-actions")!;
    const action = actions.querySelector("button")!;
    const left = [opener, note, actions].map(
      (element) => element.getBoundingClientRect().left,
    );
    const textStart = [opener, note, action].map((element) => {
      const style = getComputedStyle(element);
      return (
        element.getBoundingClientRect().left +
        Number.parseFloat(style.borderLeftWidth) +
        Number.parseFloat(style.paddingLeft)
      );
    });
    return {
      aligned: Math.max(...left) - Math.min(...left) < 1,
      textAligned: Math.max(...textStart) - Math.min(...textStart) < 1,
      noteBelow:
        note.getBoundingClientRect().top >=
        opener.getBoundingClientRect().bottom,
      noteGap:
        actions.getBoundingClientRect().top -
        note.getBoundingClientRect().bottom,
      border: getComputedStyle(action).borderTopWidth,
      noteBackground: getComputedStyle(note).backgroundColor,
    };
  });
  assert.ok(
    layout.noteBelow && layout.noteGap >= 6,
    `La note précède les actions, avec un espace dessous : ${JSON.stringify(layout)}`,
  );
  assert.ok(
    layout.aligned && layout.textAligned,
    "Le signet, la note et les actions partagent le même alignement.",
  );
  assert.equal(layout.border, "1px");
  assert.notEqual(layout.noteBackground, "rgba(0, 0, 0, 0)");
}

async function activate(action: Locator, touch: boolean) {
  if (touch) await action.tap();
  else await action.click();
}

async function expectActionsOnOneLine(row: Locator, count: number) {
  const buttons = await row
    .locator(".bookmark-row-actions button:visible")
    .evaluateAll((actions) =>
      actions.map((action) => {
        const { left, right, top } = action.getBoundingClientRect();
        return { left, right, top };
      }),
    );
  assert.equal(buttons.length, count);
  assert.ok(
    buttons.every(({ left, right }) => left >= 0 && right <= 320),
    `Des boutons dépassent du panneau : ${JSON.stringify(buttons)}`,
  );
  assert.ok(
    buttons.every(({ top }) => Math.abs(top - buttons[0]!.top) < 3),
    `Les boutons doivent tenir sur une ligne : ${JSON.stringify(buttons)}`,
  );
}

for (const touch of [false, true]) {
  test(`Chrome ${touch ? "touch 320px" : "desktop"} annotates an exact range and preserves its note offline after reopening`, async (t) => {
    const page = await openOfflineBook(t, touch);
    const markSelection = page.getByRole("button", {
      name: "Surligner la sélection",
    });
    const reviewSelection = page.getByRole("button", {
      name: "Mettre la sélection à traiter",
    });
    await selectQuote(page);
    await activate(markSelection, touch);
    await expectExactHighlight(page, highlight);

    await selectQuote(page);
    await activate(reviewSelection, touch);
    const panel = await openBookmarks(page);
    const filter = bookmarkFilter(page, "Surlignés");
    const continuation = panel.getByRole("button", {
      name: /^Continuer ma lecture/u,
    });
    assert.ok(
      await filter.evaluate((button) => {
        const controls = button.closest("#reader-bookmark-filters")!;
        const continuation = Array.from(
          document.querySelectorAll("#reader-bookmarks-panel button"),
        ).find((element) =>
          element.textContent.trim().startsWith("Continuer ma lecture"),
        );
        return Boolean(
          continuation &&
          controls.compareDocumentPosition(continuation) &
            Node.DOCUMENT_POSITION_FOLLOWING,
        );
      }),
    );
    const row = annotationRows(page);
    const points = bookmarkFilter(page, "Signets");
    await activate(points, touch);
    assert.equal(await points.getAttribute("aria-pressed"), "true");
    await row.waitFor({ state: "hidden" });
    await activate(bookmarkFilter(page, "À traiter"), touch);
    await row.waitFor();
    assert.equal(await row.count(), 1);
    await continuation.waitFor();
    await activate(bookmarkFilter(page, "Tous"), touch);
    await row.waitFor();
    assert.equal(
      await bookmarkRows(page)
        .filter({ has: page.locator(".bookmark-open") })
        .count(),
      1,
    );

    await activate(
      row.getByRole("button", { name: "Ajouter une note" }),
      touch,
    );
    const note = "Comparer cette image au passage suivant.";
    assert.equal(
      await panel
        .getByRole("button", {
          name: "Enregistrer la note",
          includeHidden: true,
        })
        .count(),
      0,
    );
    await panel.getByRole("textbox", { name: "Note", exact: true }).fill(note);
    await row.getByText(note, { exact: true }).waitFor();
    await closeBookmarks(page);
    await expectExactHighlight(page, combined);

    const context = page.context();
    await page.close();
    const reopened = await context.newPage();
    reopened.setDefaultTimeout(5000);
    await reopened.goto(origin);
    await reopened.waitForFunction(
      () => !navigator.onLine && Boolean(navigator.serviceWorker.controller),
    );
    const restoredPassage = paragraph(reopened, selectedParagraph);
    const opener = bookOpener(reopened, title);
    await restoredPassage
      .or(opener)
      .filter({ visible: true })
      .first()
      .waitFor();
    if (!(await restoredPassage.isVisible())) await opener.click();
    await restoredPassage.waitFor();
    await expectExactHighlight(reopened, combined);
    await openBookmarks(reopened);
    const reopenedRow = annotationRows(reopened);
    await activate(reopenedRow.locator(".bookmark-open"), touch);
    await reopened.waitForFunction(
      (expected) =>
        Array.from(CSS.highlights.get("reader-bookmark-visited") ?? []).some(
          (range) => range instanceof Range && range.toString() === expected,
        ),
      quote,
    );
    await openBookmarks(reopened);
    await reopenedRow
      .locator('.bookmark-open[aria-current="location"]')
      .waitFor();
    await reopenedRow.locator(".bookmark-note").waitFor();
    await expectBookmarkGroupLayout(reopenedRow);
    if (touch) await expectActionsOnOneLine(reopenedRow, 4);
    await activate(bookmarkFilter(reopened, "À traiter"), touch);
    await reopenedRow.getByText(note, { exact: true }).waitFor();
    await activate(
      reopenedRow.getByRole("button", { name: "Marquer comme traité" }),
      touch,
    );
    await reopenedRow.waitFor({ state: "hidden" });
    await activate(bookmarkFilter(reopened, "Surlignés"), touch);
    await reopenedRow.getByText(note, { exact: true }).waitFor();
    await expectExactHighlight(reopened, highlight);

    const modify = reopenedRow.getByRole("button", {
      name: "Modifier la note",
    });
    assert.equal((await modify.innerText()).trim(), "Modifier");
    await activate(modify, touch);
    const updatedNote = "Comparer avec le second chapitre.";
    const editor = bookmarkPanel(reopened).getByRole("textbox", {
      name: "Note",
      exact: true,
    });
    assert.equal(await editor.inputValue(), note);
    await editor.fill(updatedNote);
    await closeBookmarks(reopened);
    await openBookmarks(reopened);
    await reopenedRow.getByText(updatedNote, { exact: true }).waitFor();
    await activate(
      reopenedRow.getByRole("button", { name: /^Supprimer le signet/u }),
      touch,
    );
    await reopenedRow.waitFor({ state: "detached" });
    await reopened.waitForFunction(() =>
      Array.from(CSS.highlights.values()).every(
        (highlight) => highlight.size === 0,
      ),
    );
  });
}

for (const touch of [false, true]) {
  test(`Chrome ${touch ? "touch 320px" : "desktop"} places both annotation commands beside the selected text`, async (t) => {
    const page = await openOfflineBook(t, touch);
    await selectQuote(page);
    await expectControlsNearSelection(
      page.getByRole("button", { name: "Surligner la sélection" }),
    );
    await expectControlsNearSelection(
      page.getByRole("button", { name: "Mettre la sélection à traiter" }),
    );
  });
}

test("Chrome touch 320px distinguishes review-only ranges and opens the corresponding active row from the text", async (t) => {
  const page = await openOfflineBook(t, true);
  await selectQuote(page);
  await page
    .getByRole("button", { name: "Mettre la sélection à traiter" })
    .tap();
  await expectExactHighlight(page, review);
  await activateMarkedText(page, review, true);
  const row = annotationRows(page);
  await row.locator('.bookmark-open[aria-current="location"]').waitFor();
  const complete = row.getByRole("button", { name: "Marquer comme traité" });
  assert.equal((await complete.innerText()).trim(), "Traité");
  await expectActionsOnOneLine(row, 3);
});

test("Chrome opens the matching active row from an inline positional bookmark marker", async (t) => {
  const page = await openOfflineBook(t, false);
  const location = await openStop(page, 5);
  await addBookmarkHere(page, location);
  await closeBookmarks(page);
  const marker = page
    .locator(".reader-bookmark-marker")
    .and(page.getByRole("button", { name: /^Ouvrir le signet :/u }));
  await marker.click();
  await bookmarkRows(page)
    .filter({ hasText: location })
    .locator('.bookmark-open[aria-current="location"]')
    .waitFor();
});

async function openStop(page: Page, number: number) {
  const heading = `Halte ${number}`;
  const excerpt = `Les marcheurs atteignent la halte ${number}.`;
  await (
    await openOutline(page)
  )
    .getByRole("button", { name: heading, exact: true })
    .click();
  await currentOutlineSection(page, heading).waitFor({ state: "attached" });
  await paragraph(page, excerpt).waitFor();
  await centerBookmarkParagraph(page, excerpt);
  return excerpt;
}

async function fillBookmarkList(page: Page) {
  for (const number of [10, 9, 8, 7, 6, 4, 3, 2, 1]) {
    const excerpt = await openStop(page, number);
    await addBookmarkHere(page, excerpt);
    await closeBookmarks(page);
  }
}

test("Chrome uses the available room for a long bookmark list in a wide window", async (t) => {
  const page = await openOfflineBook(t, false);
  await fillBookmarkList(page);
  const panel = await openBookmarks(page);
  const body = panel.locator(".reader-bookmarks-panel");
  await bookmarkRows(page).last().waitFor();
  const separators = await page.evaluate(() =>
    Array.from(
      document.querySelectorAll("#reader-bookmark-list > .bookmark-row"),
      (row) => {
        const style = getComputedStyle(row, "::before");
        return (
          style.content !== "none" && style.borderBlockStartWidth === "1px"
        );
      },
    ),
  );
  assert.deepEqual(separators, [false, ...Array<boolean>(8).fill(true)]);
  const wide = (await body.boundingBox())!;
  assert.ok(wide.width >= 520, `Panneau trop étroit (${wide.width} px)`);
  assert.ok(wide.height >= 575, `Panneau trop bas (${wide.height} px)`);
  assert.ok(wide.y + wide.height < 800);

  await page.setViewportSize({ width: 1000, height: 480 });
  assert.ok(
    await body.evaluate(async (element) => {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      const bounds = element.getBoundingClientRect();
      return bounds.bottom <= innerHeight && bounds.right <= innerWidth;
    }),
    "Le panneau dépasse de la fenêtre.",
  );
  const scroller = panel.locator(".reader-bookmark-scroll");
  assert.ok(
    await scroller.evaluate((list) => list.scrollHeight > list.clientHeight),
  );
  await scroller.evaluate((list) => {
    list.scrollTop = list.scrollHeight;
  });
  await panel.getByRole("button", { name: "Tous", exact: true }).click();
});

test("Chrome centers the action at its position in a long bookmark list without scrolling the reader", async (t) => {
  const section =
    "Le sentier du verger et les chemins que les marcheurs suivent jusqu’à la rivière, au-delà de la grande clairière";
  const page = await openOfflineBook(
    t,
    true,
    source.replace("# La rive", `# ${section}`),
  );
  await fillBookmarkList(page);

  const currentExcerpt = await openStop(page, 5);
  const scrollY = await page.evaluate(() => window.scrollY);
  const panel = await openBookmarks(page);
  const body = (await panel.locator(".reader-bookmarks-panel").boundingBox())!;
  assert.ok(body.x >= 0 && body.x + body.width <= 320);
  assert.ok(body.height <= 0.65 * 640);
  const add = panel.getByRole("button", {
    name: "Ajouter un signet ici",
    exact: true,
  });
  await add.getByText(currentExcerpt, { exact: false }).waitFor();
  const earlier = bookmarkRows(page).filter({
    hasText: "Les marcheurs atteignent la halte 4.",
  });
  const later = bookmarkRows(page).filter({
    hasText: "Les marcheurs atteignent la halte 6.",
  });
  assert.ok((await earlier.boundingBox())!.y < (await add.boundingBox())!.y);
  assert.ok((await add.boundingBox())!.y < (await later.boundingBox())!.y);
  const scroll = panel.locator(".reader-bookmark-scroll");
  const resume = panel.getByRole("button", {
    name: `Continuer ma lecture · ${section}`,
  });
  const resumeLayout = await resume.evaluate((button) => {
    const text = document.createRange();
    text.selectNodeContents(button);
    const lines = [...text.getClientRects()];
    const bounds = button.getBoundingClientRect();
    return {
      lines: lines.length,
      overflow: Math.max(...lines.map((line) => line.bottom)) - bounds.bottom,
    };
  });
  assert.ok(resumeLayout.lines >= 3);
  assert.ok(
    resumeLayout.overflow <= 0,
    `Le texte de reprise déborde de ${resumeLayout.overflow} px.`,
  );
  await page.waitForFunction(() => {
    const area = document.querySelector(".reader-bookmark-scroll")!;
    const button = document.querySelector("#reader-bookmark-here")!;
    const areaBounds = area.getBoundingClientRect();
    const buttonBounds = button.getBoundingClientRect();
    const center = buttonBounds.top + buttonBounds.height / 2;
    return (
      area.scrollTop > 0 &&
      Math.abs(center - (areaBounds.top + areaBounds.height / 2)) <= 48
    );
  });
  assert.equal(await page.evaluate(() => window.scrollY), scrollY);

  await scroll.evaluate((element) => {
    element.scrollTop = 0;
  });
  await page.evaluate(() => new Promise(requestAnimationFrame));
  assert.equal(await scroll.evaluate((element) => element.scrollTop), 0);
});
