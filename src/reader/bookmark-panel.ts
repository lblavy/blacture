import {
  resolveBookmark,
  resolveBookmarkSelection,
  type Bookmark,
  type BookmarkEdit,
  type BookmarkRecord,
  type BookmarkSelection,
  type BookmarkTarget,
} from "../domain/bookmarks";
import type { ReadingIndex, ReadingPosition } from "../domain/progress";
import { setStatusMessage } from "../status-message";
import {
  addBookmark,
  editBookmark,
  readBookmarks,
  readFragmentBatch,
  removeBookmark,
  type Manifest,
} from "../storage";
import type { BookmarkNoteSource } from "./bookmark-note-editor";
import { sameBookmarkSelection } from "./bookmark-selection";

export interface BookmarkPanelControls {
  panel: HTMLDetailsElement;
  resume: HTMLButtonElement;
  here: HTMLButtonElement;
  hereLabel: HTMLElement;
  target: HTMLElement;
  status: HTMLElement;
  list: HTMLUListElement;
  filters?: HTMLElement;
  scroll?: HTMLElement;
}

interface Book {
  key: string;
  manifest: Manifest;
}

interface Reading {
  index: ReadingIndex;
  firstUnread: ReadingPosition | undefined;
  complete: boolean;
}

interface BookmarkPanelActions {
  book: () => Book | undefined;
  reading: (book: Book, signal: AbortSignal) => Promise<Reading>;
  current: (book: Book, index: ReadingIndex) => BookmarkTarget | undefined;
  jump: (
    key: string,
    position: ReadingPosition,
    selection?: BookmarkSelection,
  ) => void;
  changed?: () => void;
  openNote?: (source: BookmarkNoteSource) => void;
}

interface BookmarkRow {
  mark: Bookmark;
  title: string;
  position?: ReadingPosition;
  selection?: BookmarkSelection;
  location: [fragment: number, block: number, offset: number];
}

type BookmarkFilter = "all" | "bookmarks" | "highlights" | "review";

type EditorialOrder = Map<string, Map<string, number>>;
type ReadBookmarkFragments = (
  key: string,
  ids: readonly string[],
  signal: AbortSignal,
) => Promise<{ id: string; blockIds: readonly string[] }[]>;

function sectionLocations(manifest: Manifest) {
  const locations = new Map<string, { title: string; order: number }>();
  for (const section of manifest.sections) {
    for (const fragment of section.fragmentIds)
      locations.set(fragment, { title: section.title, order: locations.size });
  }
  return locations;
}

function readingOrder(
  locations: ReturnType<typeof sectionLocations>,
  index: ReadingIndex,
  editorial: EditorialOrder,
  position: ReadingPosition | undefined,
  offset: number,
): BookmarkRow["location"] {
  if (!position) return [Infinity, -1, offset];
  const { fragmentId, blockId } = position;
  const blockOrder = editorial.get(fragmentId);
  const rank = blockOrder
    ? (blockOrder.get(blockId ?? "") ?? -1)
    : (index.fragments[fragmentId]?.findIndex(({ id }) => id === blockId) ??
      -1);
  return [locations.get(fragmentId)?.order ?? Infinity, rank, offset];
}

