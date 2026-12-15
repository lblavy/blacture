import {
  type Bookmark,
  type BookmarkEdit,
  type BookmarkRecord,
  type BookmarkSelection,
  type BookmarkTarget,
} from "../domain/bookmarks";
import {
  editBookmark,
  readBookmarks,
  readReadingIndex,
  saveBookmarkAnnotation,
  type Manifest,
} from "../storage";
import { setStatusMessage } from "../status-message";
import { positionSelectionToolbar } from "./bookmark-annotation-popup";
import {
  mountBookmarkMarks,
  paintHighlight,
  positionBookmark,
  type BookmarkMarkSurface,
} from "./bookmark-marks";
import {
  captureBookmarkSelection,
  restoreBookmarkRange,
} from "./bookmark-selection";
import { openContainingDetails } from "./references";
import {
  listenReadingScroll,
  readingScrollOffset,
  readingViewport,
  scrollReadingBy,
} from "./viewport";
import "./bookmark-context.css";

export interface BookmarkAnnotationControls {
  tools: HTMLElement;
  highlight: HTMLButtonElement;
  review: HTMLButtonElement;
  note: HTMLButtonElement;
  show: HTMLButtonElement;
  choices: HTMLElement;
  status: HTMLElement;
  markers: HTMLElement;
}

export interface BookmarkNoteContext {
  contents: HTMLElement;
  target: BookmarkTarget;
  bookmark?: Bookmark;
}

interface AnnotationReader {
  contents: HTMLElement;
  header: HTMLElement;
  book: () => { key: string; manifest: Manifest } | undefined;
  target: (selection: BookmarkSelection) => BookmarkTarget | undefined;
  changed: () => void;
  showMark: (id: string) => void;
  consultation?: BookmarkMarkSurface;
  openNote?: (source: BookmarkNoteContext) => void;
}

const visited = "reader-bookmark-visited";
const activeHighlight = "reader-bookmark-active";

interface PickedSelection {
  contents: HTMLElement;
  selection: BookmarkSelection;
}

interface ActiveMarks {
  contents: HTMLElement;
  ids: string[];
}

function scrollToRange(
  range: Range,
  contents: HTMLElement,
  header: HTMLElement,
) {
  openContainingDetails(range.startContainer);
  openContainingDetails(range.endContainer);
  const rect = range.getClientRects()[0];
  if (!rect) return false;
  const table = range.startContainer.parentElement?.closest(".reader-table");
  if (table) {
    const bounds = table.getBoundingClientRect();
    if (rect.left < bounds.left || rect.right > bounds.right)
      table.scrollLeft += rect.left - bounds.left;
  }
  const { top, bottom } = readingViewport(contents, header);
  scrollReadingBy(contents, rect.top - (top + bottom) / 2);
  return true;
}

function markNeedsIndex(record: BookmarkRecord, editionId: string) {
  return !record.deleted && record.portable && record.editionId !== editionId;
}

