import type {
  ReadingTab,
  ReadingTabChange,
  ReadingTabPosition,
} from "./domain/reading-tabs";
import type { ReaderTabView } from "./reader";
import { parseReaderRoute } from "./reader/route";
import { listenReadingScroll, readingScrollPane } from "./reader/viewport";
import type { CatalogEntry } from "./storage";

interface Tab {
  workId?: string;
}

interface TabControls {
  list: HTMLUListElement;
  contents: HTMLElement;
  primaryContents?: HTMLElement;
}

interface TabActions {
  reader: {
    captureTab(): ReaderTabView | undefined;
    isComparingBooks?(): boolean;
    finishNoteBeforeLeaving(): Promise<boolean>;
    showTab(entry: CatalogEntry, saved?: ReaderTabView): Promise<void>;
    showTabLibrary(): Promise<void>;
  };
  read(): Promise<ReadingTab[]>;
  change(edit: ReadingTabChange): Promise<ReadingTab[]>;
  catalog(): Promise<CatalogEntry[]>;
  changed(): void;
  report(message: string): void;
  searchView?(visible: boolean): void;
  searchClosed?(): void;
}

function workOf(key: string) {
  const [workId] = JSON.parse(key) as [string, string];
  return workId;
}

function samePosition(a: ReadingTabPosition, b?: ReadingTabPosition) {
  return (
    a.editionKey === b?.editionKey &&
    a.fragmentId === b.fragmentId &&
    a.blockId === b.blockId &&
    a.offsetPx === b.offsetPx &&
    a.offsetRatio === b.offsetRatio &&
    a.blockHeight === b.blockHeight
  );
}

function isScrollKey(event: KeyboardEvent) {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey)
    return false;
  if (
    event.target instanceof Element &&
    event.target.closest(
      "button, summary, input, select, textarea, a, [contenteditable], [role=separator], #reader-note-editor",
    )
  )
    return false;
  return [
    "ArrowUp",
    "ArrowDown",
    "PageUp",
    "PageDown",
    "Home",
    "End",
    " ",
  ].includes(event.key);
}

function isNonReadingGesture(event: Event) {
  return (
    event.target instanceof Element &&
    Boolean(
      event.target.closest(
        "[data-reader-consultation], [role=separator], #reader-note-editor",
      ),
    )
  );
}

