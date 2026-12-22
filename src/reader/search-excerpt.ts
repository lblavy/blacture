import { normalizedText } from "./book-search";
import type { LibrarySearchHit } from "./library-search";
import { semanticFocus } from "./semantic-focus";
import type { SemanticEmbedder } from "./semantic-search";

const excerptSize = 350;

function focusedExcerpt(text: string, start: number, end: number) {
  const before = text.slice(0, start);
  const phrase = text.slice(start, end);
  const match = phrase.replace(/\s+/gu, " ");
  const left = Array.from(before.replace(/\s+/gu, " "));
  const right = Array.from(text.slice(end).replace(/\s+/gu, " "));
  // Keep the entire match, with context on both sides when it is far down.
  const space = Math.max(0, excerptSize - Array.from(match).length);
  const skip = left.length <= space ? 0 : left.length - Math.min(70, space);
  const prefix = (skip ? "…" : "") + left.slice(skip).join("");
  const take = space - (left.length - skip);
  const suffix =
    right.slice(0, take).join("") + (take < right.length ? "…" : "");
  return {
    excerpt: prefix + match + suffix,
    highlight: { start: prefix.length, end: prefix.length + match.length },
    focus: { offset: normalizedText(before).length, text: phrase },
  };
}

export async function prepareSearchPage(
  hits: LibrarySearchHit[],
  embedder: SemanticEmbedder,
  signal: AbortSignal,
) {
  let started = performance.now();
  for (const hit of hits) {
    if (!hit.pendingFocus) continue;
    const { text, queryVector, preferredTerms } = hit.pendingFocus;
    const { start, end } = await semanticFocus(
      text,
      queryVector,
      embedder,
      signal,
      preferredTerms,
    );
    signal.throwIfAborted();
    Object.assign(hit, focusedExcerpt(text, start, end));
    delete hit.pendingFocus;
    if (performance.now() - started >= 12) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      signal.throwIfAborted();
      started = performance.now();
    }
  }
}
