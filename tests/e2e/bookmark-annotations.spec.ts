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
const activeMark = "reader-bookmark-active";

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

function annotationTools(page: Page) {
  return page.locator("#reader-annotation-actions");
}

function openMarkedBookmark(page: Page) {
  return annotationTools(page).getByRole("button", {
    name: "Ouvrir dans Signets",
  });
}

function noteEditor(page: Page) {
  return page.locator("#reader-layout #reader-note-editor");
}

function noteField(page: Page) {
  return noteEditor(page).getByRole("textbox", { name: "Note", exact: true });
}

async function finishNote(page: Page) {
  const editor = noteEditor(page);
  await editor.getByRole("button", { name: "Terminé", exact: true }).click();
  await editor.waitFor({ state: "hidden" });
}

async function rangeText(paragraph: Locator, quote: string, select = true) {
  await paragraph.scrollIntoViewIfNeeded();
  return paragraph.evaluate(
    (element, { quote, select }) => {
      const start = element.textContent!.indexOf(quote);
      if (start < 0) throw new Error(`Extrait absent : ${quote}`);
      const end = start + quote.length;
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      let offset = 0;
      let started = false;
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const nextOffset = offset + node.textContent!.length;
        if (!started && start < nextOffset) {
          range.setStart(node, start - offset);
          started = true;
        }
        if (end <= nextOffset) {
          range.setEnd(node, end - offset);
          break;
        }
        offset = nextOffset;
      }
      if (select) {
        const selection = getSelection()!;
        selection.removeAllRanges();
        selection.addRange(range);
      }
      const bounds = range.getClientRects()[0];
      if (!bounds) throw new Error(`Extrait invisible : ${quote}`);
      return {
        x: bounds.left + bounds.width / 2,
        y: bounds.top + bounds.height / 2,
      };
    },
    { quote, select },
  );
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
      await noteEditor(page)
        .getByRole("button", {
          name: "Enregistrer la note",
          includeHidden: true,
        })
        .count(),
      0,
    );
    await noteField(page).fill(note);
    await finishNote(page);
    await openBookmarks(page);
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
    const editor = noteField(reopened);
    assert.equal(await editor.inputValue(), note);
    await editor.fill(updatedNote);
    await finishNote(reopened);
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
  test(`Chrome ${touch ? "touch 320px" : "desktop"} places annotation commands beside the selected text`, async (t) => {
    const page = await openOfflineBook(t, touch);
    await selectQuote(page);
    await expectControlsNearSelection(
      page.getByRole("button", { name: "Surligner la sélection" }),
    );
    await expectControlsNearSelection(
      page.getByRole("button", { name: "Mettre la sélection à traiter" }),
    );
    await expectControlsNearSelection(
      annotationTools(page).getByRole("button", { name: "Ajouter une note" }),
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
  await expectExactHighlight(page, activeMark);
  await openMarkedBookmark(page).tap();
  const row = annotationRows(page);
  await row.locator('.bookmark-open[aria-current="location"]').waitFor();
  const complete = row.getByRole("button", { name: "Marquer comme traité" });
  assert.equal((await complete.innerText()).trim(), "Traité");
  await expectActionsOnOneLine(row, 3);
});

test("Chrome touch edits a marked passage in place and distinguishes a nearby selection", async (t) => {
  const page = await openOfflineBook(t, true);
  const tools = annotationTools(page);
  const note = "Ajouter cet exemple à la synthèse.";
  await selectQuote(page);
  await tools.getByRole("button", { name: "Surligner la sélection" }).tap();
  await expectExactHighlight(page, highlight);

  await activateMarkedText(page, highlight, true);
  await expectExactHighlight(page, activeMark);
  await tools.getByRole("button", { name: "Mettre le signet à traiter" }).tap();
  await expectExactHighlight(page, combined);
  if (!(await tools.isVisible()))
    await activateMarkedText(page, combined, true);
  await tools.getByRole("button", { name: "Ajouter une note" }).tap();
  await noteField(page).fill(note);
  await finishNote(page);

  await activateMarkedText(page, combined, true);
  await tools.getByRole("button", { name: "Modifier la note" }).tap();
  await noteField(page).waitFor();
  assert.equal(await noteField(page).inputValue(), note);
  assert.equal(
    await noteField(page).evaluate((field) => document.activeElement === field),
    false,
  );
  await finishNote(page);
  await selectQuote(page);
  const exactNote = tools.locator("#reader-selection-note");
  await exactNote.waitFor();
  const exactLabel = await exactNote.getAttribute("aria-label");
  await exactNote.tap();
  assert.equal(await noteField(page).inputValue(), note);
  assert.equal(exactLabel, "Modifier la note");
  await finishNote(page);
  await activateMarkedText(page, combined, true);
  await tools
    .getByRole("button", { name: "Marquer le signet comme traité" })
    .tap();
  await expectExactHighlight(page, highlight);
  if (!(await tools.isVisible()))
    await activateMarkedText(page, highlight, true);
  await openMarkedBookmark(page).tap();
  const row = annotationRows(page);
  await row.locator('.bookmark-open[aria-current="location"]').waitFor();
  await row.getByText(note, { exact: true }).waitFor();
  await closeBookmarks(page);

  await activateMarkedText(page, highlight, true);
  const adjacent = "traverse l’eau";
  await rangeText(paragraph(page, selectedParagraph), adjacent);
  await tools.locator("#reader-selection-note").tap();
  assert.equal(await noteField(page).inputValue(), "");
  await finishNote(page);
  await openBookmarks(page);
  await row.waitFor();
  assert.equal(await bookmarkRows(page).count(), 1);
  await closeBookmarks(page);
  await rangeText(paragraph(page, selectedParagraph), adjacent);
  await tools
    .getByRole("button", { name: "Mettre la sélection à traiter" })
    .tap();
  await openBookmarks(page);
  await bookmarkRows(page).filter({ hasText: adjacent }).waitFor();
  assert.equal(await bookmarkRows(page).count(), 2);
});

test("Chrome asks which overlapping bookmark to activate and leaves links interactive", async (t) => {
  const linkLabel = "la prochaine halte";
  const page = await openOfflineBook(
    t,
    false,
    source.replace(
      "# Halte 1",
      "Consulter [la prochaine halte](#halte-lien).\n\n# Halte 1 {#halte-lien}",
    ),
  );
  const tools = annotationTools(page);
  const passage = paragraph(page, selectedParagraph);
  const longerQuote = "reflet de la lune traverse";
  await selectQuote(page);
  await tools.getByRole("button", { name: "Surligner la sélection" }).click();
  await expectExactHighlight(page, highlight);
  await rangeText(passage, longerQuote);
  await tools
    .getByRole("button", { name: "Mettre la sélection à traiter" })
    .click();
  await page.waitForFunction(
    (expected) =>
      Array.from(CSS.highlights.get("reader-bookmark-review") ?? []).some(
        (range) => range.toString() === expected,
      ),
    longerQuote,
  );
  const overlap = await rangeText(passage, "de la lune", false);
  await page.mouse.click(overlap.x, overlap.y);
  const choices = page.locator("#reader-selection-choices");
  await choices.getByText("2 signets", { exact: true }).waitFor();
  assert.equal(
    await tools.locator("#reader-selection-note").isVisible(),
    false,
  );
  await choices.getByRole("button").filter({ hasText: longerQuote }).click();
  await page.waitForFunction(
    (expected) =>
      Array.from(CSS.highlights.get("reader-bookmark-active") ?? []).some(
        (range) => range.toString() === expected,
      ),
    longerQuote,
  );
  await passage.click({ position: { x: 2, y: 2 } });
  await tools.waitFor({ state: "hidden" });
  assert.ok(
    await page.evaluate(
      () => !CSS.highlights.get("reader-bookmark-active")?.size,
    ),
  );

  const link = page.locator("#fragment-preview").getByRole("link", {
    name: linkLabel,
    exact: true,
  });
  await rangeText(paragraph(page, "Consulter la prochaine halte."), linkLabel);
  await tools.getByRole("button", { name: "Surligner la sélection" }).click();
  await link.click();
  await currentOutlineSection(page, "Halte 1").waitFor({ state: "attached" });
  await tools.waitFor({ state: "hidden" });
});

async function comparisonSnapshot(page: Page) {
  return page.evaluate(() => ({
    url: location.href,
    layout: document.getElementById("reader-layout")!.dataset.comparisonLayout,
    active: document.getElementById("reader-layout")!.dataset.comparisonView,
    ratio: document
      .getElementById("reader-comparison-divider")!
      .getAttribute("aria-valuenow"),
    main: document.getElementById("reader-column")!.scrollTop,
    secondary: document.getElementById("reader-comparison-secondary")!
      .scrollTop,
  }));
}

async function fakeKeyboard(page: Page, height: number) {
  await page.evaluate((height) => {
    const viewport = window.visualViewport!;
    Object.defineProperty(viewport, "height", {
      value: height,
      configurable: true,
    });
    viewport.dispatchEvent(new Event("resize"));
  }, height);
}

async function dragNoteDivider(
  page: Page,
  divider: Locator,
  delta: number,
  grabOffset = 0,
) {
  const bounds = await divider.boundingBox();
  assert.ok(bounds);
  const x = Math.round(bounds.x + bounds.width / 2);
  const y = Math.round(bounds.y + bounds.height / 2 + grabOffset);
  const client = await page.context().newCDPSession(page);
  try {
    await client.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x, y }],
    });
    for (const fraction of [0.25, 0.5, 0.75, 1]) {
      await client.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x, y: y + fraction * delta }],
      });
    }
    await client.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
  } finally {
    await client.detach();
  }
}

