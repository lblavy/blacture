import {
  hideLegacyOpeningDelimiter,
  legacyOpeningContext,
} from "../fragment-preview";
import { readFragmentBatch } from "../storage";

export interface SearchFocus {
  /** UTF-16 offset in the normalized passage from its indexed anchor. */
  offset: number;
  text: string;
}

export interface BookSearchMatch {
  fragmentId: string;
  occurrence: number;
  focus?: SearchFocus;
}

export interface BookSearchResults {
  readonly length: number;
  at(index: number): BookSearchMatch | undefined;
  firstIn(fragmentId: string): number | undefined;
}

interface MatchSpan {
  fragmentId: string;
  start: number;
  end: number;
}

interface TextSource {
  text: string;
  nodes: { node: Text; start: number; end: number }[];
}

const batchSize = 24;
const timeBudget = 12;
const blockBoundary = "\0";
const excluded = "[hidden], script, style, template";
const blockElements = new Set(
  "ADDRESS ARTICLE ASIDE BLOCKQUOTE BR CAPTION DD DETAILS DIV DL DT FIGCAPTION FIGURE FOOTER FORM H1 H2 H3 H4 H5 H6 HEADER HR IMG LI MAIN NAV OL P PRE SECTION SUMMARY TABLE TBODY TD TFOOT TH THEAD TR UL".split(
    " ",
  ),
);

export function normalizedText(text: string) {
  return text
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replaceAll("ς", "σ")
    .replace(/\s+/gu, " ");
}

export function normalizedQuery(query: string) {
  const term = normalizedText(query).trim();
  return term.includes(blockBoundary) ? "" : term;
}

function isMissingImageLabel(node: Element) {
  return node.tagName === "SPAN" && node.getAttribute("role") === "status";
}

function* textParts(root: Node): Generator<Text | string> {
  const pending: (Node | null)[] = Array.from(root.childNodes).reverse();
  while (pending.length) {
    const node = pending.pop();
    if (node == null) {
      yield blockBoundary;
      continue;
    }
    if (node.nodeType === Node.TEXT_NODE) {
      yield node as Text;
      continue;
    }
    if (!(node instanceof Element) || node.matches(excluded)) continue;
    if (isMissingImageLabel(node)) {
      yield blockBoundary;
      continue;
    }
    if (blockElements.has(node.tagName)) {
      yield blockBoundary;
      pending.push(null);
    }
    for (let child = node.lastChild; child; child = child.previousSibling)
      pending.push(child);
  }
}

function* matchingOffsets(text: string, term: string) {
  for (
    let offset = text.indexOf(term);
    offset !== -1;
    offset = text.indexOf(term, offset + term.length)
  )
    yield offset;
}

function searchableText(content: DocumentFragment) {
  const parts: string[] = [];
  for (const part of textParts(content))
    parts.push(typeof part === "string" ? part : part.data);
  return parts.join("");
}

function countMatches(text: string, term: string) {
  let count = 0;
  const matches = matchingOffsets(normalizedText(text), term);
  while (!matches.next().done) count++;
  return count;
}

function locateMatch(spans: readonly MatchSpan[], index: number) {
  let first = 0;
  let last = spans.length - 1;
  while (first <= last) {
    const middle = Math.floor((first + last) / 2);
    const span = spans[middle]!;
    if (index >= span.end) first = middle + 1;
    else if (index < span.start) last = middle - 1;
    else return { fragmentId: span.fragmentId, occurrence: index - span.start };
  }
  return undefined;
}

function searchResults(spans: readonly MatchSpan[]): BookSearchResults {
  const starts = new Map(
    spans.map(({ fragmentId, start }) => [fragmentId, start]),
  );
  const length = spans.at(-1)?.end ?? 0;
  return {
    length,
    at(index) {
      return Number.isInteger(index)
        ? locateMatch(spans, index < 0 ? length + index : index)
        : undefined;
    },
    firstIn: (fragmentId) => starts.get(fragmentId),
  };
}

export async function* scanBookText(
  key: string,
  order: readonly string[],
  signal: AbortSignal,
  startAt = 0,
) {
  signal.throwIfAborted();
  const template = document.createElement("template");
  let started = performance.now();
  for (let index = startAt; index < order.length; index += batchSize) {
    const ids = order.slice(index, index + batchSize);
    const fragments = await readFragmentBatch(key, ids, signal);
    signal.throwIfAborted();
    if (fragments.length !== ids.length)
      throw new Error("Un passage manque dans cet ouvrage.");
    for (const [offset, fragment] of fragments.entries()) {
      signal.throwIfAborted();
      // Parse in a template so the scan neither mounts HTML nor loads resources.
      template.innerHTML = fragment.html;
      const context = legacyOpeningContext(order, index + offset);
      if (context)
        await hideLegacyOpeningDelimiter(
          template.content,
          fragment,
          key,
          context,
          signal,
        );
      const text = searchableText(template.content);
      template.content.replaceChildren();
      yield { fragmentId: fragment.id, sectionId: fragment.sectionId, text };
      if (performance.now() - started < timeBudget) continue;
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      signal.throwIfAborted();
      started = performance.now();
    }
  }
  signal.throwIfAborted();
}

