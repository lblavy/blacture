import { findBookmarkBlock, restoreBookmarkRange } from "../bookmark-range";
import {
  bookmarkNoteLength,
  type Bookmark,
  type BookmarkTarget,
} from "../domain/bookmarks";
import {
  editBookmark,
  saveBookmarkAnnotation,
  type Manifest,
} from "../storage";
import { setStatusMessage } from "../status-message";
import { paintHighlight } from "./bookmark-marks";
import { sameBookmarkSelection } from "./bookmark-selection";
import { mountComparisonSplit } from "./comparison-split";
import { createReadingFlow } from "./reading-flow";
import { openContainingDetails } from "./references";
import { captureTabPosition, restoreTabPosition } from "./tab-position";
import { readingViewport, scrollReadingBy } from "./viewport";
import "./bookmark-note-editor.css";

export interface BookmarkNoteSource {
  book: { key: string; manifest: Manifest };
  target: BookmarkTarget;
  existing?: Pick<Bookmark, "id" | "note">;
  returnFocus?: HTMLElement;
  typography?: HTMLElement;
}

export interface BookmarkNoteEditorControls {
  section: HTMLElement;
  header: HTMLElement;
  outline: HTMLDetailsElement;
  outlineDivider: HTMLElement;
  panes: HTMLElement;
  passage: HTMLElement;
  divider: HTMLElement;
  input: HTMLTextAreaElement;
  done: HTMLButtonElement;
  closeButton: HTMLButtonElement;
  discard: HTMLButtonElement;
  status: HTMLElement;
  passageStatus: HTMLElement;
  excerpt: HTMLElement;
}

interface NoteOptions {
  changed?: () => void;
  openChanged?: (open: boolean) => void;
  passageChanged?: (fragment: string) => void;
  typography?: HTMLElement;
}

interface NoteServices {
  save: typeof saveBookmarkAnnotation;
  edit: typeof editBookmark;
}

interface NoteDraft {
  source: BookmarkNoteSource;
  opener?: HTMLElement;
  bookmarkId: string | undefined;
  value: string;
  saved: string;
  timer: number | undefined;
  writing: Promise<void> | undefined;
  failure: { error: unknown } | undefined;
}

type NotePassage = Pick<BookmarkTarget, "position" | "selection">;

const noteDelay = 450;
const noteHighlight = "reader-note-passage";
const writeError = "Note non enregistrée. Réessaie avec Terminé.";

class BookmarkUnavailable extends Error {
  constructor() {
    super("Ce signet a été supprimé.");
  }
}

function preparePreview(fragment: DocumentFragment) {
  for (const element of fragment.querySelectorAll<HTMLElement>("[id]"))
    element.id = `note-preview-${element.id}`;
  for (const link of fragment.querySelectorAll("a[href]"))
    link.removeAttribute("href");
}

function copyTypography(source: HTMLElement | undefined, target: HTMLElement) {
  if (!source) return;
  for (const name of ["data-font-family", "data-line-spacing"]) {
    const value = source.getAttribute(name);
    if (value) target.setAttribute(name, value);
    else target.removeAttribute(name);
  }
  const size = "--reader-font-size";
  target.style.setProperty(size, source.style.getPropertyValue(size));
}

function startBlock(
  passage: HTMLElement,
  position: BookmarkTarget["position"],
  view: HTMLElement,
) {
  const { blockId, fragmentId } = position;
  return blockId
    ? (findBookmarkBlock(passage, { blockId, fragmentId }) ?? view)
    : view;
}

function focusOpener(opener: HTMLElement | undefined) {
  const panel = opener?.closest("details:not([open])");
  const candidate = panel?.querySelector("summary") ?? opener;
  if (!candidate?.isConnected || candidate.closest("[hidden]")) return false;
  candidate.focus({ preventScroll: true });
  return document.activeElement === candidate;
}

function restoreEditorFocus(
  opener: HTMLElement | undefined,
  fallback: HTMLElement | undefined,
) {
  if (focusOpener(opener) || !fallback?.isConnected) return;
  if (!fallback.hasAttribute("tabindex")) fallback.tabIndex = -1;
  fallback.focus({ preventScroll: true });
}

function visibleViewport() {
  const viewport = window.visualViewport;
  return viewport
    ? new DOMRect(
        viewport.offsetLeft,
        viewport.offsetTop,
        viewport.width,
        viewport.height,
      )
    : new DOMRect(0, 0, window.innerWidth, window.innerHeight);
}