test("Chrome touch integrates a note split in the reader, keeps typing usable and restores comparison", async (t) => {
  const filler = Array.from(
    { length: 28 },
    (_, index) =>
      "Paragraphe " +
      (index + 1) +
      ". La rivière s’élargit entre les deux rives.",
  ).join("\n\n");
  const page = await openOfflineBook(
    t,
    true,
    source.replace("# Halte 1", filler + "\n\n# Halte 1"),
  );
  const comparison = page.locator("#reader-comparison-layout");
  await comparison
    .getByLabel("Disposition de comparaison", { exact: true })
    .tap();
  await comparison.getByRole("button", { name: "Haut / bas" }).tap();
  await page
    .locator('#reader-layout[data-comparison-view="secondary"]')
    .waitFor();
  const primary = page.locator("#reader-column");
  const consultation = page.locator("#reader-comparison-secondary");
  await consultation.getByText(selectedParagraph, { exact: true }).waitFor();
  const comparisonDivider = page.locator("#reader-comparison-divider");
  await comparisonDivider.press("ArrowUp");
  await primary.evaluate((pane) => {
    pane.scrollTop = 90;
  });
  await rangeText(
    consultation.getByText(selectedParagraph, { exact: true }),
    quote,
  );
  const initial = await comparisonSnapshot(page);
  assert.ok(initial.main > 0 && initial.main !== initial.secondary);
  await annotationTools(page).locator("#reader-selection-note").tap();
  const editor = noteEditor(page);
  const passage = editor.locator(".bookmark-note-passage");
  const field = noteField(page);
  const done = editor.getByRole("button", { name: "Terminé", exact: true });
  await editor.getByText(selectedParagraph, { exact: true }).waitFor();
  assert.equal(await page.locator("dialog[open]").count(), 0);
  assert.equal(await editor.getByRole("heading", { name: "Note" }).count(), 0);
  assert.equal(await done.innerText(), "");
  const header = page.locator("#site-header");
  await header.waitFor();
  await primary.waitFor({ state: "hidden" });
  await consultation.waitFor({ state: "hidden" });
  const headerBounds = await header.boundingBox();
  const passageBounds = await passage.boundingBox();
  assert.ok(headerBounds && passageBounds);
  assert.equal(
    await page.locator("#reader-toolbar > #reader-toc-panel").count(),
    1,
  );
  await page.locator("#reader-toc").waitFor({ state: "hidden" });
  assert.ok(passageBounds.width >= 290);
  assert.ok(
    Math.abs(passageBounds.y - headerBounds.y - headerBounds.height) < 14,
    "The passage begins immediately below the reading header.",
  );
  assert.equal(
    await field.evaluate((input) => document.activeElement === input),
    true,
  );
  const divider = editor.getByRole("separator", { name: "Hauteur du passage" });
  assert.equal(await divider.getAttribute("aria-orientation"), "horizontal");
  const dividerBounds = await divider.boundingBox();
  assert.ok(
    dividerBounds && dividerBounds.height >= 7 && dividerBounds.height <= 9,
  );
  const initialHeight = (await passage.boundingBox())!.height;
  await divider.press("ArrowDown");
  const keyboardHeight = (await passage.boundingBox())!.height;
  assert.ok(keyboardHeight > initialHeight);
  await dragNoteDivider(page, divider, -30);
  assert.ok((await passage.boundingBox())!.height < keyboardHeight);
  await passage.evaluate((pane) => {
    pane.scrollTop += 48;
  });
  assert.ok(await passage.evaluate((pane) => pane.scrollTop > 0));

  const compactHeight = 310;
  await field.focus();
  await fakeKeyboard(page, compactHeight);
  await page.waitForFunction((height) => {
    const editor = document.getElementById("reader-note-editor")!;
    const passage = editor.querySelector(".bookmark-note-passage")!;
    const field = editor.querySelector("textarea")!;
    const passageBounds = passage.getBoundingClientRect();
    const fieldBounds = field.getBoundingClientRect();
    const buttons = ["#reader-note-done", "#reader-note-close"].map(
      (selector) => editor.querySelector(selector)!.getBoundingClientRect(),
    );
    return (
      passageBounds.height >= 55 &&
      fieldBounds.height >= 38 &&
      buttons.every(
        ({ height, width, bottom }) =>
          height >= 40 &&
          width >= 40 &&
          Math.abs(fieldBounds.bottom - bottom) <= 14,
      ) &&
      Math.abs(
        fieldBounds.right - Math.max(...buttons.map(({ right }) => right)),
      ) <= 14 &&
      [passageBounds, fieldBounds, ...buttons].every(
        ({ top, bottom }) => top >= 0 && bottom <= height + 1,
      )
    );
  }, compactHeight);
  const compactPassageHeight = (await passage.boundingBox())!.height;
  await dragNoteDivider(page, divider, -18, 10);
  assert.ok((await passage.boundingBox())!.height < compactPassageHeight);
  assert.ok(
    await field.evaluate((input) => document.activeElement === input),
    "Touch resizing keeps the note field focused while the keyboard is open.",
  );
  const note = "Cette comparaison éclaire la lecture.";
  await field.fill(note);

  const reopened = await page.context().newPage();
  try {
    await reopened.goto(origin);
    await bookOpener(reopened, title).click();
    await openBookmarks(reopened);
    await annotationRows(reopened)
      .getByText(note, { exact: true })
      .waitFor({ timeout: 5000 });
  } finally {
    await reopened.close();
  }
  await done.tap();
  await editor.waitFor({ state: "hidden" });
  await primary.waitFor();
  await consultation.waitFor();
  assert.deepEqual(await comparisonSnapshot(page), initial);
});

