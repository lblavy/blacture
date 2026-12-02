import {
  resolveBookmark,
  type Bookmark,
  type BookmarkRecord,
  type BookmarkTarget,
} from "../domain/bookmarks";
import type { ReadingIndex, ReadingPosition } from "../domain/progress";
import { setStatusMessage } from "../status-message";
import {
  addBookmark,
  readBookmarks,
  removeBookmark,
  type Manifest,
} from "../storage";

export interface BookmarkPanelControls {
  panel: HTMLDetailsElement;
  resume: HTMLButtonElement;
  here: HTMLButtonElement;
  hereLabel: HTMLElement;
  target: HTMLElement;
  status: HTMLElement;
  list: HTMLUListElement;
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
  jump: (key: string, position: ReadingPosition) => void;
  changed?: () => void;
}

interface BookmarkRow {
  mark: Bookmark;
  title: string;
  position?: ReadingPosition;
  order: number;
  blockOrder: number;
}

function sectionLocations(manifest: Manifest) {
  const locations = new Map<string, { title: string; order: number }>();
  for (const section of manifest.sections) {
    for (const fragment of section.fragmentIds)
      locations.set(fragment, { title: section.title, order: locations.size });
  }
  return locations;
}

function rowsForBook(
  book: Book,
  index: ReadingIndex,
  records: BookmarkRecord[],
) {
  const locations = sectionLocations(book.manifest);
  const active = records.filter((record) => !record.deleted);
  return active
    .map((mark): BookmarkRow => {
      const position = resolveBookmark(mark, book.manifest.editionId, index);
      const location = position && locations.get(position.fragmentId);
      return {
        mark,
        title: location?.title || mark.title,
        ...(position === undefined ? {} : { position }),
        order: location?.order ?? Infinity,
        blockOrder: position
          ? (index.fragments[position.fragmentId]?.findIndex(
              ({ id }) => id === position.blockId,
            ) ?? -1)
          : -1,
      };
    })
    .sort(
      (a, b) =>
        a.order - b.order ||
        a.blockOrder - b.blockOrder ||
        a.mark.clock - b.mark.clock,
    );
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
  services = { read: readBookmarks, add: addBookmark, remove: removeBookmark },
) {
  const { panel, resume, here, status, list } = controls;
  const listeners = new AbortController();
  let loading: AbortController | undefined;
  let reading: Reading | undefined;
  let currentBook: Book | undefined;
  let rows: BookmarkRow[] = [];
  const openButtons = new Map<string, HTMLButtonElement>();
  let currentOpen: HTMLButtonElement | undefined;
  let writing = Promise.resolve();
  let writingNow = false;
  let writeFailure: { key: string; error: unknown } | undefined;

  controls.hereLabel.textContent = "Ajouter un signet ici";
  here.hidden = true;

  function renderCurrent() {
    const target = currentTarget();
    const bookmark = target && bookmarkAt(target.position);
    highlight(bookmark && openButtons.get(bookmark.id));
    renderAdd(bookmark ? undefined : target);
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
    if (!target && document.activeElement === here) {
      if (currentOpen && !currentOpen.disabled)
        currentOpen.focus({ preventScroll: true });
      else panel.querySelector("summary")?.focus({ preventScroll: true });
    }
    here.hidden = !target;
    here.disabled = writingNow || !target;
  }

  function bookmarkAt(position: ReadingPosition) {
    return rows.find((row) => samePosition(row.position, position))?.mark;
  }

  function currentTarget() {
    if (!currentBook || !reading) return;
    return actions.current(currentBook, reading.index);
  }

  function jump(position: ReadingPosition) {
    if (!currentBook || writingNow) return;
    panel.open = false;
    actions.jump(currentBook.key, position);
  }

  function renderRow({ mark, title, position }: BookmarkRow) {
    const row = document.createElement("li");
    const label = bookmarkTitle(title);
    const open = button(label, mark.id, "open");
    open.className = "bookmark-open";
    openButtons.set(mark.id, open);
    const heading = document.createElement("strong");
    heading.textContent = label;
    const excerpt = document.createElement("small");
    excerpt.id = `bookmark-excerpt-${mark.id}`;
    excerpt.textContent = mark.excerpt;
    open.setAttribute("aria-describedby", excerpt.id);
    open.append(heading, excerpt);
    if (position) {
      open.disabled = writingNow;
      open.addEventListener("click", () => jump(position));
    } else {
      open.disabled = true;
      const missing = document.createElement("span");
      missing.textContent = "Emplacement introuvable";
      open.append(missing);
    }
    const remove = button(`Supprimer le signet : ${label}`, mark.id, "remove");
    remove.setAttribute("aria-describedby", excerpt.id);
    remove.className = "bookmark-delete";
    remove.title = remove.getAttribute("aria-label")!;
    remove.textContent = "×";
    remove.disabled = writingNow;
    remove.addEventListener("click", () => removeMark(mark.id));
    row.append(open, remove);
    return row;
  }

  function renderList() {
    const focused = document.activeElement;
    const previous =
      focused instanceof HTMLElement && list.contains(focused)
        ? focused.dataset
        : undefined;
    openButtons.clear();
    list.replaceChildren(...rows.map(renderRow));
    renderCurrent();
    if (!previous) return;
    const successor = [
      ...list.querySelectorAll<HTMLButtonElement>("button"),
    ].find(
      (item) =>
        item.dataset.bookmarkId === previous.bookmarkId &&
        item.dataset.bookmarkAction === previous.bookmarkAction,
    );
    if (successor && !successor.disabled)
      successor.focus({ preventScroll: true });
    else if (!here.disabled) here.focus({ preventScroll: true });
    else panel.querySelector("summary")?.focus({ preventScroll: true });
  }

  function renderReading(book: Book, data: Reading) {
    const position = data.firstUnread;
    const section =
      position &&
      sectionLocations(book.manifest).get(position.fragmentId)?.title;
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
      currentBook = book;
      reading = data;
      rows = rowsForBook(book, data.index, records);
      renderReading(book, data);
      render();
    } catch {
      if (!request.signal.aborted)
        setStatusMessage(status, "Impossible de charger les signets.", true);
    }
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
    writing = Promise.resolve().then(async () => {
      try {
        const records = await save(book.manifest.workId);
        if (currentBook?.key === book.key && reading) {
          rows = rowsForBook(book, index, records);
          renderReading(book, reading);
        }
        actions.changed?.();
      } catch (error) {
        writeFailure = { key: book.key, error };
        if (currentBook?.key === book.key)
          setStatusMessage(
            status,
            "Impossible d’enregistrer les signets.",
            true,
          );
      } finally {
        writingNow = false;
        if (currentBook?.key === book.key) render();
      }
    });
  }

  function removeMark(id: string) {
    change((workId) => services.remove(workId, id));
  }

  function addCurrent() {
    const target = currentTarget();
    if (!target || bookmarkAt(target.position)) return;
    change((workId) => services.add(workId, target));
  }

  function close() {
    loading?.abort();
    panel.open = false;
    currentBook = undefined;
    reading = undefined;
    rows = [];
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
  panel.addEventListener(
    "toggle",
    () => {
      if (panel.open) void refresh();
      else loading?.abort();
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
