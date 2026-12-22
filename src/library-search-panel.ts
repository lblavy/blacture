import { searchLibrary, type LibrarySearchHit } from "./reader/library-search";
import { prepareSearchPage } from "./reader/search-excerpt";
import {
  searchSemanticLibrary,
  type SemanticEmbedder,
  type SemanticSearchOrigin,
} from "./reader/semantic-search";
import type { CatalogEntry } from "./storage";

interface SearchActions {
  catalog(): Promise<CatalogEntry[]>;
  open(hit: LibrarySearchHit, query: string): Promise<boolean>;
  embedder?: SemanticEmbedder;
}

type SearchMode = "text" | "semantic";
interface SearchOptions {
  mode?: SearchMode;
  exclude?: SemanticSearchOrigin;
}

const pageSize = 50;
const retainedHitsLimit = 10_000;

function resultItem(hit: LibrarySearchHit, open: () => void) {
  const item = document.createElement("li");
  const button = document.createElement("button");
  button.type = "button";
  button.className = "library-search-result";
  const title = document.createElement("strong");
  title.textContent = hit.title;
  const path = document.createElement("small");
  path.textContent = hit.path.join(" › ");
  const excerpt = document.createElement("span");
  if (hit.highlight) {
    const { start, end } = hit.highlight;
    const mark = document.createElement("mark");
    mark.textContent = hit.excerpt.slice(start, end);
    excerpt.append(hit.excerpt.slice(0, start), mark, hit.excerpt.slice(end));
  } else excerpt.textContent = hit.excerpt;
  button.append(title, path, excerpt);
  button.addEventListener("click", open);
  item.append(button);
  return item;
}

