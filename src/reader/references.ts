import type { ImportDestination } from "../import";
import { readerHash, type ReaderRoute, type ReturnPoint } from "./route";

export function getDestination(
  destinations: Record<string, ImportDestination>,
  name: string,
): ImportDestination | undefined {
  return Object.hasOwn(destinations, name) ? destinations[name] : undefined;
}

export function prepareReferences(
  fragment: DocumentFragment,
  book: string,
  destinations: Record<string, ImportDestination>,
) {
  let counter = 0;
  for (const link of fragment.querySelectorAll<HTMLAnchorElement>(
    "a[data-target-anchor]",
  )) {
    const target = getDestination(
      destinations,
      link.dataset.targetAnchor ?? "",
    );
    if (!target) continue;
    link.href = readerHash({
      book,
      fragment: target.fragmentId,
      anchor: target.elementId,
    });
    if (!link.id)
      link.dataset.readerReference = `blacture-reference-${++counter}`;
  }
  for (const link of fragment.querySelectorAll<HTMLAnchorElement>(
    "a[data-external-url]",
  )) {
    if (!externalUrl(link)) continue;
    link.setAttribute("role", "link");
    link.tabIndex = 0;
  }
}

export function externalUrl(link: HTMLAnchorElement): string | undefined {
  const raw = link.dataset.externalUrl;
  if (!raw || !/^(?:https?:\/\/|mailto:)/i.test(raw) || !URL.canParse(raw))
    return undefined;
  const url = new URL(raw);
  if (url.origin === location.origin || url.username || url.password)
    return undefined;
  return url.href;
}

export function clickedLink(event: Event): HTMLAnchorElement | null {
  return event.target instanceof Element
    ? event.target.closest("a[data-target-anchor], a[data-external-url]")
    : null;
}

export function referenceOrigin(
  link: HTMLAnchorElement,
): ReturnPoint | undefined {
  const fragment = link.closest<HTMLElement>("[data-reader-fragment]")?.dataset
    .readerFragment;
  const anchor = link.id || link.dataset.readerReference;
  if (!fragment || !anchor) return;
  const authoredAnchor = link.parentElement?.closest(
    '[id^="blacture-anchor-"]',
  )?.id;
  return { fragment, anchor, ...(authoredAnchor ? { authoredAnchor } : {}) };
}

export function isPlainClick(event: MouseEvent) {
  return (
    event.button === 0 &&
    !event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey
  );
}

export function focusPosition(
  contents: HTMLElement,
  heading: HTMLElement,
  route: ReaderRoute,
): boolean {
  if (!route.anchor && !route.block) {
    if (!heading.hasAttribute("tabindex")) heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
    heading.scrollIntoView?.({ block: "start" });
    return true;
  }
  const target = positionTarget(contents, route);
  if (!target || !contents.contains(target)) return false;
  revealPosition(target);
  return true;
}

export function openContainingDetails(node: Node) {
  for (
    let parent = node.parentElement?.closest("details");
    parent;
    parent = parent.parentElement?.closest("details")
  ) {
    parent.open = true;
  }
}

function revealPosition(target: HTMLElement) {
  openContainingDetails(target);
  // An anchor without href can report tabIndex 0 although focus() ignores it.
  if (!target.matches("[tabindex], a[href], summary")) target.tabIndex = -1;
  target.focus({ preventScroll: true });
  target.scrollIntoView?.({ block: "center" });
}

function positionTarget(contents: HTMLElement, route: ReaderRoute) {
  if (route.anchor)
    return Array.from(
      contents.querySelectorAll<HTMLElement>("[id], [data-reader-reference]"),
    ).find(
      (element) =>
        element.id === route.anchor ||
        element.dataset.readerReference === route.anchor,
    );
  return Array.from(
    contents.querySelectorAll<HTMLElement>("[data-block-id]"),
  ).find((element) => element.dataset.blockId === route.block);
}