test("Chrome keeps the wide outline beside the note and its close button saves or lets the reader retry", async (t) => {
  const page = await openOfflineBook(t, false);
  const outline = await openOutline(page);
  const toc = outline.locator("#reader-toc");
  const edition = noteEditor(page);
  const editorPane = edition.locator(".bookmark-note-passage");
  const close = edition.getByRole("button", { name: "Fermer la note" });
  const done = edition.getByRole("button", { name: "Terminé", exact: true });

  await selectQuote(page);
  await annotationTools(page).locator("#reader-selection-note").click();
  await editorPane.getByText(selectedParagraph, { exact: true }).waitFor();
  await toc.waitFor();
  const [outlineBounds, paneBounds, closeBounds, doneBounds] =
    await Promise.all([
      outline.boundingBox(),
      editorPane.boundingBox(),
      close.boundingBox(),
      done.boundingBox(),
    ]);
  assert.ok(outlineBounds && paneBounds && closeBounds && doneBounds);
  assert.ok(outlineBounds.x + outlineBounds.width <= paneBounds.x + 1);
  assert.ok(Math.abs(outlineBounds.y - paneBounds.y) <= 14);
  assert.ok(
    Math.abs(
      closeBounds.y + closeBounds.height - doneBounds.y - doneBounds.height,
    ) <= 4,
  );
  assert.ok(
    closeBounds.x >= doneBounds.x + doneBounds.width ||
      doneBounds.x >= closeBounds.x + closeBounds.width,
  );

  const route = page.url();
  const outlineDivider = page.getByRole("separator", {
    name: "Largeur du sommaire",
  });
  await outlineDivider.press("ArrowRight");
  assert.ok((await outline.boundingBox())!.width > outlineBounds.width);
  await toc.getByRole("button", { name: /^Halte 1(?: |$)/u }).click();
  await editorPane
    .getByText("Les marcheurs atteignent la halte 1.", { exact: true })
    .waitFor();
  assert.equal(page.url(), route);
  await noteField(page).focus();
  const note = "Une note conservée même en fermant par la croix.";
  await blockBookmarkWrites(page);
  await typeAndActivate(close, note);
  await edition.locator("#reader-note-status[data-error]").waitFor();
  assert.equal(await noteField(page).inputValue(), note);
  assert.equal(page.url(), route);
  await page.evaluate(() =>
    window.dispatchEvent(new Event("qa-allow-bookmark-writes")),
  );
  await close.click();
  await edition.waitFor({ state: "hidden" });
  await toc.waitFor();
  assert.equal(page.url(), route);
  const [header, originalPassage] = await Promise.all([
    page.locator("#site-header").boundingBox(),
    paragraph(page, selectedParagraph).boundingBox(),
  ]);
  assert.ok(header && originalPassage);
  assert.ok(
    originalPassage.y + originalPassage.height > header.y + header.height,
  );
  assert.ok(originalPassage.y < page.viewportSize()!.height);

  await page.locator("#reader-outline-toggle").click();
  await toc.waitFor({ state: "hidden" });
  await selectQuote(page);
  await annotationTools(page).locator("#reader-selection-note").click();
  await noteField(page).waitFor();
  assert.equal(await noteField(page).inputValue(), note);
  assert.equal(await outline.getAttribute("open"), null);
  await toc.waitFor({ state: "hidden" });
  await close.click();
  await edition.waitFor({ state: "hidden" });
  assert.equal(await outline.getAttribute("open"), null);
});