export function mountReadingTabs(
  { list, contents, primaryContents = contents }: TabControls,
  {
    reader,
    read,
    change,
    catalog,
    changed,
    report,
    searchView,
    searchClosed,
  }: TabActions,
  reloadedBook?: string,
) {
  const listeners = new AbortController();
  const { signal } = listeners;
  const savedViews = new Map<
    string,
    { opening: string; view: ReaderTabView }
  >();
  let entries = new Map<string, CatalogEntry>();
  let records = new Map<string, ReadingTab>();
  const library: Tab = {};
  const search: Tab = {};
  let active = library;
  let tabs = [library];
  let recent: Tab[] = [library];
  let viewingOpening: string | undefined;
  let observedPosition: ReadingTabPosition | undefined;
  let rendering = false;
  let frozen = false;
  let queue = Promise.resolve();
  let saveTimer: number | undefined;
  let previousRender = "";
  let touchStart: { clientX: number; clientY: number } | undefined;
  let pendingUse: number | undefined;

  function run(action: () => Promise<void>) {
    if (frozen) return queue;
    queue = queue.then(action).catch(() => {
      report("Impossible d’enregistrer ou d’ouvrir les onglets de lecture.");
    });
    return queue;
  }

  function activate(tab: Tab) {
    active = tab;
    recent = [tab, ...recent.filter((item) => item !== tab)];
  }

  function recordFor(tab: Tab) {
    return tab.workId === undefined ? undefined : records.get(tab.workId);
  }

  function entryFor(tab: Tab) {
    return tab.workId === undefined ? undefined : entries.get(tab.workId);
  }

  function titleFor(tab: Tab) {
    if (tab === search) return "Recherche";
    return entryFor(tab)?.title ?? "Bibliothèque";
  }

  function selectTask(tab: Tab) {
    const at = Date.now();
    void run(() => switchTo(tab, at));
  }

  function tabElement(tab: Tab, title: string) {
    const item = document.createElement("li");
    item.className = "reading-tab";
    const select = document.createElement("button");
    select.type = "button";
    select.className = "reading-tab-select";
    const label = document.createElement("span");
    label.className = "reading-tab-label";
    label.textContent = title;
    select.append(label);
    select.title = title;
    if (tab === active) select.setAttribute("aria-current", "page");
    select.addEventListener("click", () => selectTask(tab));
    item.append(select);
    if (tab === library) {
      item.classList.add("reading-tab-library");
      select.id = "reading-library-tab";
      select.setAttribute("aria-label", title);
      return item;
    }
    const close = document.createElement("button");
    close.type = "button";
    close.className = "reading-tab-close";
    close.textContent = "×";
    close.setAttribute("aria-label", `Fermer l’onglet ${title}`);
    close.addEventListener("click", () => {
      const at = Date.now();
      void run(() => closeTab(tab, at));
    });
    item.append(close);
    return item;
  }

  function revealActive() {
    const visible = list.querySelector('[aria-current="page"]')?.parentElement;
    if (!visible || active === library) return;
    const item = visible.getBoundingClientRect();
    const row = list.getBoundingClientRect();
    const left =
      list.firstElementChild?.getBoundingClientRect().right ?? row.left;
    if (item.left < left) list.scrollLeft += item.left - left;
    else if (item.right > row.right) list.scrollLeft += item.right - row.right;
  }

  function render() {
    const labels = tabs.map((tab) => titleFor(tab));
    const fingerprint = JSON.stringify([
      tabs.indexOf(active),
      tabs.map(({ workId }) => workId),
      labels,
    ]);
    if (fingerprint === previousRender) return;
    previousRender = fingerprint;
    const restoreFocus = list.contains(document.activeElement);
    list.replaceChildren(
      ...tabs.map((tab, index) => tabElement(tab, labels[index]!)),
    );
    if (restoreFocus)
      list
        .querySelector<HTMLElement>('[aria-current="page"]')
        ?.focus({ preventScroll: true });
    revealActive();
  }

  function updateTabs(next: ReadingTab[]) {
    records = new Map(next.map((record) => [record.workId, record]));
    const present = new Set<string>();
    tabs = tabs.filter((tab) => {
      const { workId } = tab;
      if (workId === undefined) return true;
      if ((!records.has(workId) || !entries.has(workId)) && tab !== active)
        return false;
      present.add(workId);
      return true;
    });
    recent = recent.filter((tab) => tabs.includes(tab));
    for (const { workId } of next) {
      if (present.has(workId) || !entries.has(workId)) continue;
      tabs.push({ workId });
    }
    for (const [workId, saved] of savedViews) {
      if (
        records.get(workId)?.opening !== saved.opening &&
        active.workId !== workId
      )
        savedViews.delete(workId);
    }
    render();
  }

  async function apply(edit: ReadingTabChange) {
    const next = await change(edit);
    updateTabs(next);
    changed();
  }

  function currentView(snapshot?: ReaderTabView) {
    const captured = snapshot ?? reader.captureTab();
    return captured?.position.editionKey === entryFor(active)?.key
      ? captured
      : undefined;
  }

  async function saveUse(at: number, view?: ReaderTabView) {
    const { workId } = active;
    const opening = viewingOpening;
    if (!workId || !opening) return;
    const position = view?.skimming ? undefined : view?.position;
    await apply({
      kind: "use",
      workId,
      opening,
      at,
      ...(position ? { position } : {}),
    });
    if (position) observedPosition = position;
  }

  async function saveCurrent(snapshot?: ReaderTabView) {
    if (saveTimer !== undefined) window.clearTimeout(saveTimer);
    saveTimer = undefined;
    if (!viewingOpening) return;
    const captured = currentView(snapshot);
    if (captured && active.workId && viewingOpening)
      savedViews.set(active.workId, {
        opening: viewingOpening,
        view: captured,
      });
    if (pendingUse !== undefined) {
      const at = pendingUse;
      await saveUse(at, captured);
      if (pendingUse === at) pendingUse = undefined;
      return;
    }
    await savePosition(captured);
  }

  async function savePosition(captured?: ReaderTabView) {
    const record = recordFor(active);
    if (
      !record ||
      record.opening !== viewingOpening ||
      !captured ||
      captured.skimming
    )
      return;
    const position = captured.position;
    if (
      !samePosition(position, observedPosition) &&
      !samePosition(position, record.position)
    )
      await apply({
        kind: "position",
        workId: record.workId,
        opening: record.opening,
        position,
      });
    observedPosition = position;
  }

  function savedView(record?: ReadingTab) {
    if (!record) return undefined;
    const local = savedViews.get(record.workId)?.view;
    if (!record.position || local?.skimming) return local;
    return { ...local, position: record.position };
  }

  function rememberView() {
    const { workId } = active;
    if (parseReaderRoute(location.hash)?.book !== entryFor(active)?.key) return;
    if (!workId || history.state?.blactureTab === workId) return;
    history.replaceState({ ...history.state, blactureTab: workId }, "");
  }

  async function showNonBook() {
    if (active !== search) activate(library);
    await reader.showTabLibrary();
    searchView?.(active === search);
  }

  async function showActive(destination?: ReaderTabView) {
    rendering = true;
    touchStart = undefined;
    pendingUse = undefined;
    viewingOpening = undefined;
    observedPosition = undefined;
    try {
      const entry = entryFor(active);
      const record = recordFor(active);
      if (!entry || !record) {
        await showNonBook();
      } else {
        searchView?.(false);
        await reader.showTab(entry, destination ?? savedView(record));
        viewingOpening = record.opening;
        rememberView();
        if (record.position || savedViews.get(record.workId)?.view.skimming)
          observedPosition = reader.captureTab()?.position;
      }
    } finally {
      rendering = false;
      render();
    }
  }

  async function switchTo(tab: Tab, at?: number) {
    if (!tabs.includes(tab)) return;
    const alreadyActive = tab === active;
    if (!alreadyActive) {
      if (!(await reader.finishNoteBeforeLeaving())) return;
      await saveCurrent();
      activate(tab);
      updateTabs([...records.values()]);
      await showActive();
    }
    if (at !== undefined && active === tab && active.workId)
      await saveUse(at, alreadyActive ? currentView() : undefined);
  }

  async function closeTab(tab: Tab, at: number) {
    if (!tabs.includes(tab)) return;
    const isActive = tab === active;
    if (isActive) {
      if (!(await reader.finishNoteBeforeLeaving())) return;
      await saveCurrent();
    }
    const record = recordFor(tab);
    const next = record
      ? await change({
          kind: "close",
          workId: record.workId,
          opening: record.opening,
          at,
        })
      : [...records.values()];
    removeTab(tab);
    if (isActive) activate(recent[0] ?? library);
    updateTabs(next);
    if (record) changed();
    if (isActive) await showActive();
  }

  function removeTab(tab: Tab) {
    tabs = tabs.filter((item) => item !== tab);
    recent = recent.filter((item) => item !== tab);
    if (tab === search) searchClosed?.();
  }

  function open(entry: CatalogEntry) {
    const at = Date.now();
    return run(async () => {
      const workId = workOf(entry.key);
      entries.set(workId, entry);
      const existing = tabs.find((tab) => tab.workId === workId);
      if (existing && recordFor(existing)) return switchTo(existing, at);
      if (!(await reader.finishNoteBeforeLeaving())) return;
      await saveCurrent();
      const next = await change({ kind: "open", workId, at });
      selectBookTab(workId);
      updateTabs(next);
      changed();
      await showActive();
    });
  }

  async function comparisonBooks() {
    await queue;
    const books = await catalog();
    return books.flatMap((entry) => {
      const workId = workOf(entry.key);
      if (workId === active.workId) return [];
      const record = records.get(workId);
      const position = savedView(record)?.position;
      return [
        {
          entry,
          isOpen: Boolean(record),
          ...(position?.editionKey === entry.key ? { position } : {}),
        },
      ];
    });
  }

  async function openAt(
    position: ReadingTabPosition,
    fromEdition?: string,
    match?: ReaderTabView["librarySearch"],
  ) {
    const at = Date.now();
    const workId = workOf(position.editionKey);
    let opened = false;
    await run(async () => {
      if (fromEdition && entryFor(active)?.key !== fromEdition) return;
      const entry = (await catalog()).find(
        ({ key }) => key === position.editionKey,
      );
      if (!entry || !(await reader.finishNoteBeforeLeaving())) return;
      await saveCurrent();
      entries.set(workId, entry);
      const record = records.get(workId);
      const next = record
        ? [...records.values()]
        : await change({ kind: "open", workId, at });
      selectBookTab(workId);
      updateTabs(next);
      if (!record) changed();
      const destination = destinationView(position, record, match);
      await showActive(destination);
      await saveUse(at, destination);
      opened = true;
    });
    return opened;
  }

  function destinationView(
    position: ReadingTabPosition,
    record?: ReadingTab,
    match?: ReaderTabView["librarySearch"],
  ): ReaderTabView {
    const history = savedView(record)?.history;
    return {
      position,
      ...(history ? { history } : {}),
      ...(match ? { skimming: true, librarySearch: match } : {}),
    };
  }

  function refresh() {
    return run(async () => {
      const [next, books] = await Promise.all([read(), catalog()]);
      entries = new Map(books.map((entry) => [workOf(entry.key), entry]));
      updateTabs(next);
    });
  }

  function browse() {
    return run(() => switchTo(library));
  }

  function openSearch() {
    return run(async () => {
      if (!tabs.includes(search)) tabs.splice(1, 0, search);
      await switchTo(search);
    });
  }

  async function adoptBook(
    editionKey: string,
    restore: boolean,
    previousWork: unknown,
  ) {
    const workId = workOf(editionKey);
    if (entries.get(workId)?.key !== editionKey) return;
    const opened = records.get(workId);
    if (!opened && previousWork === workId) {
      activate(library);
      updateTabs([...records.values()]);
      return showActive();
    }
    const next = opened
      ? [...records.values()]
      : await change({ kind: "open", workId });
    selectBookTab(workId);
    updateTabs(next);
    if (!opened) changed();
    viewingOpening = records.get(workId)?.opening;
    observedPosition = undefined;
    rememberView();
    return restoreOrTrack(restore ? opened : undefined);
  }

  async function restoreOrTrack(record?: ReadingTab) {
    if (record?.position) await showActive();
    else positionChanged();
  }

  function selectBookTab(workId: string) {
    const tab = tabs.find((item) => item.workId === workId);
    const selected = tab ?? { workId };
    if (!tab) tabs.push(selected);
    activate(selected);
  }

  function routeChanged(editionKey?: string) {
    if (rendering || signal.aborted) return;
    const restore = editionKey === reloadedBook;
    const previousWork: unknown = history.state?.blactureTab;
    reloadedBook = undefined;
    void run(async () => {
      touchStart = undefined;
      pendingUse = undefined;
      searchView?.(false);
      if (editionKey) return adoptBook(editionKey, restore, previousWork);
      activate(library);
      viewingOpening = undefined;
      observedPosition = undefined;
      updateTabs([...records.values()]);
    });
  }

  function positionChanged() {
    if (rendering || frozen || !active.workId) return;
    rememberView();
    if (saveTimer !== undefined) return;
    saveTimer = window.setTimeout(() => void run(saveCurrent), 2_500);
  }

  function recordScrollGesture() {
    if (rendering || frozen || !viewingOpening || reader.isComparingBooks?.())
      return;
    pendingUse = Date.now();
    positionChanged();
  }

  function onTouchStart(event: TouchEvent) {
    touchStart =
      !isNonReadingGesture(event) && event.touches.length === 1
        ? event.touches[0]
        : undefined;
  }

  function onTouchMove(event: TouchEvent) {
    const finger = event.touches.length === 1 ? event.touches[0] : undefined;
    if (!touchStart || !finger) return;
    const x = Math.abs(finger.clientX - touchStart.clientX);
    const y = Math.abs(finger.clientY - touchStart.clientY);
    if (y >= 8 && y > x) recordScrollGesture();
  }

  contents.addEventListener(
    "wheel",
    (event) => {
      if (
        !event.ctrlKey &&
        !isNonReadingGesture(event) &&
        Math.abs(event.deltaY) > Math.abs(event.deltaX)
      )
        recordScrollGesture();
    },
    { passive: true, signal },
  );
  contents.addEventListener("touchstart", onTouchStart, {
    passive: true,
    signal,
  });
  contents.addEventListener("touchmove", onTouchMove, {
    passive: true,
    signal,
  });
  window.addEventListener(
    "keydown",
    (event) => {
      const pane = readingScrollPane(primaryContents);
      if (
        isScrollKey(event) &&
        !pane?.hasAttribute("data-reader-scroll-inactive")
      )
        recordScrollGesture();
    },
    { signal },
  );
  listenReadingScroll(primaryContents, positionChanged, signal);
  document.addEventListener(
    "visibilitychange",
    () => {
      if (document.hidden) void run(saveCurrent);
    },
    { signal },
  );
  window.addEventListener("pagehide", () => void run(saveCurrent), { signal });
  render();
  void refresh();

  function freeze(value: boolean) {
    frozen = value;
    list.inert = value;
  }

  async function prepareUpdate() {
    freeze(true);
    try {
      await queue;
      await saveCurrent();
    } catch (error) {
      freeze(false);
      throw error;
    }
    return () => freeze(false);
  }

  return {
    open,
    openAt,
    openSearch,
    openSearchMatch: (
      position: ReadingTabPosition,
      match: NonNullable<ReaderTabView["librarySearch"]>,
    ) => openAt(position, undefined, match),
    comparisonBooks,
    browse,
    routeChanged,
    refresh,
    readerPositionChanged(editionKey: string) {
      if (editionKey === entryFor(active)?.key) positionChanged();
    },
    beforeSkimming() {
      const current = reader.captureTab();
      if (current) void run(() => saveCurrent(current));
    },
    prepareUpdate,
    settled: () => queue,
    dispose() {
      listeners.abort();
      if (saveTimer !== undefined) window.clearTimeout(saveTimer);
    },
  };
}
