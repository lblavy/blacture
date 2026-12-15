import {
  bookmarkExcerptLength,
  bookmarkQuoteLength,
  bookmarkTitleLength,
  type BookmarkSelection,
  type BookmarkTarget,
} from "../domain/bookmarks";

export { restoreBookmarkRange } from "../bookmark-range";

function sameEndpoint(
  a: BookmarkSelection["start"],
  b: BookmarkSelection["start"],
) {
  return (
    a.fragmentId === b.fragmentId &&
    a.blockId === b.blockId &&
    a.offset === b.offset
  );
}

export function sameBookmarkSelection(
  a: BookmarkSelection | undefined,
  b: BookmarkSelection | undefined,
) {
  if (!a || !b) return a === b;
  return (
    sameEndpoint(a.start, b.start) &&
    sameEndpoint(a.end, b.end) &&
    a.quote === b.quote
  );
}

function containingBlock(node: Node) {
  const element = node instanceof Element ? node : node.parentElement;
  return element?.closest<HTMLElement>("[data-block-id]");
}

function captureEndpoint(contents: HTMLElement, node: Node, offset: number) {
  const block = containingBlock(node);
  const blockId = block?.dataset.blockId;
  const fragmentId = block?.closest<HTMLElement>("[data-reader-fragment]")
    ?.dataset.readerFragment;
  if (!block || !blockId || !fragmentId || !contents.contains(block)) return;
  const prefix = document.createRange();
  prefix.setStart(block, 0);
  prefix.setEnd(node, offset);
  return { blockId, fragmentId, offset: prefix.toString().length };
}

export function captureBookmarkSelection(contents: HTMLElement, range: Range) {
  if (range.collapsed) return;
  const start = captureEndpoint(
    contents,
    range.startContainer,
    range.startOffset,
  );
  const end = captureEndpoint(contents, range.endContainer, range.endOffset);
  if (!start || !end) return;
  const quote = range.toString();
  if (!quote.trim() || quote.length > bookmarkQuoteLength) return;
  return { start, end, quote } satisfies BookmarkSelection;
}

export function selectedBookmarkTarget(
  selection: BookmarkSelection,
  editionId: string,
  section: { id: string; title: string },
): BookmarkTarget {
  const { fragmentId, blockId } = selection.start;
  return {
    editionId,
    sectionId: section.id,
    title: section.title.slice(0, bookmarkTitleLength),
    excerpt: selection.quote
      .trim()
      .replace(/\s+/gu, " ")
      .slice(0, bookmarkExcerptLength),
    position: { fragmentId, blockId },
    selection,
  };
}