test("Chrome embeds notes below the sticky header without moving a scrolled reading position", async (t) => {
  const paragraphs = Array.from(
    { length: 28 },
    (_, index) => `Paragraphe préliminaire ${index + 1}.`,
  ).join("\n\n");
  const page = await openOfflineBook(
    t,
    false,
    source.replace("# La rive\n\n", `# La rive\n\n${paragraphs}\n\n`),
  );
  await selectQuote(page);
  const initialScroll = await page.evaluate(() => scrollY);
  assert.ok(initialScroll > 500);
  await annotationTools(page).locator("#reader-selection-note").click();
  const editor = noteEditor(page);
  const passage = editor.locator(".bookmark-note-passage");
  await passage.getByText(selectedParagraph, { exact: true }).waitFor();
  const [headerBounds, passageBounds] = await Promise.all([
    page.locator("#site-header").boundingBox(),
    passage.boundingBox(),
  ]);
  assert.ok(headerBounds && passageBounds);
  assert.ok(
    Math.abs(passageBounds.y - headerBounds.y - headerBounds.height) < 14,
    "The note starts below the sticky header from a scrolled position.",
  );
  await passage.evaluate((pane) => {
    pane.scrollTop += 60;
  });
  await finishNote(page);
  await paragraph(page, selectedParagraph).waitFor();
  assert.equal(await page.evaluate(() => scrollY), initialScroll);
});