export function mountLibrarySearchPanel(
  actions: SearchActions,
  search = searchLibrary,
  semanticSearch = searchSemanticLibrary,
) {
  const form = document.querySelector<HTMLFormElement>("#library-search-form")!;
  const field = document.querySelector<HTMLInputElement>(
    "#library-search-query",
  )!;
  const mode = document.querySelector<HTMLSelectElement>(
    "#library-search-mode",
  )!;
  const source = document.querySelector<HTMLElement>("#library-search-source")!;
  const status = document.querySelector<HTMLElement>("#library-search-status")!;
  const results = document.querySelector<HTMLUListElement>(
    "#library-search-results",
  )!;
  const cancel = document.querySelector<HTMLButtonElement>(
    "#library-search-cancel",
  )!;
  const pages = document.querySelector<HTMLElement>("#library-search-pages")!;
  const previous = document.querySelector<HTMLButtonElement>(
    "#library-search-previous",
  )!;
  const next = document.querySelector<HTMLButtonElement>(
    "#library-search-next",
  )!;
  const range = document.querySelector<HTMLElement>("#library-search-range")!;
  const listeners = new AbortController();
  const { signal } = listeners;
  let request: AbortController | undefined;
  let hits: LibrarySearchHit[] = [];
  let totalHits = 0;
  let page = 0;
  let query = "";
  let revision = 0;
  let resultSummary = "";
  let excluded: SearchOptions["exclude"];
  let searchedEditions: string[] = [];

  async function openHit(hit: LibrarySearchHit) {
    const currentRevision = revision;
    const opened = await actions.open(hit, query).catch(() => false);
    if (!opened && currentRevision === revision)
      status.textContent = "Impossible d’ouvrir ce résultat.";
  }

  function showResults() {
    const start = page * pageSize;
    for (const hit of hits.slice(
      start + results.children.length,
      start + pageSize,
    ))
      results.append(resultItem(hit, () => void openHit(hit)));
    previous.disabled = page === 0;
    next.disabled = start + pageSize >= hits.length;
    pages.hidden = hits.length <= pageSize;
    range.textContent = `${start + 1}–${Math.min(start + pageSize, hits.length)} sur ${hits.length}`;
  }

  async function showPage(offset: number) {
    const start = (page + offset) * pageSize;
    const batch = hits.slice(start, start + pageSize);
    if (actions.embedder && batch.some((hit) => hit.pendingFocus)) {
      const operation = new AbortController();
      request = operation;
      previous.disabled = next.disabled = true;
      cancel.hidden = false;
      status.textContent = "Préparation des extraits…";
      try {
        await prepareSearchPage(batch, actions.embedder, operation.signal);
        if (operation.signal.aborted) return;
        status.textContent = resultSummary;
      } catch {
        if (!operation.signal.aborted) {
          status.textContent = "Impossible de préparer ces extraits.";
          showResults();
        }
        return;
      } finally {
        if (request === operation) stop();
      }
    }
    page += offset;
    results.replaceChildren();
    showResults();
  }

  function clearResults() {
    hits = [];
    totalHits = 0;
    page = 0;
    results.replaceChildren();
    pages.hidden = true;
    status.textContent = "";
    revision++;
    searchedEditions = [];
  }

  function stop() {
    request?.abort();
    request = undefined;
    cancel.hidden = true;
  }

  function count() {
    const total = `${totalHits} résultat${totalHits === 1 ? "" : "s"}`;
    if (totalHits > retainedHitsLimit)
      return `${total}. Seuls les ${retainedHitsLimit} premiers sont consultables. Précisez votre recherche`;
    return total;
  }

  function receive(batch: LibrarySearchHit[], signal: AbortSignal) {
    if (signal.aborted) return;
    totalHits += batch.length;
    hits.push(...batch.slice(0, retainedHitsLimit - hits.length));
    showResults();
    status.textContent = `Recherche en cours… ${count()}`;
  }

  async function runSemantic(
    entries: CatalogEntry[],
    term: string,
    signal: AbortSignal,
    options: SearchOptions,
    onBookError: () => void,
  ) {
    if (!actions.embedder) throw new Error("Modèle indisponible");
    const matches = await semanticSearch(
      entries,
      term,
      actions.embedder,
      signal,
      ({ phase, completed, total, title }) => {
        if (signal.aborted) return;
        const label = phase === "index" ? "Indexation" : "Recherche sémantique";
        status.textContent = `${label} · ${title} (${completed}/${total})`;
      },
      {
        ...(options.exclude ? { exclude: options.exclude } : {}),
        hybrid: !options.exclude,
        onBookError,
      },
    );
    await prepareSearchPage(
      matches.slice(0, pageSize),
      actions.embedder,
      signal,
    );
    receive(matches, signal);
  }

  async function run(
    term: string,
    operation: AbortController,
    options: SearchOptions,
  ) {
    let failed = 0;
    const onBookError = () => {
      failed++;
    };
    try {
      const entries = await actions.catalog();
      operation.signal.throwIfAborted();
      searchedEditions = entries.map(({ key }) => key);
      if (options.mode === "text")
        await search(
          entries,
          term,
          operation.signal,
          (batch) => receive(batch, operation.signal),
          onBookError,
        );
      else
        await runSemantic(
          entries,
          term,
          operation.signal,
          options,
          onBookError,
        );
      if (!operation.signal.aborted) finish(failed, options.mode !== "text");
    } catch {
      if (!operation.signal.aborted) reportFailure(options.mode !== "text");
    } finally {
      if (request === operation) stop();
    }
  }

  function reportFailure(semantic: boolean) {
    status.textContent = semantic
      ? "Impossible de charger le modèle local ou de terminer la recherche sémantique."
      : `Impossible de terminer la recherche. ${count()}.`;
  }

  function finish(failed: number, semantic: boolean) {
    const summary = hits.length ? count() : "Aucun résultat.";
    const total =
      semantic && hits.length
        ? `${summary} · Passages les plus pertinents (100 maximum).`
        : summary;
    const warning =
      failed === 1
        ? " 1 ouvrage n’a pas pu être parcouru."
        : ` ${failed} ouvrages n’ont pas pu être parcourus.`;
    resultSummary = failed ? `${total.replace(/\.$/u, "")}.${warning}` : total;
    status.textContent = resultSummary;
  }

  function currentMode(): SearchMode {
    return mode.value === "semantic" ? "semantic" : "text";
  }

  function start(value: string, options: SearchOptions = {}) {
    stop();
    clearResults();
    if (options.mode) mode.value = options.mode;
    excluded = currentMode() === "semantic" ? options.exclude : undefined;
    query = excluded ? value.replace(/\s+/gu, " ").trim() : value.trim();
    source.hidden = !excluded;
    field.value = excluded ? query : value;
    if (!query) return;
    request = new AbortController();
    cancel.hidden = false;
    status.textContent = "Recherche en cours…";
    void run(query, request, {
      mode: currentMode(),
      ...(excluded ? { exclude: excluded } : {}),
    });
  }

  function reset() {
    stop();
    clearResults();
    query = "";
    field.value = "";
    mode.value = "text";
    excluded = undefined;
    source.hidden = true;
  }

  function catalogChanged(entries: readonly CatalogEntry[]) {
    const present = new Set(entries.map(({ key }) => key));
    if (excluded && !present.has(excluded.editionKey)) {
      reset();
      return;
    }
    if (searchedEditions.every((key) => present.has(key))) return;
    stop();
    clearResults();
    status.textContent = "La bibliothèque a changé. Relancez la recherche.";
  }

  form.addEventListener(
    "submit",
    (event) => {
      event.preventDefault();
      start(field.value, {
        ...(field.value.trim() === query && excluded
          ? { exclude: excluded }
          : {}),
      });
    },
    { signal },
  );
  mode.addEventListener(
    "change",
    () => {
      stop();
      clearResults();
      if (currentMode() === "text") {
        excluded = undefined;
        source.hidden = true;
      }
    },
    { signal },
  );
  cancel.addEventListener(
    "click",
    () => {
      stop();
      showResults();
      status.textContent = `Recherche interrompue. ${count()}.`;
    },
    { signal },
  );
  previous.addEventListener("click", () => void showPage(-1), { signal });
  next.addEventListener("click", () => void showPage(1), { signal });

  return {
    focus() {
      field.focus({ preventScroll: true });
    },
    start,
    reset,
    catalogChanged,
    dispose() {
      reset();
      listeners.abort();
    },
  };
}
