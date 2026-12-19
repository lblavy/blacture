import type { BookmarkSelection } from "../domain/bookmarks";
import type { ReadingIndex, ReadingPosition } from "../domain/progress";
import type { ReadingTabPosition } from "../domain/reading-tabs";
import { setStatusMessage } from "../status-message";
import {
  readManifest,
  readProgress,
  type CatalogEntry,
  type Manifest,
} from "../storage";
import { createOutline } from "./outline";
import {
  mountBookmarkAnnotations,
  type BookmarkAnnotationControls,
} from "./bookmark-annotations";
import {
  mountBookmarkNoteEditor,
  type BookmarkNoteEditorControls,
} from "./bookmark-note-editor";
import {
  mountBookmarkPanel,
  type BookmarkPanelControls,
} from "./bookmark-panel";
import { visibleBookmarkTarget } from "./bookmark-position";
import { selectedBookmarkTarget } from "./bookmark-selection";
import type { BookSearchMatch } from "./book-search";
import {
  mountBookSearchPanel,
  type BookSearchSnapshot,
  type BookSearchControls,
} from "./book-search-panel";
import {
  mountReadingPreferences,
  type ReadingPreferenceControls,
} from "./preferences";
import {
  createPassageHistory,
  type PassageHistoryPoint,
  type PassageHistorySnapshot,
} from "./passage-history";
import { readerLayoutChanged } from "./reading-observer";
import { createReadingFlow } from "./reading-flow";
import {
  createProgressSession,
  type ProgressControls,
} from "./progress-session";
import {
  clickedLink,
  externalUrl,
  focusPosition,
  getDestination,
  isPlainClick,
  prepareReferences,
  referenceOrigin,
} from "./references";
import {
  isSkimmedEntry,
  parseReaderRoute,
  readerHash,
  readerHistoryState,
  readReturnTrail,
  type ReaderRoute,
  type ReturnPoint,
} from "./route";
import { clearSearchHighlight, revealSearchMatch } from "./search-highlight";
import type { SemanticSearchOrigin } from "./semantic-search";
import { captureTabPosition, restoreTabPosition } from "./tab-position";
import { readingScrollPane } from "./viewport";

interface ReaderControls {
  library: HTMLElement;
  libraryHeading?: HTMLElement;
  panel: HTMLElement;
  heading: HTMLElement;
  contents: HTMLElement;
  outline: HTMLElement;
  outlinePanel: HTMLDetailsElement;
  preferences: ReadingPreferenceControls;
  previous: HTMLButtonElement;
  next: HTMLButtonElement;
  returnToLibrary?: HTMLButtonElement;
  returnToReference: HTMLButtonElement;
  status: HTMLElement;
  progress: ProgressControls;
  bookmarks: BookmarkPanelControls;
  annotation?: BookmarkAnnotationControls;
  consultationAnnotations?: { contents: HTMLElement; markers: HTMLElement };
  noteEditor?: BookmarkNoteEditorControls;
  search: BookSearchControls;
  skim: HTMLButtonElement;
  history?: { back: HTMLButtonElement; forward: HTMLButtonElement };
  onTabLibrary?: () => void;
  onTabRoute?: (editionKey: string | undefined) => void;
  onTabPosition?: (editionKey: string) => void;
  onTabSkimming?: () => void;
  onRelated?: (quote: string, origin: SemanticSearchOrigin) => void;
  onComparisonReaderChanged?: (key: string | undefined) => void;
  onComparisonPrimaryPosition?: () => void;
  captureComparisonViewport?: () => (() => void) | undefined;
}

export interface ReaderTabView {
  position: ReadingTabPosition;
  anchor?: { fragmentId: string; id: string };
  trail?: ReturnPoint[];
  skimming?: boolean;
  search?: BookSearchSnapshot;
  history?: PassageHistorySnapshot;
  librarySearch?: { query: string; occurrence: number };
}

interface BookNavigation {
  key: string;
  manifest: Manifest;
  order: string[];
  lookup: Map<string, { index: number; section: string }>;
  titles: Map<string, string>;
}

interface DisplayedPosition {
  book: BookNavigation;
  fragment: string;
  index: number;
}

interface ComparisonOutlineTarget {
  fragmentId: string;
  jump: (fragmentId: string) => void;
  editionKey?: string;
  manifest?: Manifest;
}

interface ComparisonHistoryTarget {
  canBack: boolean;
  canForward: boolean;
  back: () => void;
  forward: () => void;
}

export interface CrossBookPane {
  key: string;
  manifest: Manifest;
  contents: HTMLElement;
  column: HTMLElement;
  sheet: HTMLElement;
  current(): string;
  preferCurrent(): boolean;
  show(
    position: ReadingPosition,
    keepFocus: boolean,
  ): Promise<HTMLElement | undefined>;
  includeFollowing(fragment: string): Promise<unknown>;
  positionChanged(fragment: string): void;
  searchResult(fragment: string): void;
  commitSearch(): void;
  typographyChanged(): void;
}

function buildNavigation(key: string, manifest: Manifest): BookNavigation {
  const order: string[] = [];
  const lookup: BookNavigation["lookup"] = new Map();
  for (const section of manifest.sections) {
    for (const fragment of section.fragmentIds) {
      lookup.set(fragment, { section: section.id, index: order.length });
      order.push(fragment);
    }
  }
  return {
    key,
    manifest,
    order,
    lookup,
    titles: new Map(manifest.sections.map(({ id, title }) => [id, title])),
  };
}

function passageHeading(view: HTMLElement) {
  return view.querySelector<HTMLElement>("h1, h2, h3, h4, h5, h6");
}

function reachedPosition(route: ReaderRoute, focused: boolean) {
  if (!focused) return {};
  return {
    ...(route.anchor ? { anchor: route.anchor } : {}),
    ...(route.block ? { blockId: route.block } : {}),
  };
}

