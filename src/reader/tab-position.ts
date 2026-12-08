import type { ReadingTabPosition } from "../domain/reading-tabs";

function viewportTop(header: HTMLElement) {
  return Math.max(0, header.getBoundingClientRect().bottom);
}

function firstVisible(elements: NodeListOf<HTMLElement>, top: number) {
  return Array.from(elements).find((element) => {
    const bounds = element.getBoundingClientRect();
    return bounds.height > 0 && bounds.bottom > top;
  });
}

function measureOffset(element: HTMLElement | undefined, top: number) {
  const bounds = element?.getBoundingClientRect();
  const offsetPx = bounds ? top - bounds.top : 0;
  const blockHeight = bounds?.height ?? 0;
  const offsetRatio = blockHeight
    ? Math.min(1, Math.max(0, offsetPx / blockHeight))
    : 0;
  return { offsetPx, offsetRatio, blockHeight };
}

export function captureTabPosition(
  contents: HTMLElement,
  header: HTMLElement,
  editionKey: string,
  fallbackFragment: string,
  preferCurrent = false,
): ReadingTabPosition {
  const top = viewportTop(header);
  const fragments = contents.querySelectorAll<HTMLElement>(
    "[data-reader-fragment]",
  );
  const current = Array.from(fragments).find((element) => {
    if (element.dataset.readerFragment !== fallbackFragment) return false;
    const bounds = element.getBoundingClientRect();
    return (
      preferCurrent || (bounds.bottom > top && bounds.top < window.innerHeight)
    );
  });
  const fragment = current ?? firstVisible(fragments, top);
  const block =
    fragment &&
    firstVisible(
      fragment.querySelectorAll<HTMLElement>("[data-block-id]"),
      top,
    );
  const blockId = block?.dataset.blockId;
  return {
    editionKey,
    fragmentId: fragment?.dataset.readerFragment ?? fallbackFragment,
    ...(blockId ? { blockId } : {}),
    ...measureOffset(block ?? fragment, top),
  };
}

export function restoreTabPosition(
  view: HTMLElement,
  header: HTMLElement,
  position: ReadingTabPosition,
) {
  const block = position.blockId
    ? Array.from(view.querySelectorAll<HTMLElement>("[data-block-id]")).find(
        (element) => element.dataset.blockId === position.blockId,
      )
    : view;
  if (!block) return;
  const bounds = block.getBoundingClientRect();
  if (!bounds.height || !position.blockHeight) return;
  const offset =
    position.offsetPx < 0 || Math.abs(bounds.height - position.blockHeight) <= 1
      ? position.offsetPx
      : bounds.height * position.offsetRatio;
  window.scrollBy({
    top: bounds.top + offset - viewportTop(header),
    behavior: "instant",
  });
  return true;
}