export function mountBookmarkNoteEditor(
  {
    section,
    header,
    outline,
    outlineDivider,
    panes,
    passage,
    divider,
    input,
    done,
    closeButton,
    discard,
    status,
    passageStatus,
    excerpt,
  }: BookmarkNoteEditorControls,
  { changed, openChanged, passageChanged, typography }: NoteOptions = {},
  services: NoteServices = { save: saveBookmarkAnnotation, edit: editBookmark },
) {
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  const layout = section.parentElement;
  let draft: NoteDraft | undefined;
  let visible: string | undefined;
  let passageRequest = 0;
  let closing: Promise<boolean> | undefined;
  let restoreFocusAfterClose = true;
  function showFragment(fragment: string) {
    visible = fragment;
    passageChanged?.(fragment);
  }
  const flow = createReadingFlow(passage, header, showFragment);
  const setSplit = mountComparisonSplit({
    panes,
    divider,
    capturePosition() {
      const current = draft;
      if (!current || !visible) return () => {};
      const position = captureTabPosition(
        passage,
        header,
        current.source.book.key,
        visible,
      );
      return () => {
        if (draft !== current) return;
        const view = flow.get(position.fragmentId);
        if (view) restoreTabPosition(view, header, position);
        flow.recordPosition();
      };
    },
    adjusting(active) {
      panes.toggleAttribute("data-comparison-resizing", active);
    },
    settled: flow.reflow,
    preferencePrefix: "blacture.reader-note",
    minimumPaneSize: 88,
    signal: listeners.signal,
    keepPointerFocus: () => document.activeElement === input,
  });
  input.maxLength = bookmarkNoteLength;

  function showEditor(visible: boolean) {
    if (section.hidden === !visible) return;
    section.hidden = !visible;
    openChanged?.(visible);
  }

  function fitViewport() {
    if (section.hidden) return;
    const viewport = visibleViewport();
    const bounds = layout?.getBoundingClientRect() ?? viewport;
    const outlineEnd =
      outline.open && outline.parentElement === layout
        ? outlineDivider.getBoundingClientRect().right
        : bounds.left;
    const left = Math.max(viewport.left, outlineEnd);
    const right = Math.min(viewport.right, bounds.right);
    const top = Math.max(viewport.top, header.getBoundingClientRect().bottom);
    section.style.setProperty("--note-viewport-left", `${left}px`);
    section.style.setProperty("--note-viewport-top", `${top}px`);
    section.style.setProperty(
      "--note-viewport-width",
      `${Math.max(0, right - left)}px`,
    );
    section.style.setProperty(
      "--note-viewport-height",
      `${Math.max(0, viewport.bottom - top)}px`,
    );
  }

  function revealPassage(target: NotePassage, view: HTMLElement) {
    const block = startBlock(passage, target.position, view);
    const range =
      target.selection && restoreBookmarkRange(passage, target.selection);
    openContainingDetails(range?.startContainer ?? block);
    if (range) openContainingDetails(range.endContainer);
    paintHighlight(noteHighlight, range ? [range] : [], 3);
    const bounds =
      range?.getClientRects?.()[0] ?? block.getBoundingClientRect();
    scrollReadingBy(
      passage,
      bounds.top - readingViewport(passage, header).top - 8,
    );
    flow.recordPosition(target.position.fragmentId);
    flow.reflow();
    showFragment(target.position.fragmentId);
    excerpt.hidden = !target.selection || Boolean(range);
  }

  async function loadPassage(current: NoteDraft, target: NotePassage) {
    const request = ++passageRequest;
    const stillCurrent = () => draft === current && passageRequest === request;
    const { book } = current.source;
    const order = book.manifest.sections.flatMap(
      ({ fragmentIds }) => fragmentIds,
    );
    try {
      const view = await flow.open(
        book.key,
        target.position.fragmentId,
        order,
        preparePreview,
      );
      if (!stillCurrent()) return;
      if (!view) throw new Error("Passage indisponible.");
      const end = target.selection?.end.fragmentId;
      if (end && end !== target.position.fragmentId)
        await flow.includeFollowing(end);
      if (!stillCurrent()) return;
      revealPassage(target, view);
      setStatusMessage(passageStatus, "");
    } catch {
      if (stillCurrent())
        setStatusMessage(passageStatus, "Passage indisponible.", true);
    }
  }

  function jumpTo(fragmentId: string) {
    if (!draft) return false;
    const original = draft.source.target;
    const target =
      original.position.fragmentId === fragmentId
        ? original
        : { position: { fragmentId } };
    excerpt.hidden = true;
    setStatusMessage(passageStatus, "Chargement du passage…");
    void loadPassage(draft, target);
    return true;
  }

  function open(source: BookmarkNoteSource) {
    if (draft) return;
    const opener = document.activeElement;
    const saved = source.existing?.note ?? "";
    const current: NoteDraft = {
      source,
      ...(opener instanceof HTMLElement ? { opener } : {}),
      bookmarkId: source.existing?.id,
      saved,
      value: saved,
      timer: undefined,
      writing: undefined,
      failure: undefined,
    };
    draft = current;
    visible = source.target.position.fragmentId;
    input.value = saved;
    discard.hidden = true;
    excerpt.textContent =
      source.target.selection?.quote ?? source.target.excerpt;
    excerpt.hidden = !excerpt.textContent;
    setStatusMessage(status, "");
    setStatusMessage(passageStatus, "Chargement du passage…");
    copyTypography(source.typography ?? typography, passage);
    showEditor(true);
    fitViewport();
    setSplit("stack");
    (saved ? done : input).focus({ preventScroll: true });
    void loadPassage(current, source.target);
  }

  async function write(current: NoteDraft, note: string) {
    const { book, target } = current.source;
    const { bookmarkId } = current;
    discard.disabled = true;
    try {
      const records = bookmarkId
        ? await services.edit(book.manifest.workId, bookmarkId, { note })
        : await services.save(book.key, target, { note });
      const stored = records.find(
        (record) =>
          !record.deleted &&
          (bookmarkId
            ? record.id === bookmarkId
            : sameBookmarkSelection(record.selection, target.selection) &&
              record.position.fragmentId === target.position.fragmentId &&
              record.position.blockId === target.position.blockId &&
              record.note === note),
      );
      if (!stored) throw new BookmarkUnavailable();
      current.bookmarkId = stored.id;
      current.saved = note;
      current.failure = undefined;
      discard.hidden = true;
      setStatusMessage(status, "");
      changed?.();
    } catch (error) {
      current.failure = { error };
      discard.hidden = false;
      setStatusMessage(
        status,
        error instanceof BookmarkUnavailable ? error.message : writeError,
        true,
      );
    } finally {
      discard.disabled = false;
    }
  }

  async function flush(current: NoteDraft) {
    window.clearTimeout(current.timer);
    while (
      current.writing ||
      (!current.failure && current.value.trim() !== current.saved)
    ) {
      current.writing ??= write(current, current.value.trim()).finally(() => {
        current.writing = undefined;
      });
      await current.writing;
    }
  }

  async function settled() {
    const current = draft;
    if (!current) return;
    await flush(current);
    if (current.value.trim() !== current.saved)
      throw (
        current.failure?.error ?? new Error("Une note reste à enregistrer.")
      );
  }

  function reset(restoreFocus: boolean) {
    const opener = draft?.opener;
    const returnFocus = draft?.source.returnFocus ?? typography;
    window.clearTimeout(draft?.timer);
    draft = undefined;
    visible = undefined;
    setSplit(undefined);
    flow.clear();
    paintHighlight(noteHighlight, []);
    showEditor(false);
    if (restoreFocus) restoreEditorFocus(opener, returnFocus);
  }

  async function finish(current: NoteDraft) {
    done.disabled = true;
    closeButton.disabled = true;
    input.readOnly = true;
    try {
      if (current.writing) await current.writing;
      current.failure = undefined;
      await settled();
      reset(restoreFocusAfterClose);
      return true;
    } catch {
      if (!status.hasAttribute("data-error"))
        setStatusMessage(status, writeError, true);
      return false;
    } finally {
      input.readOnly = false;
      done.disabled = false;
      closeButton.disabled = false;
    }
  }

  function close(restoreFocus = true): Promise<boolean> {
    if (closing) {
      restoreFocusAfterClose &&= restoreFocus;
      return closing;
    }
    if (!draft) return Promise.resolve(true);
    restoreFocusAfterClose = restoreFocus;
    closing = finish(draft).finally(() => {
      closing = undefined;
    });
    return closing;
  }

  function flushCurrent() {
    if (draft) void flush(draft);
  }

  input.addEventListener(
    "input",
    () => {
      const current = draft;
      if (!current) return;
      current.value = input.value;
      current.failure = undefined;
      window.clearTimeout(current.timer);
      current.timer = window.setTimeout(() => void flush(current), noteDelay);
    },
    options,
  );
  input.addEventListener("blur", flushCurrent, options);
  done.addEventListener("click", () => void close(), options);
  closeButton.addEventListener("click", () => void close(), options);
  discard.addEventListener(
    "click",
    () => {
      if (draft && !discard.hidden && !draft.writing && !closing) reset(true);
    },
    options,
  );
  section.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Escape" || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      void close();
    },
    options,
  );
  window.addEventListener("resize", fitViewport, options);
  outline.addEventListener("toggle", fitViewport, options);
  window.visualViewport?.addEventListener("resize", fitViewport, options);
  window.visualViewport?.addEventListener("scroll", fitViewport, options);
  const sizeObserver =
    typeof ResizeObserver === "function"
      ? new ResizeObserver(fitViewport)
      : undefined;
  sizeObserver?.observe(header);
  sizeObserver?.observe(outline);
  if (layout) sizeObserver?.observe(layout);
  document.addEventListener(
    "visibilitychange",
    () => {
      if (document.hidden) flushCurrent();
    },
    options,
  );
  window.addEventListener("pagehide", flushCurrent, options);

  return {
    open,
    settled,
    close,
    jumpTo,
    currentFragment: () => visible,
    isOpen: () => !section.hidden,
    dispose() {
      flushCurrent();
      listeners.abort();
      sizeObserver?.disconnect();
      reset(false);
      flow.dispose();
    },
  };
}