export function mountBookmarkAnnotations(
  controls: BookmarkAnnotationControls,
  reader: AnnotationReader,
) {
  const { contents, header } = reader;
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  const surfaces: BookmarkMarkSurface[] = [
    { contents, markers: controls.markers },
  ];
  if (reader.consultation) surfaces.push(reader.consultation);
  const reviewLabel = controls.review.querySelector(
    "[data-annotation-review-label]",
  );
  const marks = mountBookmarkMarks(
    surfaces,
    {
      openMarker(id) {
        clearSelection();
        reader.showMark(id);
      },
      activate: activateMarks,
      repaint: renderActive,
    },
    listeners.signal,
  );
  let reading: AbortController | undefined;
  let editionKey: string | undefined;
  let readingMarks: Promise<void> | undefined;
  let loaded = false;
  let picked: PickedSelection | undefined;
  let pressed: { button: Element; picked: PickedSelection } | undefined;
  let active: ActiveMarks | undefined;
  let revealed: BookmarkSelection | undefined;
  let revealScroll = 0;
  let writing: Promise<void> = Promise.resolve();
  let feedback: number | undefined;
  let toolbarFrame: number | undefined;
  let reviewing = false;

  function displayStatus(message: string, failed = false) {
    window.clearTimeout(feedback);
    setStatusMessage(controls.status, message, failed);
    feedback = message
      ? window.setTimeout(() => setStatusMessage(controls.status, ""), 3500)
      : undefined;
  }

  function clearSelection() {
    picked = undefined;
    pressed = undefined;
    revealed = undefined;
    clearActive();
    hideToolbar();
    paintHighlight(visited, []);
  }

  function clearActive() {
    active = undefined;
    paintHighlight(activeHighlight, []);
    controls.choices.replaceChildren();
    delete controls.tools.dataset.bookmarkId;
  }

  function hideToolbar() {
    controls.tools.hidden = true;
    controls.tools.removeAttribute("data-anchored");
    delete controls.tools.dataset.annotationMode;
  }

  function clear() {
    reading?.abort();
    editionKey = undefined;
    loaded = false;
    clearSelection();
    marks.update([]);
    displayStatus("");
  }

  function scheduleToolbarPosition() {
    if (controls.tools.hidden || toolbarFrame !== undefined) return;
    toolbarFrame = window.requestAnimationFrame(() => {
      toolbarFrame = undefined;
      positionToolbar();
    });
  }

  function positionedMarks() {
    const current = active;
    return (
      current?.ids.flatMap((id) => {
        const position = marks.get(current.contents, id);
        return position ? [position] : [];
      }) ?? []
    );
  }

  function positionToolbar() {
    if (controls.tools.hidden) return;
    const current = active;
    if (current) {
      const visible = positionedMarks().some(({ range }) =>
        positionSelectionToolbar(
          controls.tools,
          header,
          range,
          current.contents,
        ),
      );
      if (!visible) clearSelection();
      return;
    }
    const selection = document.getSelection();
    if (picked && selection?.rangeCount)
      positionSelectionToolbar(
        controls.tools,
        header,
        selection.getRangeAt(0),
        picked.contents,
      );
  }

  function setReviewLabel(label: string, accessible: string) {
    if (reviewLabel) reviewLabel.textContent = label;
    controls.review.setAttribute("aria-label", accessible);
  }

  function showToolbar(mode: "selection" | "bookmark" | "overlap") {
    controls.tools.hidden = false;
    controls.tools.dataset.annotationMode = mode;
    controls.tools.setAttribute(
      "aria-label",
      mode === "selection" ? "Annoter la sélection" : "Actions du signet",
    );
    controls.highlight.hidden = mode !== "selection";
    controls.review.hidden = mode === "overlap";
    controls.note.hidden = mode === "overlap" || !reader.openNote;
    controls.show.hidden = mode !== "bookmark";
    controls.choices.hidden = mode !== "overlap";
    scheduleToolbarPosition();
  }

  function chooseOne(id: string) {
    if (!active?.ids.includes(id)) return;
    active.ids = [id];
    renderActive();
    const first = controls.note.hidden ? controls.review : controls.note;
    first.focus({ preventScroll: true });
  }

  function renderChoices(matches: ReturnType<typeof positionedMarks>) {
    const label = document.createElement("p");
    label.textContent = `${matches.length} signets`;
    const choices = matches.map(({ mark: { bookmark, selection } }) => {
      const option = document.createElement("button");
      option.type = "button";
      option.dataset.bookmarkChoice = bookmark.id;
      const quote = selection?.quote.trim().replace(/\s+/gu, " ");
      option.textContent =
        quote && quote.length > 200
          ? `${quote.slice(0, 130).trimEnd()}… ${quote.slice(-60).trimStart()}`
          : quote || bookmark.excerpt || bookmark.title || "Passage";
      return option;
    });
    controls.choices.replaceChildren(label, ...choices);
  }

  function renderActive() {
    if (!active) return;
    const positions = positionedMarks();
    const [position] = positions;
    if (!position) {
      clearSelection();
      return;
    }
    if (positions.length > 1) {
      paintHighlight(activeHighlight, []);
      renderChoices(positions);
      showToolbar("overlap");
      return;
    }
    const { bookmark } = position.mark;
    active.ids = [bookmark.id];
    controls.tools.dataset.bookmarkId = bookmark.id;
    controls.note.setAttribute(
      "aria-label",
      bookmark.note ? "Modifier la note" : "Ajouter une note",
    );
    setReviewLabel(
      bookmark.toReview ? "Traité" : "À traiter",
      bookmark.toReview
        ? "Marquer le signet comme traité"
        : "Mettre le signet à traiter",
    );
    paintHighlight(activeHighlight, [position.range], 3);
    showToolbar("bookmark");
  }

  function activateMarks(surface: HTMLElement, ids: string[]) {
    clearSelection();
    active = { contents: surface, ids };
    renderActive();
  }

  function findSelection(range: Range) {
    for (const { contents: surface } of surfaces) {
      const selection = captureBookmarkSelection(surface, range);
      if (selection) return { contents: surface, selection };
    }
    return undefined;
  }

  function noteLabel(selection: BookmarkSelection) {
    return marks.findExact(selection)?.note
      ? "Modifier la note"
      : "Ajouter une note";
  }

  function selectionChanged() {
    const selection = document.getSelection();
    picked = selection?.rangeCount
      ? findSelection(selection.getRangeAt(0))
      : undefined;
    if (selection && !selection.isCollapsed) clearActive();
    const saved = picked ?? pressed?.picked;
    if (saved) {
      controls.note.setAttribute("aria-label", noteLabel(saved.selection));
      setReviewLabel("À traiter", "Mettre la sélection à traiter");
      showToolbar("selection");
    } else if (!active) hideToolbar();
  }

  function refresh() {
    const book = reader.book();
    if (!book) return Promise.resolve();
    const controller = new AbortController();
    reading?.abort();
    reading = controller;
    if (editionKey !== book.key) loaded = false;
    editionKey = book.key;
    readingMarks = loadMarks(book, controller);
    return readingMarks;
  }

  async function loadMarks(
    book: { key: string; manifest: Manifest },
    controller: AbortController,
  ) {
    const { editionId, workId } = book.manifest;
    try {
      const records = await readBookmarks(workId, controller.signal);
      const old = records.some((record) => markNeedsIndex(record, editionId));
      const index = old
        ? await readReadingIndex(book.key, book.manifest, controller.signal)
        : undefined;
      controller.signal.throwIfAborted();
      loaded = true;
      marks.update(
        records.flatMap((record) => {
          const mark =
            !record.deleted && positionBookmark(record, editionId, index);
          return mark ? [mark] : [];
        }),
      );
    } catch (error) {
      if (!controller.signal.aborted)
        displayStatus(
          error instanceof Error ? error.message : "Signets indisponibles.",
          true,
        );
    }
  }

  function open() {
    if (reader.book()?.key !== editionKey) void refresh();
  }

  function activate(edit: BookmarkEdit, message: string) {
    const selection = (pressed?.picked ?? picked)?.selection;
    if (!selection) return;
    const key = reader.book()?.key;
    const target = reader.target(selection);
    clearSelection();
    if (!key || !target) return;
    document.getSelection()?.removeAllRanges();
    writing = writing.then(async () => {
      try {
        await saveBookmarkAnnotation(key, target, edit);
        reader.changed();
        if (reader.book()?.key === key) displayStatus(message);
      } catch (error) {
        if (reader.book()?.key === key)
          displayStatus(
            error instanceof Error ? error.message : "Signet non enregistré.",
            true,
          );
      }
    });
  }

  function currentMark() {
    if (!active || active.ids.length !== 1) return;
    return marks.get(active.contents, active.ids[0]!)?.mark;
  }

  function toggleReview() {
    const mark = currentMark();
    if (!mark) {
      activate({ toReview: true }, "Passage ajouté aux signets à traiter.");
      return;
    }
    const book = reader.book();
    if (!book || reviewing) return;
    const toReview = !mark.bookmark.toReview;
    reviewing = true;
    controls.review.disabled = true;
    writing = writing.then(async () => {
      try {
        await editBookmark(book.manifest.workId, mark.bookmark.id, {
          toReview,
        });
        reader.changed();
        if (reader.book()?.key === book.key) await refresh();
      } catch (error) {
        if (reader.book()?.key === book.key)
          displayStatus(
            error instanceof Error ? error.message : "Signet non enregistré.",
            true,
          );
      } finally {
        reviewing = false;
        controls.review.disabled = false;
      }
    });
  }

  function openSelectedNote() {
    const mark = currentMark();
    const book = reader.book();
    if (!book) return;
    if (active && mark?.selection) {
      startNote(active.contents, mark.selection, mark.bookmark);
      return;
    }
    const selection = pressed?.picked ?? picked;
    if (!selection) return;
    if (loaded || !readingMarks) {
      startNote(selection.contents, selection.selection);
      return;
    }
    void readingMarks.then(() => {
      const current = pressed?.picked ?? picked;
      if (reader.book()?.key === book.key && loaded && current === selection)
        startNote(selection.contents, selection.selection);
    });
  }

  function startNote(
    surface: HTMLElement,
    selection: BookmarkSelection,
    existing?: Bookmark,
  ) {
    const target = reader.target(selection);
    if (!target || !reader.openNote) return;
    const bookmark = existing ?? marks.findExact(selection);
    clearSelection();
    document.getSelection()?.removeAllRanges();
    reader.openNote({
      contents: surface,
      target,
      ...(bookmark ? { bookmark } : {}),
    });
  }

  function openBookmark() {
    const current = currentMark();
    if (!current) return;
    clearSelection();
    reader.showMark(current.bookmark.id);
  }

  function reveal(selection: BookmarkSelection) {
    const range = restoreBookmarkRange(contents, selection);
    if (!range || !scrollToRange(range, contents, header)) return false;
    paintHighlight(visited, [range], 2);
    revealed = selection;
    revealScroll = readingScrollOffset(contents);
    return true;
  }

  function clearVisitedAfterScroll() {
    if (
      revealed &&
      Math.abs(revealScroll - readingScrollOffset(contents)) > 8
    ) {
      revealed = undefined;
      paintHighlight(visited, []);
    }
  }

  function panelChanged() {
    paintHighlight(visited, []);
    return refresh();
  }

  function releaseAction(event: Event) {
    if (
      !pressed ||
      (event.target instanceof Node && pressed.button.contains(event.target))
    )
      return;
    pressed = undefined;
    selectionChanged();
  }

  document.addEventListener("selectionchange", selectionChanged, options);
  document.addEventListener("pointerup", releaseAction, options);
  for (const { contents: surface } of surfaces)
    listenReadingScroll(
      surface,
      () => {
        if (surface === contents) clearVisitedAfterScroll();
        scheduleToolbarPosition();
      },
      listeners.signal,
    );
  window.addEventListener("resize", scheduleToolbarPosition, options);
  window.visualViewport?.addEventListener(
    "scroll",
    scheduleToolbarPosition,
    options,
  );
  window.visualViewport?.addEventListener(
    "resize",
    scheduleToolbarPosition,
    options,
  );

  controls.tools.addEventListener(
    "pointerdown",
    (event) => {
      if (!picked || !(event.target instanceof Element)) return;
      const button = event.target.closest("button");
      if (!button) return;
      pressed = { button, picked };
      event.preventDefault();
    },
    options,
  );
  controls.tools.addEventListener(
    "pointercancel",
    () => {
      pressed = undefined;
      selectionChanged();
    },
    options,
  );
  controls.highlight.addEventListener(
    "click",
    () => activate({ highlighted: true }, "Passage surligné."),
    options,
  );
  controls.review.addEventListener("click", toggleReview, options);
  controls.note.addEventListener("click", openSelectedNote, options);
  controls.show.addEventListener("click", openBookmark, options);
  controls.choices.addEventListener(
    "click",
    ({ target }) => {
      const choice =
        target instanceof Element &&
        target.closest<HTMLElement>("[data-bookmark-choice]");
      if (choice && choice.dataset.bookmarkChoice)
        chooseOne(choice.dataset.bookmarkChoice);
    },
    options,
  );
  document.addEventListener(
    "click",
    ({ target }) => {
      if (active && target instanceof Node && !controls.tools.contains(target))
        clearSelection();
    },
    options,
  );
  document.addEventListener(
    "keydown",
    ({ key }) => {
      if (key === "Escape" && active) clearSelection();
    },
    options,
  );

  return {
    open,
    refresh,
    panelChanged,
    clear,
    clearSelection,
    reveal,
    current: () => picked?.selection ?? revealed,
    settled: () => writing,
    dispose() {
      clear();
      if (toolbarFrame !== undefined) window.cancelAnimationFrame(toolbarFrame);
      marks.dispose();
      listeners.abort();
    },
  };
}
