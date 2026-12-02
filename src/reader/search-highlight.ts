import { findBookSearchRange, type BookSearchMatch } from "./book-search";

const highlightName = "reader-search-match";

export function clearSearchHighlight() {
  globalThis.CSS?.highlights?.delete(highlightName);
}

function scrollSearchRange(range: Range, header: HTMLElement) {
  const rect = range.getClientRects()[0];
  if (!rect) return;
  const table =
    range.startContainer.parentElement?.closest<HTMLElement>(".reader-table");
  if (table) {
    const limits = table.getBoundingClientRect();
    if (rect.left < limits.left || rect.right > limits.right)
      table.scrollLeft += rect.left - limits.left;
  }
  const viewportBottom = window.visualViewport?.height ?? window.innerHeight;
  const center = (header.getBoundingClientRect().bottom + viewportBottom) / 2;
  window.scrollBy({ top: rect.top - center, behavior: "instant" });
}

export function revealSearchMatch(
  view: HTMLElement,
  query: string,
  match: BookSearchMatch,
  header: HTMLElement,
) {
  const range = findBookSearchRange(view, query, match.occurrence);
  if (!range) return false;
  if (typeof Highlight !== "undefined")
    globalThis.CSS?.highlights?.set(highlightName, new Highlight(range));
  scrollSearchRange(range, header);
  return true;
}