export async function searchBook(
  key: string,
  order: readonly string[],
  query: string,
  signal: AbortSignal,
): Promise<BookSearchResults> {
  signal.throwIfAborted();
  const term = normalizedQuery(query);
  if (!term) return searchResults([]);
  const spans: MatchSpan[] = [];
  let total = 0;
  for await (const { fragmentId, text } of scanBookText(key, order, signal)) {
    const count = countMatches(text, term);
    if (count) {
      spans.push({ fragmentId, start: total, end: total + count });
      total += count;
    }
  }
  return searchResults(spans);
}

function textSource(view: HTMLElement): TextSource {
  const nodes: TextSource["nodes"] = [];
  const parts: string[] = [];
  let length = 0;
  for (const part of textParts(view)) {
    const text = typeof part === "string" ? part : part.data;
    if (typeof part !== "string")
      nodes.push({ node: part, start: length, end: length + text.length });
    length += text.length;
    parts.push(text);
  }
  return { text: parts.join(""), nodes };
}

function findOffset(text: string, term: string, occurrence: number) {
  let index = 0;
  for (const offset of matchingOffsets(text, term)) {
    if (index++ === occurrence) return offset;
  }
  return undefined;
}

function* originalSpans(text: string) {
  let offset = 0;
  // Preserve a base letter's combining marks and never split a surrogate pair.
  for (const { 0: part, index } of text.matchAll(
    /\s+|[^\s\p{M}]\p{M}*|\p{M}+/gu,
  )) {
    const next = offset + normalizedText(part).length;
    if (next > offset)
      yield {
        normalizedStart: offset,
        normalizedEnd: next,
        start: index,
        end: index + part.length,
      };
    offset = next;
  }
}

function originalOffsets(text: string, start: number, end: number) {
  let first: number | undefined;
  for (const span of originalSpans(text)) {
    if (span.normalizedStart <= start && start < span.normalizedEnd)
      first = span.start;
    if (
      first !== undefined &&
      span.normalizedStart < end &&
      end <= span.normalizedEnd
    )
      return { start: first, end: span.end };
  }
  return undefined;
}

function contextualExcerpt(text: string, start: number, end: number) {
  const before = Array.from(
    text
      .slice(Math.max(0, start - 150), start)
      .split(blockBoundary)
      .at(-1) ?? "",
  );
  const after = Array.from(
    text.slice(end, end + 150).split(blockBoundary)[0] ?? "",
  );
  const prefix = `${before.length > 70 ? "…" : ""}${before.slice(-70).join("")}`;
  const suffix = `${after.slice(0, 70).join("")}${after.length > 70 ? "…" : ""}`;
  const left = prefix.replace(/\s+/gu, " ").trimStart();
  const match = text.slice(start, end).replace(/\s+/gu, " ");
  return {
    excerpt: left + match + suffix.replace(/\s+/gu, " ").trimEnd(),
    highlight: { start: left.length, end: left.length + match.length },
  };
}

export function* matchingExcerptsWithHighlights(text: string, term: string) {
  if (!term) return;
  const normalized = normalizedText(text);
  const spans = originalSpans(text);
  let current = spans.next();
  for (const offset of matchingOffsets(normalized, term)) {
    const end = offset + term.length;
    while (!current.done && current.value.normalizedEnd <= offset)
      current = spans.next();
    if (current.done) return;
    const start = current.value.start;
    while (!current.done && current.value.normalizedEnd < end)
      current = spans.next();
    if (current.done) return;
    yield contextualExcerpt(text, start, current.value.end);
  }
}

function expandDetails(view: HTMLElement, range: Range) {
  const node = range.commonAncestorContainer;
  const element = node instanceof Element ? node : node.parentElement;
  for (
    let details = element?.closest("details");
    details && view.contains(details);
    details = details.parentElement?.closest("details")
  ) {
    if (!details.querySelector(":scope > summary")?.contains(node))
      details.open = true;
  }
}

function focusOffsets(text: string, anchor: number, focus: SearchFocus) {
  // Semantic passages join adjacent blocks with one line break. Preserve raw
  // offsets by replacing each block marker before collapsing whitespace.
  const tail = text.slice(anchor).replaceAll(blockBoundary, " ");
  const term = normalizedQuery(focus.text);
  if (!term || !normalizedText(tail).startsWith(term, focus.offset)) return;
  const offsets = originalOffsets(
    tail,
    focus.offset,
    focus.offset + term.length,
  );
  if (offsets)
    return { start: anchor + offsets.start, end: anchor + offsets.end };
  return;
}

export function findBookSearchRange(
  view: HTMLElement,
  query: string,
  occurrence: number,
  focus?: SearchFocus,
): Range | undefined {
  const term = normalizedQuery(query);
  if (!term) return;
  const { text, nodes } = textSource(view);
  const start = findOffset(normalizedText(text), term, occurrence);
  if (start === undefined) return;
  const anchor = originalOffsets(text, start, start + term.length);
  if (!anchor) return;
  const offsets = focus ? focusOffsets(text, anchor.start, focus) : anchor;
  if (!offsets) return;
  const first = nodes.find(
    ({ start, end }) => start <= offsets.start && offsets.start < end,
  );
  const last = nodes.find(
    ({ start, end }) => start < offsets.end && offsets.end <= end,
  );
  if (!first || !last) return;
  const range = view.ownerDocument.createRange();
  range.setStart(first.node, offsets.start - first.start);
  range.setEnd(last.node, offsets.end - last.start);
  expandDetails(view, range);
  return range;
}
