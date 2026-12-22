import { findBookSearchRange, type BookSearchMatch } from "./book-search";
import { paintHighlight } from "./bookmark-marks";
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
  const range = findBookSearchRange(view, query, match.occurrence, match.focus);
  if (!range && match.focus) {
    clearSearchHighlight();
    const anchor = findBookSearchRange(view, query, match.occurrence);
    if (!anchor) return false;
    scrollSearchRange(anchor, view, header);
    return true;
  }
  if (!range) return false;
  // Above passive bookmark marks (0–1), below active annotation editing (3).
  paintHighlight(highlightName, [range], 2);
  scrollSearchRange(range, view, header);
  return true;
}
