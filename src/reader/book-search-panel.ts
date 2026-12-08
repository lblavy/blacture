import {
  searchBook,
  type BookSearchMatch,
  type BookSearchResults,
} from "./book-search";

export interface BookSearchControls {
  panel: HTMLDetailsElement;
  field: HTMLInputElement;
  count: HTMLElement;
  status: HTMLElement;
  previous: HTMLButtonElement;
  next: HTMLButtonElement;
  close: HTMLButtonElement;
}

interface SearchSource {
  key: string;
  order: readonly string[];
  current: string | undefined;
}

interface SearchActions {
  source(): SearchSource | undefined;
  jump(
    key: string,
    query: string,
    match: BookSearchMatch,
    signal: AbortSignal,
  ): Promise<boolean>;
  clearHighlight(): void;
}

interface SearchResults {
  key: string;
  query: string;
  matches: BookSearchResults;
  selected: number;
}

export interface BookSearchSnapshot {
  key: string;
  field: string;
  results: SearchResults | undefined;
}

const searchDelayMs = 180;

function firstResult(source: SearchSource, matches: BookSearchResults) {
  if (!source.current) return 0;
  const position = source.order.indexOf(source.current);
  if (position < 0) return 0;
  for (const fragmentId of source.order.slice(position)) {
    const match = matches.firstIn(fragmentId);
    if (match !== undefined) return match;
  }
  return 0;
}

export function mountBookSearchPanel(
  controls: BookSearchControls,
  actions: SearchActions,
  search = searchBook,
) {
  const listeners = new AbortController();
  let timer: number | undefined;
  let scanning: AbortController | undefined;
  let moving: AbortController | undefined;
  let results: SearchResults | undefined;
  let queryBook: string | undefined;

  function updateCount() {
    const total = results?.matches.length ?? 0;
    const rank = total && results ? results.selected + 1 : 0;
    controls.count.textContent = rank ? `${rank}/${total}` : "";
    if (rank)
      controls.count.setAttribute(
        "aria-label",
        `Résultat ${rank} sur ${total}`,
      );
    else controls.count.removeAttribute("aria-label");
    controls.previous.disabled = total < 2;
    controls.next.disabled = total < 2;
  }

  function stopWork() {
    window.clearTimeout(timer);
    timer = undefined;
    scanning?.abort();
    scanning = undefined;
    moving?.abort();
    moving = undefined;
    actions.clearHighlight();
  }

  function clearResults() {
    results = undefined;
    updateCount();
    controls.status.textContent = "";
  }

  function close(restoreFocus = false) {
    controls.panel.open = false;
    stopWork();
    if (!results) controls.status.textContent = "";
    if (restoreFocus)
      controls.panel.querySelector("summary")?.focus({ preventScroll: true });
  }

  function reset() {
    close();
    controls.field.value = "";
    queryBook = undefined;
    clearResults();
  }

  async function showResult(next: SearchResults, signal: AbortSignal) {
    const match = next.matches.at(next.selected);
    const found =
      match &&
      (await actions
        .jump(next.key, next.query, match, signal)
        .catch(() => false));
    if (!found && !signal.aborted)
      controls.status.textContent = "Impossible d’afficher ce résultat.";
  }

  function select(index: number) {
    if (!results) return;
    moving?.abort();
    moving = new AbortController();
    actions.clearHighlight();
    results = { ...results, selected: index };
    updateCount();
    controls.status.textContent = "";
    void showResult(results, moving.signal);
  }

  async function run(source: SearchSource, query: string, signal: AbortSignal) {
    let matches: BookSearchResults;
    try {
      matches = await search(source.key, source.order, query, signal);
    } catch {
      if (!signal.aborted)
        controls.status.textContent =
          "Impossible de rechercher dans cet ouvrage.";
      return;
    }
    if (signal.aborted || !controls.panel.open) return;
    const index = matches.length ? firstResult(source, matches) : 0;
    results = { key: source.key, query, matches, selected: index };
    if (!matches.length) {
      controls.status.textContent = "Aucun résultat.";
      return;
    }
    select(index);
  }

  function scheduleSearch() {
    if (!controls.panel.open) return;
    stopWork();
    clearResults();
    const query = controls.field.value.trim();
    const source = actions.source();
    queryBook = query ? source?.key : undefined;
    if (!query || !source) return;
    const request = new AbortController();
    scanning = request;
    controls.status.textContent = "Recherche dans l’ouvrage…";
    timer = window.setTimeout(() => {
      void run(source, query, request.signal);
    }, searchDelayMs);
  }

  function resume() {
    controls.field.focus({ preventScroll: true });
    const source = actions.source();
    if (queryBook && source?.key !== queryBook) {
      controls.field.value = "";
      queryBook = undefined;
      clearResults();
      return;
    }
    if (!results) {
      if (!scanning && queryBook) scheduleSearch();
      return;
    }
    const match = results.matches.at(results.selected);
    if (match && match.fragmentId === source?.current) select(results.selected);
  }

  function step(offset: number) {
    if (!results || results.matches.length < 2) return;
    const total = results.matches.length;
    select((results.selected + offset + total) % total);
  }

  const { signal } = listeners;
  controls.panel.addEventListener(
    "toggle",
    () => {
      if (controls.panel.open) resume();
      else close();
    },
    { signal },
  );
  controls.field.addEventListener(
    "input",
    (event) => {
      if (!(event instanceof InputEvent && event.isComposing)) scheduleSearch();
    },
    { signal },
  );
  controls.field.addEventListener("compositionend", scheduleSearch, { signal });
  controls.field.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Enter" || event.isComposing) return;
      event.preventDefault();
      step(event.shiftKey ? -1 : 1);
    },
    { signal },
  );
  controls.previous.addEventListener("click", () => step(-1), { signal });
  controls.next.addEventListener("click", () => step(1), { signal });
  controls.close.addEventListener("click", () => close(true), { signal });
  updateCount();

  return {
    close,
    reset,
    snapshot(): BookSearchSnapshot | undefined {
      if (queryBook && controls.field.value)
        return { key: queryBook, field: controls.field.value, results };
      return undefined;
    },
    restore(snapshot: BookSearchSnapshot) {
      queryBook = snapshot.key;
      controls.field.value = snapshot.field;
      results = snapshot.results;
      updateCount();
    },
    dispose() {
      reset();
      listeners.abort();
    },
  };
}
