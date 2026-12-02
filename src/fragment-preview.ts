import type { ImportedFragment } from "./import";
import { isSupportedPandocAttributes } from "./import/pandoc-containers";
import { readFragment, readResources } from "./storage";

interface FragmentView {
  element: HTMLElement;
  dispose: () => void;
}

export interface LegacyOpeningContext {
  kind: "opening" | "closing";
  siblingId: string;
}

export function legacyOpeningContext(
  order: readonly string[],
  index: number,
): LegacyOpeningContext | undefined {
  const siblingId = order[index === 0 ? 1 : 0];
  if (index >= 2 || !siblingId) return undefined;
  return { kind: index === 0 ? "opening" : "closing", siblingId };
}

function markerParagraph(node: Element | null) {
  if (
    node instanceof HTMLParagraphElement &&
    node.attributes.length === 1 &&
    node.hasAttribute("data-block-id") &&
    node.childNodes.length === 1 &&
    node.firstChild?.nodeType === Node.TEXT_NODE
  )
    return node;
  return undefined;
}

function openingMarker(content: DocumentFragment, fragment: ImportedFragment) {
  if (
    fragment.sectionId !== "section-prelude" ||
    content.childNodes.length !== 1
  )
    return undefined;
  const paragraph = markerParagraph(content.firstElementChild);
  const fence = /^(:{3,})[ \t]+(\{[^{}\r\n]+\})$/u.exec(
    paragraph?.textContent.trim() ?? "",
  );
  if (!paragraph || !fence || !isSupportedPandocAttributes(fence[2]!))
    return undefined;
  return { paragraph, width: fence[1]!.length };
}

function closingMarker(content: DocumentFragment) {
  if (!/^H[1-6]$/.test(content.firstElementChild?.tagName ?? ""))
    return undefined;
  const paragraph = markerParagraph(content.lastElementChild);
  const fence = paragraph?.textContent.trim() ?? "";
  if (!paragraph || !/^:{3,}$/.test(fence)) return undefined;
  return { paragraph, width: fence.length };
}

export async function hideLegacyOpeningDelimiter(
  content: DocumentFragment,
  fragment: ImportedFragment,
  key: string,
  context: LegacyOpeningContext,
  signal: AbortSignal,
) {
  const opening = context.kind === "opening";
  const marker = opening
    ? openingMarker(content, fragment)
    : closingMarker(content);
  if (!marker) return false;
  // Optional compatibility check. A missing neighbour must not hide any content.
  const sibling = await readFragment(key, context.siblingId, signal).catch(
    () => undefined,
  );
  signal.throwIfAborted();
  if (!sibling || sibling.html.length > 256_000) return false;
  const template = document.createElement("template");
  template.innerHTML = sibling.html;
  const opposite = opening
    ? closingMarker(template.content)
    : openingMarker(template.content, sibling);
  if (opposite?.width !== marker.width) return false;
  marker.paragraph.hidden = true;
  return opening;
}

function showMissingImage(image: HTMLImageElement) {
  const message = document.createElement("span");
  message.setAttribute("role", "status");
  message.textContent = image.alt
    ? `Image indisponible · ${image.alt}`
    : "Image indisponible.";
  image.replaceWith(message);
}

export async function loadFragmentView(
  key: string,
  fragmentId: string,
  signal: AbortSignal,
  configure?: (fragment: DocumentFragment) => void,
  legacyOpening?: LegacyOpeningContext,
): Promise<FragmentView> {
  signal.throwIfAborted();
  const fragment = await readFragment(key, fragmentId, signal);
  signal.throwIfAborted();
  if (!fragment) throw new Error("Fragment introuvable.");
  const resources = fragment.resourceIds.length
    ? await readResources(key, fragment.resourceIds, signal)
    : [];
  signal.throwIfAborted();

  const element = document.createElement("div");
  element.dataset.readerFragment = fragmentId;
  const objectUrls = new Map<string, string>();

  function dispose() {
    element.remove();
    for (const url of objectUrls.values()) URL.revokeObjectURL(url);
    objectUrls.clear();
  }

  try {
    for (const { id, mimeType, bytes } of resources) {
      if (!objectUrls.has(id))
        objectUrls.set(
          id,
          URL.createObjectURL(new Blob([bytes], { type: mimeType })),
        );
    }
    const template = document.createElement("template");
    // IndexedDB holds sanitized HTML serialized by the importer and its own resource markers.
    template.innerHTML = fragment.html;
    if (
      legacyOpening &&
      (await hideLegacyOpeningDelimiter(
        template.content,
        fragment,
        key,
        legacyOpening,
        signal,
      ))
    )
      element.dataset.legacyOpening = "true";
    attachImages(template.content, objectUrls);
    wrapTables(template.content);
    configure?.(template.content);
    signal.throwIfAborted();
    element.append(template.content);
    return { element, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}

export function createFragmentRenderer(container: HTMLElement) {
  let pending: AbortController | undefined;
  let displayed: FragmentView | undefined;

  function clear() {
    pending?.abort();
    pending = undefined;
    container.replaceChildren();
    displayed?.dispose();
    displayed = undefined;
  }

  async function open(
    key: string,
    fragmentId: string | undefined,
    configure?: (fragment: DocumentFragment) => void,
  ) {
    clear();
    if (!fragmentId) return false;
    const request = new AbortController();
    pending = request;
    try {
      const view = await loadFragmentView(
        key,
        fragmentId,
        request.signal,
        configure,
      );
      if (request.signal.aborted) {
        view.dispose();
        return false;
      }
      displayed = view;
      container.replaceChildren(...view.element.childNodes);
      return true;
    } catch (error) {
      if (request.signal.aborted) return false;
      clear();
      throw error;
    } finally {
      if (pending === request) pending = undefined;
    }
  }

  return { open, clear };
}

function attachImages(container: DocumentFragment, urls: Map<string, string>) {
  for (const image of container.querySelectorAll<HTMLImageElement>(
    "img[data-resource-id]",
  )) {
    const url = urls.get(image.dataset.resourceId!);
    if (url) {
      image.addEventListener("error", () => showMissingImage(image), {
        once: true,
      });
      image.src = url;
    } else {
      showMissingImage(image);
    }
  }
}

function wrapTables(container: DocumentFragment) {
  for (const table of container.querySelectorAll("table")) {
    const region = document.createElement("div");
    region.className = "reader-table";
    region.tabIndex = 0;
    region.setAttribute("role", "region");
    region.setAttribute("aria-label", table.caption?.textContent || "Tableau");
    table.replaceWith(region);
    region.append(table);
  }
}
