import { findBookSearchRange, type BookSearchMatch } from "./book-search";
import { readingViewport, scrollReadingBy } from "./viewport";

const highlightName = "reader-search-match";

export function clearSearchHighlight() {
  globalThis.CSS?.highlights?.delete(highlightName);
}

function scrollSearchRange(
  range: Range,
  view: HTMLElement,
  header: HTMLElement,
) {
  const rect = range.getClientRects()[0];
  if (!rect) return;
  const table =
    range.startContainer.parentElement?.closest<HTMLElement>(".reader-table");
  if (table) {
    const limits = table.getBoundingClientRect();
    if (rect.left < limits.left || rect.right > limits.right)
      table.scrollLeft += rect.left - limits.left;
  }
  const { top, bottom } = readingViewport(
    view,
    header,
    window.visualViewport?.height,
  );
  scrollReadingBy(view, rect.top - (top + bottom) / 2);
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
  scrollSearchRange(range, view, header);
  return true;
}
