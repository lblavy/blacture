import type { BookmarkTarget } from "../domain/bookmarks";
import type { ReadingIndex } from "../domain/progress";
import { readingCandidate } from "./reading-observer";

interface CandidateBlock {
  id: string;
  fragmentId: string;
  element: HTMLElement;
  box: DOMRect;
}

function blocksNearViewport(
  contents: HTMLElement,
  index: ReadingIndex,
  top: number,
) {
  return Array.from(contents.children).flatMap((fragment): CandidateBlock[] => {
    const fragmentId = fragment.getAttribute("data-reader-fragment");
    if (!fragmentId || !Object.hasOwn(index.fragments, fragmentId)) return [];
    const bounds = fragment.getBoundingClientRect();
    if (bounds.bottom <= top || bounds.top >= window.innerHeight) return [];
    const ids = new Set(index.fragments[fragmentId]?.map(({ id }) => id));
    return [
      ...fragment.querySelectorAll<HTMLElement>("[data-block-id]"),
    ].flatMap((element) => {
      const id = element.dataset.blockId;
      return id && ids.has(id)
        ? [{ id, fragmentId, element, box: element.getBoundingClientRect() }]
        : [];
    });
  });
}

function excerpt(text: string) {
  const normalized = text.slice(0, 1200).trim().replace(/\s+/gu, " ");
  return normalized.length > 120
    ? `${normalized.slice(0, 119).trimEnd()}…`
    : normalized;
}

export function visibleBookmarkTarget(
  {
    contents,
    toolbar,
    currentFragment,
  }: {
    contents: HTMLElement;
    toolbar: HTMLElement;
    currentFragment: string;
  },
  index: ReadingIndex,
  editionId: string,
  sectionOf: (fragmentId: string) => { id: string; title: string } | undefined,
): BookmarkTarget | undefined {
  const top = Math.max(0, toolbar.getBoundingClientRect().bottom);
  const blocks = blocksNearViewport(contents, index, top);
  const viewport = {
    top,
    left: 0,
    bottom: window.innerHeight,
    right: window.innerWidth,
  };
  const currentBlocks = blocks.filter(
    ({ fragmentId }) => fragmentId === currentFragment,
  );
  const candidate =
    readingCandidate(currentBlocks, viewport) ??
    readingCandidate(blocks, viewport);
  const chosen = candidate && blocks.find(({ id }) => id === candidate.id);
  if (!chosen) return;
  const { fragmentId, id, element } = chosen;
  const section = sectionOf(fragmentId);
  if (!section) return;
  return {
    editionId,
    sectionId: section.id,
    title: section.title.slice(0, 240),
    excerpt: excerpt(element.textContent ?? ""),
    position: { fragmentId, blockId: id },
  };
}