function readingTab(page: Page, name: string) {
  return page
    .getByRole("navigation", { name: "Onglets de lecture" })
    .getByRole("button", { name, exact: true });
}

async function blockBookmarkWrites(page: Page) {
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (
      value: unknown,
      key?: IDBValidKey,
    ) {
      if (
        this.name === "preferences" &&
        Array.isArray(key) &&
        key[0] === "bookmarks"
      )
        throw new DOMException("Disque plein simulé", "QuotaExceededError");
      return put.call(this, value, key);
    };
    window.addEventListener(
      "qa-allow-bookmark-writes",
      () => {
        IDBObjectStore.prototype.put = put;
      },
      { once: true },
    );
  });
}

async function typeAndActivate(control: Locator, note: string) {
  await control.evaluate((button, text) => {
    const input =
      document.querySelector<HTMLTextAreaElement>("#reader-note-input")!;
    if (document.activeElement !== input)
      throw new Error("Le champ de note doit être actif.");
    input.value = text;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    // Both actions share a task so the autosave delay cannot elapse in between.
    (button as HTMLButtonElement).click();
  }, note);
}

for (const storageFailure of [false, true]) {
  test(
    storageFailure
      ? "Chrome blocks switching tabs after a failed note write and keeps the draft for retry"
      : "Chrome flushes the latest note before switching reading tabs offline",
    async (t) => {
      const page = await openOfflineBook(t, false);
      const library = readingTab(page, "Bibliothèque");
      const otherTitle = "Autre carnet pour le changement d’onglet";
      await library.click();
      await chooseImport(page, {
        name: `${otherTitle}.md`,
        mimeType: "text/markdown",
        buffer: Buffer.from("# Autre carnet\n\nLa promenade continue."),
      });
      await bookOpener(page, otherTitle).click();
      const other = readingTab(page, otherTitle);
      await other.waitFor();
      const original = readingTab(page, title);
      await original.click();
      await selectQuote(page);
      await annotationTools(page).locator("#reader-selection-note").click();
      await noteField(page).waitFor();
      const route = page.url();
      const note = "Dernière phrase écrite avant de changer d’onglet.";
      if (storageFailure) await blockBookmarkWrites(page);
      await typeAndActivate(other, note);

      if (storageFailure) {
        await noteEditor(page)
          .locator("#reader-note-status[data-error]")
          .waitFor();
        assert.equal(await noteField(page).inputValue(), note);
        assert.equal(await original.getAttribute("aria-current"), "page");
        assert.equal(page.url(), route);
        await page.evaluate(() =>
          window.dispatchEvent(new Event("qa-allow-bookmark-writes")),
        );
        await noteField(page).focus();
        await typeAndActivate(other, note);
      }

      await noteEditor(page).waitFor({ state: "hidden" });
      await page
        .locator("#fragment-preview")
        .getByText("La promenade continue.")
        .waitFor();
      assert.equal(await other.getAttribute("aria-current"), "page");
      await original.click();
      await paragraph(page, selectedParagraph).waitFor();
      await openBookmarks(page);
      await annotationRows(page).getByText(note, { exact: true }).waitFor();
      assert.equal(await annotationRows(page).count(), 1);
    },
  );
}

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