export function startReader(
  controls: ReaderControls,
  refreshCatalog: () => void = () => {},
  journalChanged?: (consulted?: boolean) => void,
) {
  const header = controls.progress.header ?? controls.progress.toolbar;
  const flow = createReadingFlow(
    controls.contents,
    header,
    showScrolledPosition,
  );
  const listeners = new AbortController();
  const passageHistory = createPassageHistory();
  let book: BookNavigation | undefined;
  let displayed: DisplayedPosition | undefined;
  let request: AbortController | undefined;
  let pendingResume: AbortController | undefined;
  let trail: ReturnPoint[] = [];
  let focusBeforeReading: HTMLElement | undefined;
  let lastEntry: string | undefined;
  let reloadPosition: ReadingPosition | undefined;
  let skimmingBook: string | undefined;
  let rendering: Promise<void> = Promise.resolve();
  let publishedTabRoute: string | undefined;
  let comparisonBook: string | undefined;
  let comparisonOutline: ComparisonOutlineTarget | undefined;
  let outlineNavigation: BookNavigation | undefined;
  let primaryOutlineProgress:
    Parameters<ReturnType<typeof createOutline>["setProgress"]> | undefined;
  let comparisonHistory: ComparisonHistoryTarget | undefined;
  let crossBookOrigin: ReaderTabView | undefined;
  let secondaryTools:
    { pane: CrossBookPane; navigation: BookNavigation } | undefined;
  let toolsInSecondary = false;
  let comparisonBookmarkJump = 0;
  const comparisonSearches = new Map<string, BookSearchSnapshot>();
  let lastPrimaryPosition: ReadingTabPosition | undefined;
  let searchOrigin: PassageHistoryPoint | undefined;
  let searchArrived = false;
  let historyWaitingForNote = false;
  let restoreNotePosition: (() => void) | undefined;

  function publishTabRoute(key: string | undefined) {
    if (key === publishedTabRoute) return;
    publishedTabRoute = key;
    controls.onTabRoute?.(key);
  }
  const outline = createOutline(
    controls.outline,
    controls.outlinePanel,
    goToFragment,
    (section, mode) => progress.setMode(section, mode),
  );
  const progress = createProgressSession(
    controls.progress,
    ({ sections }, modes) => {
      primaryOutlineProgress = [sections, modes];
      if (outlineNavigation === book) outline.setProgress(sections, modes);
    },
    journalChanged,
  );
  function createNoteEditor() {
    if (!controls.noteEditor) return;
    return mountBookmarkNoteEditor(controls.noteEditor, {
      typography: controls.contents,
      changed: annotationsChanged,
      openChanged: noteModeChanged,
      passageChanged: selectOutline,
    });
  }
  const noteEditor = createNoteEditor();

  function rememberNotePosition() {
    const panes = [controls.contents];
    if (controls.consultationAnnotations)
      panes.push(controls.consultationAnnotations.contents);
    const widths = panes.map((pane) => pane.getBoundingClientRect().width);
    const restore =
      controls.captureComparisonViewport?.() ??
      captureComparisonResizePosition();
    return () => {
      if (
        panes.some(
          (pane, index) =>
            Math.abs(pane.getBoundingClientRect().width - widths[index]!) > 1,
        )
      )
        restore?.();
    };
  }

  function noteModeChanged(open: boolean) {
    controls.progress.toolbar.inert = open || controls.panel.inert;
    if (open) restoreNotePosition = rememberNotePosition();
    else {
      restoreNotePosition?.();
      restoreNotePosition = undefined;
      selectOutline();
    }
    controls.contents.dispatchEvent(new Event(readerLayoutChanged));
    if (!open && historyWaitingForNote) {
      historyWaitingForNote = false;
      queueMicrotask(() => void synchronize());
    }
  }

  async function finishNoteBeforeLeaving() {
    const pendingHistory = historyWaitingForNote;
    historyWaitingForNote = false;
    const saved = (await noteEditor?.close(false)) ?? true;
    if (!saved) historyWaitingForNote ||= pendingHistory;
    return saved;
  }
  const bookmarks = mountBookmarkPanel(controls.bookmarks, {
    book: activeToolBook,
    reading: ({ key, manifest }, signal) =>
      progress.bookmarkReading(key, manifest, signal),
    current: ({ key }, index) => bookmarkTarget(key, index),
    jump: jumpFromBookmark,
    ...(noteEditor && {
      openNote(source) {
        const returnFocus =
          activeSecondary()?.contents ||
          (!secondaryTools &&
            comparisonOutline &&
            controls.consultationAnnotations?.contents) ||
          controls.contents;
        noteEditor.open({ ...source, returnFocus, typography: returnFocus });
      },
    }),
    changed() {
      void annotations?.panelChanged();
      journalChanged?.();
    },
  });
  const annotations =
    controls.annotation &&
    mountBookmarkAnnotations(controls.annotation, {
      contents: controls.contents,
      header,
      book: annotationBook,
      target: selectionTarget,
      ...relatedAction(),
      showMark(id, source) {
        if (annotationBook(source)?.key !== activeToolBook()?.key) return;
        if (!controls.bookmarks.panel.open)
          controls.bookmarks.panel.setAttribute(
            "data-keep-comparison-view",
            "",
          );
        void bookmarks.showMark(id);
      },
      ...(controls.consultationAnnotations && {
        consultation: controls.consultationAnnotations,
      }),
      ...(noteEditor && {
        openNote({ contents: source, target, bookmark }) {
          const annotatedBook = annotationBook(source);
          if (!annotatedBook) return;
          noteEditor.open({
            book: annotatedBook,
            target,
            returnFocus: source,
            typography: source,
            ...(bookmark && { existing: bookmark }),
          });
        },
      }),
      changed: annotationsChanged,
    });

  function annotationsChanged() {
    void bookmarks.refresh();
    void annotations?.refresh();
    journalChanged?.();
  }
  const search = mountBookSearchPanel(controls.search, {
    source: searchSource,
    jump: jumpInActivePane,
    clearHighlight: clearSearchHighlight,
  });

  function activeSecondary() {
    return toolsInSecondary ? secondaryTools?.pane : undefined;
  }

  function activeToolBook() {
    return toolsInSecondary ? secondaryTools?.navigation : book;
  }

  function annotationBook(contents?: HTMLElement) {
    if (!contents) return activeToolBook();
    if (contents === secondaryTools?.pane.contents)
      return secondaryTools.navigation;
    return book;
  }

  function searchSource() {
    const navigation = activeToolBook();
    return (
      navigation && {
        key: navigation.key,
        order: navigation.order,
        current: activeSecondary()?.current() ?? displayed?.fragment,
      }
    );
  }

  function setCrossBookTools(pane?: CrossBookPane, selected = false) {
    if (pane?.key === secondaryTools?.pane.key && selected === toolsInSecondary)
      return;
    const previousSearch = search.snapshot();
    if (previousSearch)
      comparisonSearches.set(previousSearch.key, previousSearch);
    activeSecondary()?.commitSearch();
    search.reset();
    annotations?.clearSelection();
    bookmarks.close();
    setSecondaryToolTarget(pane);
    toolsInSecondary = selected;
    refreshPreferenceTargets();
    restoreComparisonSearch();
    annotations?.open();
  }

  function setSecondaryToolTarget(pane: CrossBookPane | undefined) {
    if (!pane) secondaryTools = undefined;
    else if (pane.key !== secondaryTools?.pane.key)
      secondaryTools = {
        pane,
        navigation: buildNavigation(pane.key, pane.manifest),
      };
  }

  function restoreComparisonSearch() {
    const key = activeToolBook()?.key;
    const remembered = key && comparisonSearches.get(key);
    if (remembered) search.restore(remembered);
  }

  function bookmarkTarget(key: string, index: ReadingIndex) {
    const navigation = activeToolBook();
    if (!navigation || navigation.key !== key || !displayed) return;
    const pane = activeSecondary();
    const scope = bookmarkScope(pane, displayed.fragment);
    const selection = annotations?.current(secondaryTools && scope.contents);
    if (selection) return selectionTarget(selection, pane?.contents);
    return visibleBookmarkTarget(
      scope,
      index,
      navigation.manifest.editionId,
      (fragment) => {
        const section = navigation.lookup.get(fragment)?.section;
        if (!section) return undefined;
        return { id: section, title: navigation.titles.get(section) ?? "" };
      },
    );
  }

  function bookmarkScope(pane: CrossBookPane | undefined, fragment: string) {
    return pane
      ? {
          contents: pane.contents,
          toolbar: header,
          currentFragment: pane.current(),
          preferCurrent: pane.preferCurrent(),
        }
      : {
          contents: controls.contents,
          toolbar: header,
          currentFragment: fragment,
          preferCurrent: flow.hasExplicitPosition(),
        };
  }

  function relatedAction() {
    if (!controls.onRelated) return {};
    return {
      related(selection: BookmarkSelection, source: HTMLElement) {
        const navigation = annotationBook(source);
        if (navigation)
          controls.onRelated?.(selection.quote, {
            editionKey: navigation.key,
            fragmentId: selection.start.fragmentId,
            endFragmentId: selection.end.fragmentId,
          });
      },
    };
  }

  function selectionTarget(
    selection: BookmarkSelection,
    contents?: HTMLElement,
  ) {
    const navigation = annotationBook(contents);
    const id = navigation?.lookup.get(selection.start.fragmentId)?.section;
    if (!navigation || !id || controls.panel.inert) return;
    return selectedBookmarkTarget(selection, navigation.manifest.editionId, {
      id,
      title: navigation.titles.get(id) ?? "",
    });
  }

  function disableNavigation() {
    controls.previous.disabled = true;
    controls.next.disabled = true;
    controls.skim.disabled = true;
    controls.returnToReference.hidden = trail.length === 0;
    refreshHistoryControls(false);
  }

  function refreshHistoryControls(ready = !!displayed) {
    const buttons = controls.history;
    if (!buttons) return;
    buttons.back.disabled =
      !ready || !(comparisonHistory?.canBack ?? passageHistory.canMove(-1));
    buttons.forward.disabled =
      !ready || !(comparisonHistory?.canForward ?? passageHistory.canMove(1));
  }

  function selectOutline(consultedFragment?: string) {
    if (!displayed) return;
    const fragment =
      consultedFragment ??
      noteEditor?.currentFragment() ??
      comparisonOutline?.fragmentId ??
      displayed.fragment;
    const section = outlineNavigation?.lookup.get(fragment)?.section;
    if (section) outline.select(section);
  }

  function setComparisonOutline(target?: ComparisonOutlineTarget) {
    comparisonOutline = target;
    const { editionKey, manifest } = target ?? {};
    if (editionKey && manifest) {
      if (outlineNavigation?.key !== editionKey)
        showOutline(buildNavigation(editionKey, manifest));
    } else if (outlineNavigation !== book) {
      showOutline(book);
    }
    selectOutline();
  }

  function showOutline(navigation: BookNavigation | undefined) {
    outlineNavigation = navigation;
    controls.outline.toggleAttribute(
      "data-consultation-outline",
      navigation !== book,
    );
    outline.show(navigation?.manifest.sections ?? []);
    if (navigation === book && primaryOutlineProgress)
      outline.setProgress(...primaryOutlineProgress);
  }

  function setComparisonHistory(target?: ComparisonHistoryTarget) {
    comparisonHistory = target;
    refreshHistoryControls();
  }

  function prepareComparison(key: string | undefined) {
    if (key === comparisonBook) return;
    comparisonBook = key;
    setComparisonOutline();
    comparisonHistory = undefined;
    controls.onComparisonReaderChanged?.(key);
  }

  function prepareReadingContext(route?: ReaderRoute, tab?: ReaderTabView) {
    const key = route?.book;
    prepareComparison(key);
    if (key === book?.key) return;
    passageHistory.restore(tab?.history);
    lastPrimaryPosition = undefined;
    clearSearchOrigin();
  }

  function restoreLibraryFocus() {
    const previous = focusBeforeReading;
    focusBeforeReading = undefined;
    if (!previous) return;
    if (previous.isConnected) {
      previous.focus();
      return;
    }

    const { bookKey, bookAction } = previous.dataset;
    const controlsForBook = Array.from(
      controls.library.querySelectorAll<HTMLElement>("[data-book-key]"),
    ).filter((element) => element.dataset.bookKey === bookKey);
    const sameAction = controlsForBook.find(
      (element) => element.dataset.bookAction === bookAction,
    );
    const fallback =
      controls.libraryHeading ??
      controls.library.querySelector<HTMLElement>("#library-title");
    (sameAction ?? controlsForBook[0] ?? fallback)?.focus();
  }

  function resetReader() {
    progress.close();
    setSkimming(undefined);
    bookmarks.close();
    annotations?.clear();
    displayed = undefined;
    book = undefined;
    refreshPreferenceTargets();
    trail = [];
    flow.clear();
    primaryOutlineProgress = undefined;
    showOutline(undefined);
    controls.panel.hidden = true;
    controls.library.hidden = false;
    setStatusMessage(controls.status, "");
    disableNavigation();
    restoreLibraryFocus();
    void progress.settled().then(refreshCatalog);
  }

  function showLoading(route: ReaderRoute, tab?: ReaderTabView) {
    annotations?.clearSelection();
    if (book?.key !== route.book) {
      setSkimming(undefined);
      bookmarks.close();
      annotations?.clear();
      book = undefined;
      controls.heading.textContent = "Lecture";
      primaryOutlineProgress = undefined;
      showOutline(undefined);
      flow.clear();
    }
    if (tab) setSkimming(tab.skimming ? route.book : undefined);
    if (
      displayed?.book.key !== route.book ||
      displayed.fragment !== route.fragment
    ) {
      displayed = undefined;
    }
    controls.library.hidden = true;
    controls.panel.hidden = false;
    setStatusMessage(controls.status, "Chargement…");
    disableNavigation();
  }

  async function loadBook(key: string, signal: AbortSignal) {
    if (book?.key === key) return book;
    const manifest = await readManifest(key, signal);
    signal.throwIfAborted();
    if (manifest?.schemaVersion !== 1) return undefined;
    book = buildNavigation(key, manifest);
    refreshPreferenceTargets();
    controls.heading.textContent = manifest.title;
    showOutline(book);
    return book;
  }

  async function restoreTabScroll(
    view: HTMLElement,
    position: ReadingTabPosition,
    signal: AbortSignal,
  ) {
    if (!restoreTabPosition(view, header, position)) return;
    const grew = await flow.fillRestoredViewport(
      position.offsetPx < 0 ? -1 : 1,
    );
    if (grew && !signal.aborted) restoreTabPosition(view, header, position);
  }

  async function showPosition(
    navigation: BookNavigation,
    route: ReaderRoute,
    fragment: string,
    position: { index: number; section: string },
    view: HTMLElement,
    fromSearch: boolean,
    signal: AbortSignal,
    tabPosition?: ReadingTabPosition,
  ) {
    const beginning =
      position.index === 0 ? controls.heading : (passageHeading(view) ?? view);
    showPassageTitle(navigation, position.section, view);
    const focused = fromSearch || focusPosition(view, beginning, route);
    if (tabPosition) {
      if (!focused) focusPosition(view, beginning, { book: navigation.key });
      await restoreTabScroll(view, tabPosition, signal);
      if (signal.aborted) return;
    }
    flow.recordPosition(fragment);
    updatePosition(
      navigation,
      fragment,
      position,
      reachedPosition(route, focused),
    );
    void bookmarks.refresh();
    annotations?.open();
    if (!focused && !tabPosition)
      setStatusMessage(
        controls.status,
        "Renvoi indisponible dans ce passage.",
        true,
      );
  }

  function showPassageTitle(
    navigation: BookNavigation,
    section: string,
    view: HTMLElement,
  ) {
    const title = navigation.titles.get(section) ?? "";
    const inPassage = passageHeading(view)?.textContent?.trim() === title;
    const status =
      inPassage || title === navigation.manifest.title ? "" : title;
    setStatusMessage(controls.status, status);
  }

  function updatePosition(
    navigation: BookNavigation,
    fragment: string,
    position: { index: number; section: string },
    target: Omit<ReadingPosition, "fragmentId"> = {},
    fromScroll?: true,
  ) {
    displayed = { book: navigation, fragment, index: position.index };
    controls.previous.disabled = position.index === 0;
    controls.next.disabled = position.index === navigation.order.length - 1;
    controls.skim.disabled = false;
    selectOutline();
    progress.show({
      key: navigation.key,
      manifest: navigation.manifest,
      position: { fragmentId: fragment, ...target },
      ...(fromScroll ? { fromScroll } : {}),
    });
    if (!fromScroll) controls.onTabPosition?.(navigation.key);
    refreshHistoryControls();
    controls.onComparisonPrimaryPosition?.();
  }

  function showScrolledPosition(fragment: string) {
    if (
      !displayed ||
      controls.panel.inert ||
      noteEditor?.isOpen() ||
      fragment === displayed.fragment
    )
      return;
    const navigation = displayed.book;
    const position = navigation.lookup.get(fragment);
    const view = flow.get(fragment);
    if (!position || !view) return;
    history.replaceState(
      history.state,
      "",
      readerHash({ book: navigation.key, fragment }),
    );
    lastEntry = location.hash + JSON.stringify(trail);
    showPassageTitle(navigation, position.section, view);
    updatePosition(navigation, fragment, position, {}, true);
  }

  async function render(
    route: ReaderRoute | undefined,
    nextTrail: ReturnPoint[],
    fromSearch: boolean,
    tab?: ReaderTabView,
  ) {
    request?.abort();
    progress.pause();
    prepareReadingContext(route, tab);
    if (!route) {
      resetReader();
      publishTabRoute(undefined);
      return;
    }
    const started = performance.now();
    const next = new AbortController();
    request = next;
    trail = nextTrail;
    showLoading(route, tab);
    try {
      const navigation = await loadBook(route.book, next.signal);
      if (!navigation) {
        setStatusMessage(
          controls.status,
          "Ouvrage indisponible sur cet appareil.",
          true,
        );
        if (!fromSearch) controls.heading.focus();
        return;
      }
      next.signal.throwIfAborted();
      await loadFragment(
        navigation,
        route,
        started,
        next.signal,
        fromSearch,
        tab?.position,
      );
      revealLibraryMatch(tab, next.signal);
    } catch {
      if (!next.signal.aborted) {
        setStatusMessage(
          controls.status,
          "Impossible d’ouvrir le contenu de cet ouvrage.",
          true,
        );
        if (!fromSearch) controls.heading.focus();
      }
    }
  }

  function revealLibraryMatch(
    tab: ReaderTabView | undefined,
    signal: AbortSignal,
  ) {
    const match = tab?.librarySearch;
    if (!match || signal.aborted || !tab) return;
    const fragmentId = tab.position.fragmentId;
    const view = flow.get(fragmentId);
    if (
      view &&
      revealSearchMatch(
        view,
        match.query,
        { fragmentId, occurrence: match.occurrence },
        header,
      )
    )
      flow.recordPosition(fragmentId);
  }

  async function loadFragment(
    navigation: BookNavigation,
    route: ReaderRoute,
    started: number,
    signal: AbortSignal,
    fromSearch: boolean,
    tabPosition?: ReadingTabPosition,
  ) {
    const fragment = route.fragment ?? navigation.order[0];
    const position = fragment ? navigation.lookup.get(fragment) : undefined;
    if (!fragment || !position) {
      flow.clear();
      setStatusMessage(
        controls.status,
        "Passage indisponible sur cet appareil.",
        true,
      );
      if (!fromSearch) controls.heading.focus();
      return;
    }
    const view = await flow.open(
      navigation.key,
      fragment,
      navigation.order,
      (content) => {
        prepareReferences(
          content,
          navigation.key,
          navigation.manifest.destinations,
        );
      },
    );
    if (!view || signal.aborted) return;
    performance.measure("fragment-open", { start: started });
    await showPosition(
      navigation,
      route,
      fragment,
      position,
      view,
      fromSearch,
      signal,
      tabPosition,
    );
    if (!signal.aborted) publishTabRoute(navigation.key);
  }

  function setSkimming(key: string | undefined) {
    skimmingBook = key;
    const active = key !== undefined;
    controls.skim.setAttribute("aria-pressed", String(active));
    controls.skim.title = active ? "Feuilleter · suivi en pause" : "Feuilleter";
    progress.setSkimming(active);
  }

  function toggleSkimming() {
    const route = parseReaderRoute(location.hash);
    if (
      !route ||
      route.book !== displayed?.book.key ||
      controls.panel.inert ||
      crossBookOrigin
    )
      return;
    const active = skimmingBook === undefined;
    if (active) controls.onTabSkimming?.();
    setSkimming(active ? route.book : undefined);
    const state = readerHistoryState(
      route,
      trail,
      skimmingBook,
      retainedTab(route),
    );
    if (active) history.pushState(state, "");
    else history.replaceState(state, "");
  }

  async function restoreAfterSkimming(route: ReaderRoute) {
    request?.abort();
    progress.pause();
    setSkimming(undefined);
    showLoading({ book: route.book });
    const controller = new AbortController();
    request = controller;
    const position = await progress
      .lastPosition(route.book, controller.signal)
      .catch(() => undefined);
    if (controller.signal.aborted) return;
    const restored = position
      ? readingRoute(route.book, position)
      : { book: route.book };
    history.replaceState(
      readerHistoryState(restored, [], undefined, retainedTab(restored)),
      "",
      readerHash(restored),
    );
    lastEntry = location.hash + "[]";
    await render(restored, [], false);
  }

  function synchronize(fromSearch = false, tab?: ReaderTabView): Promise<void> {
    if (controls.panel.inert) return rendering;
    const hash = location.hash;
    const route = parseReaderRoute(hash);
    const nextTrail = route ? readReturnTrail(history.state, route.book) : [];
    const recover = !tab && route ? shouldRestoreSkimmedRoute(route) : false;
    const entry = hash + JSON.stringify(nextTrail) + (recover ? "skim" : "");
    if (tab || entry !== lastEntry) {
      const waiting = finishNoteForHistory();
      if (waiting) return waiting;
      lastEntry = entry;
      rendering = renderEntry(route, nextTrail, fromSearch, recover, tab);
    }
    return rendering;
  }

  function finishNoteForHistory() {
    if (!noteEditor?.isOpen()) return;
    historyWaitingForNote = true;
    return noteEditor.close(false).then(() => {});
  }

  function renderEntry(
    route: ReaderRoute | undefined,
    points: ReturnPoint[],
    fromSearch: boolean,
    recover: boolean,
    tab?: ReaderTabView,
  ) {
    pendingResume?.abort();
    if (route?.book !== book?.key) search.reset();
    else if (!fromSearch) search.close();
    if (tab?.search) search.restore(tab.search);
    return route && recover
      ? restoreAfterSkimming(route)
      : render(route, points, fromSearch, tab);
  }

  function shouldRestoreSkimmedRoute(route: ReaderRoute) {
    const temporary = isSkimmedEntry(history.state, route.book);
    return temporary !== (skimmingBook === route.book);
  }

  function retainedTab(route: ReaderRoute | undefined): string | undefined {
    if (route && parseReaderRoute(location.hash)?.book === route.book)
      return history.state?.blactureTab;
    return undefined;
  }

  function navigate(
    route?: ReaderRoute,
    returnPoints: ReturnPoint[] = [],
    fromSearch = false,
  ) {
    pendingResume?.abort();
    const url = new URL(location.href);
    url.hash = route ? readerHash(route) : "";
    const state = readerHistoryState(
      route,
      returnPoints,
      skimmingBook,
      retainedTab(route),
      Boolean(crossBookOrigin && route?.book === skimmingBook),
    );
    const withinSkimming = route && route.book === skimmingBook;
    if (fromSearch || withinSkimming) history.replaceState(state, "", url);
    else history.pushState(state, "", url);
    return synchronize(fromSearch);
  }

  function isDisplayed(key: string, fragment: string) {
    return displayed?.book.key === key && displayed.fragment === fragment;
  }

  function historyPoint(): PassageHistoryPoint | undefined {
    const snapshot = comparisonSnapshot();
    if (!snapshot) return;
    const anchor = anchorForPosition(snapshot.position);
    return {
      position: snapshot.position,
      trail: [...trail],
      ...(anchor ? { anchor } : {}),
    };
  }

  function anchorForPosition(position: ReadingTabPosition) {
    const route = parseReaderRoute(location.hash);
    if (
      route?.book === position.editionKey &&
      route.fragment === position.fragmentId
    )
      return route.anchor;
    return undefined;
  }

  function recordPassage(origin: PassageHistoryPoint | undefined) {
    const destination = historyPoint();
    if (origin && destination) passageHistory.record(origin, destination);
    refreshHistoryControls();
  }

  function clearSearchOrigin() {
    searchOrigin = undefined;
    searchArrived = false;
  }

  function commitSearchPassage() {
    const origin = searchArrived ? searchOrigin : undefined;
    clearSearchOrigin();
    if (origin) recordPassage(origin);
  }

  async function recordPassageJump(
    route: ReaderRoute,
    show: () => void | Promise<void>,
  ) {
    commitSearchPassage();
    const origin = historyPoint();
    const task = show();
    const activeRequest = request;
    await task;
    if (
      request === activeRequest &&
      route.fragment &&
      isDisplayed(route.book, route.fragment)
    )
      recordPassage(origin);
  }

  function navigatePassage(route: ReaderRoute, points = trail) {
    return recordPassageJump(route, () => navigate(route, points));
  }

  function movePassageHistory(direction: -1 | 1) {
    if (controls.panel.inert) return;
    if (comparisonHistory) {
      if (direction === -1) comparisonHistory.back();
      else comparisonHistory.forward();
      return;
    }
    commitSearchPassage();
    const current = historyPoint();
    if (!current) return;
    const destination = passageHistory.move(direction, current);
    if (!destination) return;
    void restoreTabView({
      position: destination.position,
      trail: destination.trail,
      skimming: skimmingBook === destination.position.editionKey,
      ...(destination.anchor
        ? {
            anchor: {
              fragmentId: destination.position.fragmentId,
              id: destination.anchor,
            },
          }
        : {}),
    });
  }

  function jumpInActivePane(
    key: string,
    query: string,
    match: BookSearchMatch,
    signal: AbortSignal,
  ) {
    const pane = activeSecondary();
    return pane?.key === key
      ? searchInComparisonPane(pane, query, match, signal)
      : jumpFromSearch(key, query, match, signal);
  }

  async function jumpFromSearch(
    key: string,
    query: string,
    match: BookSearchMatch,
    signal: AbortSignal,
  ) {
    if (book?.key !== key || controls.panel.inert) return false;
    searchOrigin ??= historyPoint();
    const { fragmentId: fragment } = match;
    if (!isDisplayed(key, fragment))
      await navigate({ book: key, fragment }, trail, true);
    if (signal.aborted || !isDisplayed(key, fragment)) return false;
    const view = flow.get(fragment);
    if (!view || !revealSearchMatch(view, query, match, header)) return false;
    flow.recordPosition(fragment);
    searchArrived = true;
    return true;
  }

  async function searchInComparisonPane(
    pane: CrossBookPane,
    query: string,
    match: BookSearchMatch,
    signal: AbortSignal,
  ) {
    if (controls.panel.inert || signal.aborted) return false;
    const view = await pane.show({ fragmentId: match.fragmentId }, true);
    if (!view || signal.aborted || activeSecondary() !== pane) return false;
    if (!revealSearchMatch(view, query, match, header)) return false;
    pane.searchResult(match.fragmentId);
    return true;
  }

  function focusBookmarkPosition(route: ReaderRoute, fragmentId: string) {
    const view = flow.get(fragmentId);
    if (view && location.hash === readerHash(route) && trail.length === 0) {
      focusPosition(view, passageHeading(view) ?? view, route);
      flow.recordPosition();
      return;
    }
    return navigate(route);
  }

  function jumpFromBookmark(
    key: string,
    position: ReadingPosition,
    selection?: BookmarkSelection,
  ) {
    const pane = activeSecondary();
    if (pane?.key === key)
      return revealComparisonBookmark(pane, position, selection);
    const route = readingRoute(key, position);
    return recordPassageJump(route, () => revealBookmark(route, selection));
  }

  async function revealComparisonBookmark(
    pane: CrossBookPane,
    position: ReadingPosition,
    selection?: BookmarkSelection,
  ) {
    const opening = ++comparisonBookmarkJump;
    annotations?.clearSelection();
    const view = await pane.show(position, false);
    if (!view || !selection || !annotations || activeSecondary() !== pane)
      return;
    await pane.includeFollowing(selection.end.fragmentId);
    if (
      comparisonBookmarkIsCurrent(pane, position.fragmentId, opening) &&
      annotations.reveal(selection, pane.contents)
    )
      pane.positionChanged(position.fragmentId);
  }

  function comparisonBookmarkIsCurrent(
    pane: CrossBookPane,
    fragment: string,
    opening: number,
  ) {
    return (
      opening === comparisonBookmarkJump &&
      activeSecondary() === pane &&
      pane.current() === fragment
    );
  }

  async function revealBookmark(
    route: ReaderRoute,
    selection?: BookmarkSelection,
  ) {
    const { book: key, fragment: fragmentId } = route;
    if (!fragmentId) return;
    annotations?.clearSelection();
    await focusBookmarkPosition(route, fragmentId);
    if (!selection || !annotations || book?.key !== key) return;
    const activeRequest = request;
    await flow.includeFollowing(selection.end.fragmentId);
    if (request === activeRequest && annotations.reveal(selection)) {
      flow.recordPosition(fragmentId);
      controls.onTabPosition?.(key);
    }
  }

  async function open(entry: CatalogEntry) {
    const opener = document.activeElement;
    pendingResume?.abort();
    const controller = new AbortController();
    pendingResume = controller;
    try {
      const position = await progress
        .lastPosition(entry.key, controller.signal)
        .catch(() => undefined);
      if (controller.signal.aborted) return;
      if (opener instanceof HTMLElement) focusBeforeReading = opener;
      if (position) return navigate(readingRoute(entry.key, position));
      const fragment = entry.firstFragmentId;
      return navigate({ book: entry.key, ...(fragment ? { fragment } : {}) });
    } finally {
      if (pendingResume === controller) pendingResume = undefined;
    }
  }

  function comparisonSnapshot() {
    if (!displayed || controls.panel.hidden) return;
    const { book: navigation, fragment } = displayed;
    const pane = readingScrollPane(controls.contents);
    if (
      pane?.clientHeight === 0 &&
      pane.hasAttribute("data-reader-scroll-inactive") &&
      lastPrimaryPosition?.editionKey === navigation.key
    )
      return { manifest: navigation.manifest, position: lastPrimaryPosition };
    const position = captureTabPosition(
      controls.contents,
      header,
      navigation.key,
      fragment,
      flow.hasExplicitPosition(),
    );
    lastPrimaryPosition = position;
    return {
      manifest: navigation.manifest,
      position,
    };
  }

  function captureTab(): ReaderTabView | undefined {
    if (crossBookOrigin) return crossBookOrigin;
    const snapshot = comparisonSnapshot();
    if (!snapshot) return;
    const searchState = search.snapshot();
    const historyState = passageHistory.snapshot();
    const anchor = anchorForPosition(snapshot.position);
    return {
      position: snapshot.position,
      trail: [...trail],
      skimming: skimmingBook === snapshot.position.editionKey,
      ...(searchState ? { search: searchState } : {}),
      ...(historyState ? { history: historyState } : {}),
      ...(anchor
        ? { anchor: { fragmentId: snapshot.position.fragmentId, id: anchor } }
        : {}),
    };
  }

  function startCrossBookComparison() {
    const origin = captureTab();
    const route = parseReaderRoute(location.hash);
    if (
      crossBookOrigin ||
      !origin ||
      route?.book !== origin.position.editionKey
    )
      return false;
    controls.onTabSkimming?.();
    crossBookOrigin = origin;
    setSkimming(route.book);
    outline.setReadOnly(true);
    annotations?.clear();
    history.replaceState(
      readerHistoryState(route, trail, route.book, retainedTab(route), true),
      "",
    );
    return true;
  }

  async function finishCrossBookComparison(readerChanging = false) {
    const origin = crossBookOrigin;
    if (!origin) return;
    crossBookOrigin = undefined;
    comparisonSearches.clear();
    progress.pause();
    outline.setReadOnly(false);
    passageHistory.restore(origin.history);
    if (readerChanging) {
      setSkimming(origin.skimming ? origin.position.editionKey : undefined);
      return;
    }
    if (origin.search) search.restore(origin.search);
    await restoreTabView(origin);
  }

  async function restoreComparisonPrimary(position: ReadingTabPosition) {
    if (displayed?.book.key !== position.editionKey) return;
    const view = flow.get(position.fragmentId);
    if (!view) return;
    const signal = request?.signal ?? listeners.signal;
    await restoreTabScroll(view, position, signal);
    if (signal.aborted) return;
    flow.recordPosition(position.fragmentId);
    flow.reflow();
  }

  function captureComparisonResizePosition() {
    const activeRequest = request;
    const position = comparisonSnapshot()?.position;
    if (!position) return;
    return () => {
      if (request !== activeRequest) return;
      const view = flow.get(position.fragmentId);
      if (!view) return;
      restoreTabPosition(view, header, position);
      flow.recordPosition();
    };
  }

  function adoptComparisonPosition(position: ReadingTabPosition) {
    const route = tabRoute(position);
    if (displayed?.book.key !== route.book) return Promise.resolve();
    return recordPassageJump(route, () => restoreTabView({ position }));
  }

  async function showTab(entry: CatalogEntry, saved?: ReaderTabView) {
    if (saved?.position.editionKey !== entry.key) return open(entry);
    const opener = document.activeElement;
    pendingResume?.abort();
    const controller = new AbortController();
    pendingResume = controller;
    try {
      const manifest = await tabManifest(entry.key, controller.signal);
      if (controller.signal.aborted) return;
      const { fragmentId } = saved.position;
      if (
        !manifest?.sections.some((section) =>
          section.fragmentIds.includes(fragmentId),
        )
      )
        return open(entry);
      if (opener instanceof HTMLElement) focusBeforeReading = opener;
      passageHistory.restore(saved.history);
      return restoreTabView(saved);
    } finally {
      if (pendingResume === controller) pendingResume = undefined;
    }
  }

  function tabManifest(key: string, signal: AbortSignal) {
    if (book?.key === key) return book.manifest;
    return readManifest(key, signal).catch(() => undefined);
  }

  function restoreTabView(saved: ReaderTabView) {
    const { editionKey, fragmentId } = saved.position;
    const anchor =
      saved.anchor?.fragmentId === fragmentId ? saved.anchor.id : undefined;
    const route = tabRoute(saved.position, anchor);
    const state = readerHistoryState(
      route,
      saved.trail ?? [],
      saved.skimming ? editionKey : undefined,
      retainedTab(route),
      Boolean(crossBookOrigin),
    );
    history.replaceState(state, "", readerHash(route));
    return synchronize(false, saved);
  }

  function goToFragment(fragment: string) {
    if (noteEditor?.jumpTo(fragment)) return;
    if (comparisonOutline) comparisonOutline.jump(fragment);
    else if (book) void navigatePassage({ book: book.key, fragment });
  }

  function step(offset: number) {
    if (!displayed) return;
    const fragment = displayed.book.order[displayed.index + offset];
    if (fragment) void navigate({ book: displayed.book.key, fragment }, trail);
  }

  function followReference(link: HTMLAnchorElement) {
    if (!displayed) return;
    const { book: navigation } = displayed;
    const target = getDestination(
      navigation.manifest.destinations,
      link.dataset.targetAnchor ?? "",
    );
    if (!target) {
      setStatusMessage(controls.status, "Renvoi indisponible.", true);
      return;
    }
    const previous = trail.at(-1);
    if (
      previous?.fragment === target.fragmentId &&
      (target.elementId === previous.anchor ||
        target.elementId === previous.authoredAnchor)
    ) {
      returnToPassage();
      return;
    }
    const point = referenceOrigin(link);
    if (!point) return;
    const nextTrail = [...trail, point];
    void navigatePassage(
      {
        book: navigation.key,
        fragment: target.fragmentId,
        anchor: target.elementId,
      },
      nextTrail,
    );
  }

  function returnToPassage() {
    const target = trail.at(-1);
    const route = parseReaderRoute(location.hash);
    if (target && route) {
      void navigatePassage(
        { book: route.book, fragment: target.fragment, anchor: target.anchor },
        trail.slice(0, -1),
      );
    }
  }

  function activateExternal(link: HTMLAnchorElement) {
    const url = externalUrl(link);
    if (url) window.open(url, "_blank", "noopener,noreferrer");
  }

  controls.contents.addEventListener(
    "click",
    (event) => {
      const link = clickedLink(event);
      if (!link || !isPlainClick(event)) return;
      event.preventDefault();
      if (link.dataset.targetAnchor !== undefined) followReference(link);
      else activateExternal(link);
    },
    { signal: listeners.signal },
  );
  controls.contents.addEventListener(
    "keydown",
    (event) => {
      const link = clickedLink(event);
      if (event.key === "Enter" && link?.dataset.externalUrl !== undefined) {
        event.preventDefault();
        activateExternal(link);
      }
    },
    { signal: listeners.signal },
  );
  controls.previous.addEventListener("click", () => step(-1), {
    signal: listeners.signal,
  });
  controls.next.addEventListener("click", () => step(1), {
    signal: listeners.signal,
  });
  controls.skim.addEventListener("click", toggleSkimming, {
    signal: listeners.signal,
  });
  controls.returnToLibrary?.addEventListener(
    "click",
    () => {
      if (controls.onTabLibrary) controls.onTabLibrary();
      else void navigate();
    },
    { signal: listeners.signal },
  );
  controls.returnToReference.addEventListener("click", returnToPassage, {
    signal: listeners.signal,
  });
  controls.history?.back.addEventListener(
    "click",
    () => movePassageHistory(-1),
    {
      signal: listeners.signal,
    },
  );
  controls.history?.forward.addEventListener(
    "click",
    () => movePassageHistory(1),
    {
      signal: listeners.signal,
    },
  );
  controls.search.panel.addEventListener(
    "toggle",
    () => {
      if (controls.search.panel.open) return;
      activeSecondary()?.commitSearch();
      commitSearchPassage();
    },
    { signal: listeners.signal },
  );
  window.addEventListener(
    "popstate",
    () => {
      if (crossBookOrigin) controls.onComparisonReaderChanged?.(undefined);
      void synchronize();
    },
    { signal: listeners.signal },
  );
  window.addEventListener(
    "hashchange",
    () => {
      void synchronize();
    },
    { signal: listeners.signal },
  );
  controls.heading.tabIndex = -1;
  const preferencesSettled = mountReadingPreferences(
    controls.preferences,
    controls.contents,
    controls.status,
    {
      toolbar: header,
      signal: listeners.signal,
      positionAdjusted: () => {
        flow.recordPosition();
        controls.contents.dispatchEvent(new Event(readerLayoutChanged));
      },
    },
  );

  function refreshPreferenceTargets() {
    const pane = secondaryTools?.pane;
    preferencesSettled.setTargets(
      book?.manifest.workId,
      pane && {
        workId: pane.manifest.workId,
        contents: pane.contents,
        column: pane.column,
        sheet: pane.sheet,
        positionAdjusted: pane.typographyChanged,
      },
      toolsInSecondary ? "secondary" : "primary",
    );
  }

  void synchronize();

  async function refreshAfterSync() {
    const hash = location.hash;
    const route = parseReaderRoute(hash);
    if (route) {
      const exists = await readManifest(route.book).then(
        (manifest) => Boolean(manifest),
        () => true,
      );
      if (!exists && hash === location.hash) {
        history.replaceState(null, "", location.pathname + location.search);
        await synchronize();
        return true;
      }
    }
    if (book) await progress.refresh();
    await Promise.all([bookmarks.refresh(), annotations?.refresh()]);
    return false;
  }

  return {
    open,
    captureTab,
    isComparingBooks: () => Boolean(crossBookOrigin),
    startCrossBookComparison,
    finishCrossBookComparison,
    comparisonResumePosition: progress.lastPosition,
    finishNoteBeforeLeaving,
    showTab,
    showTabLibrary: () => navigate(),
    comparisonSnapshot,
    captureComparisonResizePosition,
    reflowComparisonViewport: flow.reflow,
    restoreComparisonPrimary,
    setComparisonOutline,
    setComparisonHistory,
    setCrossBookTools,
    adoptComparisonPosition,
    refreshAfterSync,
    setBookMode: progress.setBookMode,
    async settleReading() {
      await rendering;
      await Promise.all([
        progress.settled(),
        bookmarks.settled(),
        annotations?.settled(),
        noteEditor?.settled(),
      ]);
    },
    preservePositionForReload() {
      const hash = location.hash;
      const route = parseReaderRoute(hash);
      const last = reloadPosition;
      if (
        !route ||
        route.book !== displayed?.book.key ||
        !last ||
        !flow.get(last.fragmentId) ||
        hash + JSON.stringify(readReturnTrail(history.state, route.book)) !==
          lastEntry
      )
        return;
      history.replaceState(
        history.state,
        "",
        readerHash({
          book: route.book,
          fragment: last.fragmentId,
          ...(last.blockId ? { block: last.blockId } : {}),
          ...(last.anchor ? { anchor: last.anchor } : {}),
        }),
      );
    },
    async prepareUpdate() {
      const failuresBeforeUpdate = progress.failedWrites;
      controls.panel.inert = true;
      controls.progress.toolbar.inert = true;
      search.close();
      pendingResume?.abort();
      let resumeProgress: (() => void) | undefined;
      function release() {
        controls.panel.inert = false;
        controls.progress.toolbar.inert = noteEditor?.isOpen() ?? false;
        reloadPosition = undefined;
        resumeProgress?.();
        void synchronize();
      }
      async function settleProgress() {
        await rendering;
        resumeProgress = progress.suspend();
        await progress.settled();
        if (progress.failedWrites !== failuresBeforeUpdate)
          throw new Error("L’enregistrement de la progression a échoué.");
        if (displayed)
          reloadPosition = (await readProgress(displayed.book.key)).last;
      }
      const results = await Promise.allSettled([
        settleProgress(),
        preferencesSettled(),
        bookmarks.settled(),
        annotations?.settled(),
        noteEditor?.settled(),
      ]);
      for (const result of results) {
        if (result.status === "rejected") {
          release();
          throw result.reason;
        }
      }
      return release;
    },
    dispose() {
      listeners.abort();
      request?.abort();
      pendingResume?.abort();
      bookmarks.dispose();
      annotations?.dispose();
      noteEditor?.dispose();
      search.dispose();
      flow.dispose();
      progress.dispose();
    },
  };
}

function readingRoute(book: string, position: ReadingPosition): ReaderRoute {
  return {
    book,
    fragment: position.fragmentId,
    ...(position.anchor ? { anchor: position.anchor } : {}),
    ...(position.blockId ? { block: position.blockId } : {}),
  };
}

function tabRoute(position: ReadingTabPosition, anchor?: string): ReaderRoute {
  return {
    book: position.editionKey,
    fragment: position.fragmentId,
    ...(position.blockId ? { block: position.blockId } : {}),
    ...(anchor ? { anchor } : {}),
  };
}
