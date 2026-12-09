import type { BookmarkSelection } from "./domain/bookmarks";

type BlockAddress = Pick<BookmarkSelection["start"], "fragmentId" | "blockId">;

export function findBookmarkBlock(
  contents: HTMLElement,
  { fragmentId, blockId }: BlockAddress,
) {
  const fragment = Array.from(contents.children).find(
    (element) => element.getAttribute("data-reader-fragment") === fragmentId,
  );
  if (typeof globalThis.CSS?.escape === "function")
    return fragment?.querySelector(`[data-block-id="${CSS.escape(blockId)}"]`);
  return Array.from(fragment?.querySelectorAll("[data-block-id]") ?? []).find(
    (element) => element.getAttribute("data-block-id") === blockId,
  );
}

function restoreEndpoint(
  contents: HTMLElement,
  endpoint: BookmarkSelection["start"],
) {
  const block = findBookmarkBlock(contents, endpoint);
  if (!block) return;
  const walk = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  let remainder = endpoint.offset;
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const length = (node as Text).length;
    if (remainder <= length) return { node, offset: remainder };
    remainder -= length;
  }
  return undefined;
}

export function restoreBookmarkRange(
  contents: HTMLElement,
  selection: BookmarkSelection,
) {
  const start = restoreEndpoint(contents, selection.start);
  const end = restoreEndpoint(contents, selection.end);
  if (!start || !end) return;
  const range = document.createRange();
  range.setStart(start.node, start.offset);
  range.setEnd(end.node, end.offset);
  return range.toString() === selection.quote ? range : undefined;
}