function compareOrder(a: BookmarkRow["location"], b: BookmarkRow["location"]) {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

function rowsForBook(
  book: Book,
  index: ReadingIndex,
  records: BookmarkRecord[],
  locations: ReturnType<typeof sectionLocations>,
  editorial: EditorialOrder,
) {
  const active = records.filter((record) => !record.deleted);
  return active
    .map((mark): BookmarkRow => {
      const position = resolveBookmark(mark, book.manifest.editionId, index);
      const selection = resolveBookmarkSelection(
        mark,
        book.manifest.editionId,
        index,
      );
      const location = position && locations.get(position.fragmentId);
      return {
        mark,
        title: location?.title || mark.title,
        ...(position === undefined ? {} : { position }),
        ...(selection === undefined ? {} : { selection }),
        location: readingOrder(
          locations,
          index,
          editorial,
          position,
          selection?.start.offset ?? 0,
        ),
      };
    })
    .sort(
      (a, b) =>
        compareOrder(a.location, b.location) || a.mark.clock - b.mark.clock,
    );
}

function needsEditorialOrder(
  position: ReadingPosition | undefined,
  index: ReadingIndex,
  editorial: EditorialOrder,
) {
  const block = position?.blockId;
  if (!position || !block || editorial.has(position.fragmentId)) return false;
  return !index.fragments[position.fragmentId]?.some(({ id }) => id === block);
}

async function loadEditorialOrder(
  key: string,
  ids: readonly string[],
  signal: AbortSignal,
  read: ReadBookmarkFragments,
  editorial: EditorialOrder,
) {
  const batchSize = 8;
  for (let first = 0; first < ids.length; first += batchSize) {
    const batch = await read(key, ids.slice(first, first + batchSize), signal);
    signal.throwIfAborted();
    for (const { id, blockIds } of batch)
      editorial.set(
        id,
        new Map(blockIds.map((block, index) => [block, index])),
      );
  }
}

function includesMark(mark: Bookmark, filter: BookmarkFilter) {
  switch (filter) {
    case "bookmarks":
      return !mark.selection;
    case "highlights":
      return Boolean(mark.highlighted);
    case "review":
      return Boolean(mark.toReview);
    default:
      return true;
  }
}

function samePosition(a: ReadingPosition | undefined, b: ReadingPosition) {
  return (
    a?.fragmentId === b.fragmentId &&
    a.blockId === b.blockId &&
    a.anchor === b.anchor
  );
}

function button(label: string, recordId: string, action: string) {
  const control = document.createElement("button");
  control.type = "button";
  control.setAttribute("aria-label", label);
  control.dataset.bookmarkId = recordId;
  control.dataset.bookmarkAction = action;
  return control;
}

function bookmarkTitle(title: string) {
  return title || "Passage sans titre";
}

export function mountBookmarkPanel(
  controls: BookmarkPanelControls,
  actions: BookmarkPanelActions,
  services: {
    read: typeof readBookmarks;
    add: typeof addBookmark;
    remove: typeof removeBookmark;
    edit?: typeof editBookmark;
    fragments?: ReadBookmarkFragments;
  } = {
    read: readBookmarks,
    add: addBookmark,
    remove: removeBookmark,
    edit: editBookmark,
  },
) {
  const { panel, resume, here, status, list, filters, scroll } = controls;
  const addRow = here.closest("li");
  addRow?.classList.add("bookmark-add-row");
  const listeners = new AbortController();
  let loading: AbortController | undefined;
  let reading: Reading | undefined;
  let currentBook: Book | undefined;
  let locations = new Map<string, { title: string; order: number }>();
  let editorial = new Map<string, Map<string, number>>();
  let rows: BookmarkRow[] = [];
  const openButtons = new Map<string, HTMLButtonElement>();
  let currentOpen: HTMLButtonElement | undefined;
  let filter: BookmarkFilter = "all";
  let centeredFor: string | undefined;
  let requestedMark: { key: string; id: string } | undefined;
  let writing = Promise.resolve();
  let writingNow = false;
  let writeFailure: { key: string; error: unknown } | undefined;

  controls.hereLabel.textContent = "Ajouter un signet ici";
  here.hidden = true;

  function renderCurrent() {
    const target = currentTarget();
    const bookmark = target && bookmarkAt(target);
    const requested = requestedMark && openButtons.get(requestedMark.id);
    const open = requested ?? (bookmark && openButtons.get(bookmark.id));
    highlight(open);
    const actionable = filter === "all" || filter === "bookmarks";
    renderAdd(!requested && !bookmark && actionable ? target : undefined);
  }

  function centerCurrent(key: string) {
    if (!scroll || centeredFor === key) return;
    centeredFor = key;
    const row = currentOpen?.closest("li") ?? addRow;
    if (!row?.isConnected || row.hidden) return;
    const bounds = row.getBoundingClientRect();
    scroll.scrollTop +=
      bounds.top -
      scroll.getBoundingClientRect().top -
      (scroll.clientHeight - bounds.height) / 2;
  }

  function highlight(open: HTMLButtonElement | undefined) {
    if (open === currentOpen) return;
    currentOpen?.removeAttribute("aria-current");
    open?.setAttribute("aria-current", "location");
    currentOpen = open;
  }

  function renderAdd(target: BookmarkTarget | undefined) {
    const label = target
      ? [target.title, target.excerpt].filter(Boolean).join(" · ")
      : "";
    if (controls.target.textContent !== label)
      controls.target.textContent = label;
    if (!target && document.activeElement === here) focusCurrent();
    here.hidden = !target;
    here.disabled = writingNow || !target;
    if (target) here.setAttribute("aria-current", "location");
    else here.removeAttribute("aria-current");
    if (!addRow) return;
    addRow.hidden = !target;
    if (target) placeAddRow(target, addRow);
  }

  function focusCurrent() {
    if (currentOpen && !currentOpen.disabled)
      currentOpen.focus({ preventScroll: true });
    else panel.querySelector("summary")?.focus({ preventScroll: true });
  }

  function placeAddRow(target: BookmarkTarget, row: HTMLLIElement) {
    if (!reading) return;
    const location = readingOrder(
      locations,
      reading.index,
      editorial,
      target.position,
      target.selection?.start.offset ?? 0,
    );
    const next = rows.find(
      (entry) =>
        openButtons.has(entry.mark.id) &&
        compareOrder(entry.location, location) > 0,
    );
    const before = next && openButtons.get(next.mark.id)?.closest("li");
    moveAddRow(row, before ?? null);
  }

  function moveAddRow(row: HTMLLIElement, before: HTMLLIElement | null) {
    if (row.parentElement === list && row.nextElementSibling === before) return;
    const focused = document.activeElement === here;
    list.insertBefore(row, before);
    if (focused) here.focus({ preventScroll: true });
  }

  function bookmarkAt(target: BookmarkTarget) {
    const matching = rows.filter((row) =>
      samePosition(row.position, target.position),
    );
    const selected =
      target.selection &&
      matching.find(({ selection }) =>
        sameBookmarkSelection(selection, target.selection),
      );
    return (selected ?? matching.find(({ mark }) => !mark.selection))?.mark;
  }

  function currentTarget() {
    if (!currentBook || !reading) return;
    return actions.current(currentBook, reading.index);
  }

  function jump(position: ReadingPosition, selection?: BookmarkSelection) {
    if (!currentBook || writingNow) return;
    requestedMark = undefined;
    centeredFor = undefined;
    panel.open = false;
    if (selection) actions.jump(currentBook.key, position, selection);
    else actions.jump(currentBook.key, position);
  }

  function renderOpen({ mark, title, position, selection }: BookmarkRow) {
    const label = bookmarkTitle(title);
    const open = button(label, mark.id, "open");
    open.className = "bookmark-open";
    openButtons.set(mark.id, open);
    const heading = document.createElement("strong");
    heading.textContent = label;
    const excerpt = document.createElement("small");
    excerpt.id = `bookmark-excerpt-${mark.id}`;
    excerpt.textContent = mark.selection?.quote ?? mark.excerpt;
    open.setAttribute("aria-describedby", excerpt.id);
    open.append(heading, excerpt);
    if (position) {
      open.disabled = writingNow;
      open.addEventListener("click", () => jump(position, selection));
    } else {
      open.disabled = true;
      const missing = document.createElement("span");
      missing.textContent = "Emplacement introuvable";
      open.append(missing);
    }
    return open;
  }

  function renderRemove(mark: Bookmark, label: string) {
    const remove = button(`Supprimer le signet : ${label}`, mark.id, "remove");
    remove.setAttribute("aria-describedby", `bookmark-excerpt-${mark.id}`);
    remove.className = "bookmark-delete";
    remove.title = remove.getAttribute("aria-label")!;
    const namespace = "http://www.w3.org/2000/svg";
    const icon = document.createElementNS(namespace, "svg");
    const path = document.createElementNS(namespace, "path");
    icon.setAttribute("viewBox", "0 0 24 24");
    icon.setAttribute("aria-hidden", "true");
    icon.setAttribute("focusable", "false");
    path.setAttribute("d", "M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5");
    icon.append(path);
    remove.append(icon);
    remove.disabled = writingNow;
    remove.addEventListener("click", () => removeMark(mark.id));
    return remove;
  }

  function rowAction(
    mark: Bookmark,
    label: string,
    action: string,
    run: () => void,
    text = label,
  ) {
    const control = button(label, mark.id, action);
    control.textContent = text;
    control.disabled = writingNow;
    control.addEventListener("click", run);
    return control;
  }

  function renderActions(row: BookmarkRow) {
    const { mark, title } = row;
    const group = document.createElement("div");
    group.className = "bookmark-row-actions";
    if (actions.openNote)
      group.append(
        rowAction(
          mark,
          mark.note ? "Modifier la note" : "Ajouter une note",
          "note",
          () => openNote(row),
          mark.note ? "Modifier" : "Note",
        ),
      );
    group.append(
      rowAction(
        mark,
        mark.toReview ? "Marquer comme traité" : "À traiter",
        "review",
        () => {
          editMark(mark.id, { toReview: !mark.toReview });
        },
        mark.toReview ? "Traité" : "À traiter",
      ),
    );
    if (mark.highlighted)
      group.append(
        rowAction(
          mark,
          "Enlever le surlignage",
          "highlight",
          () => editMark(mark.id, { highlighted: false }),
          "Désurligner",
        ),
      );
    group.append(renderRemove(mark, bookmarkTitle(title)));
    return group;
  }

  function openNote({ mark, position, selection }: BookmarkRow) {
    if (!currentBook || !actions.openNote) return;
    const quote = selection ?? mark.selection;
    const { editionId, sectionId, title, excerpt } = mark;
    panel.open = false;
    actions.openNote({
      book: currentBook,
      target: {
        editionId: position ? currentBook.manifest.editionId : editionId,
        sectionId,
        title,
        excerpt,
        position: position ?? mark.position,
        ...(quote && { selection: quote }),
      },
      existing: mark,
    });
  }

  function renderRow(rowData: BookmarkRow) {
    const row = document.createElement("li");
    row.className = "bookmark-row";
    row.append(renderOpen(rowData));
    if (rowData.mark.note) {
      const note = document.createElement("p");
      note.className = "bookmark-note";
      note.textContent = rowData.mark.note;
      row.append(note);
    }
    row.append(renderActions(rowData));
    return row;
  }

  function renderList() {
    const focused = document.activeElement;
    const previous =
      focused instanceof HTMLElement && list.contains(focused)
        ? focused.dataset
        : undefined;
    renderRows();
    if (previous) restoreFocus(previous.bookmarkId, previous.bookmarkAction);
  }

  function renderRows() {
    const scrollTop = scroll?.scrollTop ?? 0;
    openButtons.clear();
    list.replaceChildren(
      ...rows.filter(({ mark }) => includesMark(mark, filter)).map(renderRow),
    );
    renderCurrent();
    if (scroll) scroll.scrollTop = scrollTop;
  }

  function restoreFocus(id: string | undefined, action: string | undefined) {
    const successor =
      [...list.querySelectorAll("button")].find(
        (item) =>
          item.dataset.bookmarkId === id &&
          item.dataset.bookmarkAction === action,
      ) ?? openButtons.get(id ?? "");
    if (successor && !successor.disabled) {
      successor.focus({ preventScroll: true });
      return successor;
    }
    if (!here.disabled) here.focus({ preventScroll: true });
    else panel.querySelector("summary")?.focus({ preventScroll: true });
    return undefined;
  }

  function renderReading(book: Book, data: Reading) {
    const position = data.firstUnread;
    const section = position && locations.get(position.fragmentId)?.title;
    resume.textContent = section
      ? `Continuer ma lecture · ${section}`
      : "Continuer ma lecture";
    resume.hidden = !position;
    if (writeFailure?.key === book.key) {
      setStatusMessage(status, "Impossible d’enregistrer les signets.", true);
      return;
    }
    setStatusMessage(
      status,
      position
        ? ""
        : data.complete
          ? "Ouvrage terminé"
          : "Aucun passage à reprendre.",
    );
  }

  function render() {
    renderList();
    resume.disabled = writingNow;
  }

  function stillCurrent(book: Book, signal: AbortSignal) {
    return !signal.aborted && panel.open && actions.book()?.key === book.key;
  }

  async function orderedRows(
    book: Book,
    index: ReadingIndex,
    records: BookmarkRecord[],
    signal: AbortSignal,
  ) {
    if (currentBook?.key !== book.key) editorial = new Map();
    const tentative = rowsForBook(book, index, records, locations, editorial);
    const positions = tentative.map(({ position }) => position);
    positions.push(actions.current(book, index)?.position);
    const ids = new Set(
      positions.flatMap((position) =>
        position && needsEditorialOrder(position, index, editorial)
          ? [position.fragmentId]
          : [],
      ),
    );
    if (!ids.size) return tentative;
    await loadEditorialOrder(
      book.key,
      [...ids],
      signal,
      services.fragments ?? readFragmentBatch,
      editorial,
    );
    return rowsForBook(book, index, records, locations, editorial);
  }

  async function refresh() {
    const book = actions.book();
    if (!panel.open || !book) return;
    loading?.abort();
    const request = new AbortController();
    loading = request;
    if (!currentBook) setStatusMessage(status, "Chargement des signets…");
    try {
      await writing;
      const [data, records] = await Promise.all([
        actions.reading(book, request.signal),
        services.read(book.manifest.workId, request.signal),
      ]);
      if (!stillCurrent(book, request.signal)) return;
      locations = sectionLocations(book.manifest);
      const sorted = await orderedRows(
        book,
        data.index,
        records,
        request.signal,
      );
      if (!stillCurrent(book, request.signal)) return;
      currentBook = book;
      reading = data;
      rows = sorted;
      selectRequestedFilter(book);
      renderReading(book, data);
      render();
      centerCurrent(book.key);
    } catch {
      if (!request.signal.aborted)
        setStatusMessage(status, "Impossible de charger les signets.", true);
    } finally {
      if (loading === request) loading = undefined;
    }
  }

  function selectRequestedFilter(book: Book) {
    if (requestedMark?.key !== book.key) {
      requestedMark = undefined;
      return;
    }
    const row = rows.find(({ mark }) => mark.id === requestedMark?.id);
    if (row && !includesMark(row.mark, filter)) setFilter("all");
  }

  async function showMark(id: string) {
    const book = actions.book();
    if (!book) return;
    requestedMark = { key: book.key, id };
    centeredFor = undefined;
    panel.open = true;
    await refresh();
  }

  function change(save: (workId: string) => Promise<BookmarkRecord[]>) {
    if (!currentBook || !reading || writingNow) return;
    const book = currentBook;
    const index = reading.index;
    loading?.abort();
    writeFailure = undefined;
    writingNow = true;
    // Keep the focused row mounted while writing and replace it after the commit.
    resume.disabled = true;
    writing = writing.then(async () => {
      try {
        const records = await save(book.manifest.workId);
        applySavedRecords(book, index, records);
        actions.changed?.();
      } catch (error) {
        reportWriteFailure(book, error);
      } finally {
        writingNow = false;
        if (currentBook?.key === book.key) render();
      }
    });
  }

  function reportWriteFailure(book: Book, error: unknown) {
    writeFailure = { key: book.key, error };
    if (currentBook?.key === book.key)
      setStatusMessage(status, "Impossible d’enregistrer les signets.", true);
  }

  function applySavedRecords(
    book: Book,
    index: ReadingIndex,
    records: BookmarkRecord[],
  ) {
    if (currentBook?.key !== book.key || !reading) return;
    rows = rowsForBook(book, index, records, locations, editorial);
    renderReading(book, reading);
  }

  function removeMark(id: string) {
    change((workId) => services.remove(workId, id));
  }

  function editMark(id: string, edit: BookmarkEdit) {
    change((workId) => (services.edit ?? editBookmark)(workId, id, edit));
  }

  function addCurrent() {
    const target = currentTarget();
    if (!target || bookmarkAt(target)) return;
    const { editionId, sectionId, title, excerpt, position } = target;
    change((workId) =>
      services.add(workId, { editionId, sectionId, title, excerpt, position }),
    );
  }

  function close() {
    loading?.abort();
    panel.open = false;
    currentBook = undefined;
    reading = undefined;
    rows = [];
    requestedMark = undefined;
    centeredFor = undefined;
    openButtons.clear();
    currentOpen = undefined;
    list.replaceChildren();
    resume.hidden = true;
    here.hidden = true;
    here.disabled = true;
    controls.target.textContent = "";
    setStatusMessage(status, "");
  }

  const eventOptions = { signal: listeners.signal };
  const filterButtons = [
    ...(filters?.querySelectorAll<HTMLButtonElement>(
      "[data-bookmark-filter]",
    ) ?? []),
  ];
  function setFilter(value: BookmarkFilter) {
    filter = value;
    for (const item of filterButtons)
      item.setAttribute(
        "aria-pressed",
        String(item.dataset.bookmarkFilter === filter),
      );
  }

  setFilter(filter);
  for (const control of filterButtons) {
    control.addEventListener(
      "click",
      () => {
        requestedMark = undefined;
        setFilter(control.dataset.bookmarkFilter as BookmarkFilter);
        renderList();
      },
      eventOptions,
    );
  }
  panel.addEventListener(
    "toggle",
    () => {
      if (panel.open) {
        if (!loading || loading.signal.aborted) void refresh();
      } else {
        requestedMark = undefined;
        loading?.abort();
        centeredFor = undefined;
      }
    },
    eventOptions,
  );
  resume.addEventListener(
    "click",
    () => {
      if (reading?.firstUnread) jump(reading.firstUnread);
    },
    eventOptions,
  );
  here.addEventListener("click", addCurrent, eventOptions);
  for (const event of ["scroll", "resize"])
    window.addEventListener(
      event,
      () => {
        if (panel.open) renderCurrent();
      },
      { ...eventOptions, passive: true },
    );

  return {
    refresh,
    showMark,
    close,
    async settled() {
      const pending = writingNow;
      await writing;
      if (pending && writeFailure) throw writeFailure.error;
    },
    dispose() {
      close();
      listeners.abort();
    },
  };
}
