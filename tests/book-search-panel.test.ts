import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type {
  BookSearchMatch,
  BookSearchResults,
  searchBook,
} from "../src/reader/book-search";
import { mountBookSearchPanel } from "../src/reader/book-search-panel";

const matches = [
  { fragmentId: "intro", occurrence: 0 },
  { fragmentId: "chapter", occurrence: 0 },
  { fragmentId: "chapter", occurrence: 1 },
];

function results(entries: typeof matches): BookSearchResults {
  return {
    length: entries.length,
    at: (index) => entries[index],
    firstIn: (fragmentId) => {
      const index = entries.findIndex(
        (entry) => entry.fragmentId === fragmentId,
      );
      return index < 0 ? undefined : index;
    },
  };
}

function fixture() {
  const panel = document.createElement("details");
  const summary = document.createElement("summary");
  const field = document.createElement("input");
  const count = document.createElement("span");
  const status = document.createElement("p");
  const previous = document.createElement("button");
  const next = document.createElement("button");
  const close = document.createElement("button");
  panel.append(summary, field, count, status, previous, next, close);
  document.body.append(panel);
  const source = vi.fn().mockReturnValue({
    key: "book",
    order: ["intro", "chapter", "appendix"],
    current: "chapter",
  });
  const jump = vi
    .fn<
      (
        key: string,
        query: string,
        match: BookSearchMatch,
        signal: AbortSignal,
      ) => Promise<boolean>
    >()
    .mockResolvedValue(true);
  const clearHighlight = vi.fn();
  const search = vi.fn<typeof searchBook>().mockResolvedValue(results(matches));
  const session = mountBookSearchPanel(
    { panel, field, count, status, previous, next, close },
    { source, jump, clearHighlight },
    search,
  );
  panel.open = true;
  panel.dispatchEvent(new Event("toggle"));
  function query(value: string) {
    field.value = value;
    field.dispatchEvent(new Event("input"));
  }
  return {
    panel,
    summary,
    field,
    count,
    status,
    next,
    previous,
    close,
    search,
    jump,
    clearHighlight,
    source,
    session,
    query,
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
});

it("keeps the query and selected rank when the reader switches tabs", async () => {
  const view = fixture();
  view.query("Écho du port");
  await vi.runAllTimersAsync();
  view.next.click();
  const saved = view.session.snapshot()!;
  view.session.reset();
  view.session.restore(saved);
  expect(view.field.value).toBe("Écho du port");
  expect(view.count.textContent).toBe("3/3");
  expect(view.panel.open).toBe(false);
  expect(view.search).toHaveBeenCalledOnce();
});

it("ouvre le champ, commence près du passage courant et boucle dans les deux sens", async () => {
  const view = fixture();
  expect(document.activeElement).toBe(view.field);
  view.query("Écho");
  expect(view.next.disabled).toBe(true);
  await vi.runAllTimersAsync();
  expect(view.count.textContent).toBe("2/3");
  expect(view.jump).toHaveBeenLastCalledWith(
    "book",
    "Écho",
    matches[1],
    expect.any(AbortSignal),
  );
  view.field.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
  );
  expect(view.count.textContent).toBe("3/3");
  view.next.click();
  expect(view.count.textContent).toBe("1/3");
  view.field.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", shiftKey: true }),
  );
  expect(view.count.textContent).toBe("3/3");
  view.close.click();
  expect(view.panel.open).toBe(false);
  expect(view.field.value).toBe("Écho");
  expect(view.clearHighlight).toHaveBeenCalled();
  expect(document.activeElement).toBe(view.summary);
});

it("annule la recherche précédente et ignore sa réponse arrivée en retard", async () => {
  const view = fixture();
  let finish: (value: BookSearchResults) => void = () => {};
  view.search.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
  view.search.mockResolvedValueOnce(results([]));
  view.query("ancien");
  await vi.runAllTimersAsync();
  const signal = view.search.mock.calls[0]?.[3] as AbortSignal;
  view.query("absent");
  expect(signal.aborted).toBe(true);
  await vi.runAllTimersAsync();
  finish(results(matches));
  await Promise.resolve();
  expect(view.status.textContent).toBe("Aucun résultat.");
  expect(view.next.disabled).toBe(true);
  expect(view.jump).not.toHaveBeenCalled();
});

it("ignore la composition jusqu’à confirmation et annule une navigation à la fermeture", async () => {
  const view = fixture();
  view.field.value = "山";
  view.field.dispatchEvent(new InputEvent("input", { isComposing: true }));
  await vi.runAllTimersAsync();
  expect(view.search).not.toHaveBeenCalled();
  view.field.dispatchEvent(new CompositionEvent("compositionend"));
  await vi.runAllTimersAsync();
  expect(view.search).toHaveBeenCalledWith(
    "book",
    ["intro", "chapter", "appendix"],
    "山",
    expect.any(AbortSignal),
  );
  const signal = view.jump.mock.calls[0]?.[3] as AbortSignal;
  view.session.close();
  expect(signal.aborted).toBe(true);
  expect(view.field.value).toBe("山");
});

it("reprend la requête et le rang à la réouverture sans rescanner l’ouvrage", async () => {
  const view = fixture();
  view.query("Écho du port");
  await vi.runAllTimersAsync();
  view.next.click();
  expect(view.count.textContent).toBe("3/3");
  view.close.click();
  const jumpCount = view.jump.mock.calls.length;
  view.source.mockReturnValue({
    key: "book",
    order: ["intro", "chapter", "appendix"],
    current: "appendix",
  });
  view.panel.open = true;
  view.panel.dispatchEvent(new Event("toggle"));
  await vi.runAllTimersAsync();
  expect(view.field.value).toBe("Écho du port");
  expect(view.count.textContent).toBe("3/3");
  expect(view.search).toHaveBeenCalledTimes(1);
  expect(view.jump).toHaveBeenCalledTimes(jumpCount);

  view.session.reset();
  view.source.mockReturnValue({
    key: "other",
    order: ["chapter"],
    current: "chapter",
  });
  view.panel.open = true;
  view.panel.dispatchEvent(new Event("toggle"));
  expect(view.field.value).toBe("");
  expect(view.count.textContent).toBe("");
});

it("conserve une recherche sans résultat, et relance une recherche interrompue en cours", async () => {
  const view = fixture();
  view.search.mockResolvedValueOnce(results([]));
  view.query("absent");
  await vi.runAllTimersAsync();
  view.close.click();
  view.panel.open = true;
  view.panel.dispatchEvent(new Event("toggle"));
  await vi.runAllTimersAsync();
  expect(view.field.value).toBe("absent");
  expect(view.status.textContent).toBe("Aucun résultat.");
  expect(view.search).toHaveBeenCalledTimes(1);

  view.query("nouveau");
  view.close.click();
  await vi.runAllTimersAsync();
  expect(view.search).toHaveBeenCalledTimes(1);
  view.panel.open = true;
  view.panel.dispatchEvent(new Event("toggle"));
  await vi.runAllTimersAsync();
  expect(view.search).toHaveBeenLastCalledWith(
    "book",
    ["intro", "chapter", "appendix"],
    "nouveau",
    expect.any(AbortSignal),
  );
});
