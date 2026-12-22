import { semanticTerms, type SemanticEmbedder } from "./semantic-search";

type Span = { start: number; end: number };
const sentenceLimit = 220;
const evaluationLimit = 12;
const sentences = new Intl.Segmenter("fr", { granularity: "sentence" });

function splitLong(text: string, start: number, end: number, spans: Span[]) {
  while (end - start > sentenceLimit) {
    const window = text.slice(start, start + sentenceLimit);
    let length = window.lastIndexOf(" ");
    if (length < sentenceLimit / 2) {
      length = sentenceLimit;
      if (/[\uD800-\uDBFF]$/u.test(window)) length--;
    }
    spans.push({ start, end: start + length });
    start += length;
    while (start < end && /\s/u.test(text[start]!)) start++;
  }
  if (end > start) spans.push({ start, end });
}

function candidates(text: string) {
  const spans: Span[] = [];
  let cursor = 0;
  for (const { index, segment } of sentences.segment(text)) {
    // ICU can place the closing French guillemet in the next sentence.
    let end = index + segment.trimEnd().length;
    if (end <= cursor) continue;
    if (text[index + segment.length] === "»") end = index + segment.length + 1;
    const part = text.slice(cursor, end).trimStart();
    splitLong(text, end - part.length, end, spans);
    cursor = end;
  }
  if (spans.length <= evaluationLimit) return spans;
  // Group adjacent short sentences instead of dropping the end of the passage.
  const groups: Span[] = [];
  let start = spans[0]!.start;
  for (const span of spans) {
    if (
      span.end - start < text.length / evaluationLimit &&
      span !== spans.at(-1)
    )
      continue;
    groups.push({ start, end: span.end });
    start = span.end;
    while (start < text.length && /\s/u.test(text[start]!)) start++;
  }
  return groups;
}

function relevance(query: Float32Array, vector: Float32Array, part: string) {
  if (query.length !== vector.length)
    throw new Error("Vecteurs incompatibles.");
  let dot = 0;
  for (let i = 0; i < vector.length; i++) dot += vector[i]! * query[i]!;
  const norm = Math.hypot(...vector) * Math.hypot(...query);
  const cosine = norm ? dot / norm : 0;
  const fragment =
    part.length < 8 || (part.length < 30 && !/[.!?。！？]/u.test(part));
  return fragment ? cosine - 0.1 : cosine;
}

function preferredSpans(text: string, preferredTerms?: readonly string[]) {
  const spans = candidates(text);
  if (!preferredTerms?.length || spans.length <= 1) return spans;
  const matches = spans.filter(({ start, end }) => {
    const words = semanticTerms(text.slice(start, end));
    return preferredTerms.every((term) => words.has(term));
  });
  return matches.length ? matches : spans;
}

export async function semanticFocus(
  text: string,
  queryVector: Float32Array,
  embedder: SemanticEmbedder,
  signal: AbortSignal,
  preferredTerms?: readonly string[],
) {
  signal.throwIfAborted();
  const spans = preferredSpans(text, preferredTerms);
  let best = spans[0] ?? { start: 0, end: 0 };
  if (spans.length <= 1) return best;
  let maximum = -Infinity;
  for (const span of spans) {
    const part = text.slice(span.start, span.end);
    const vector = await embedder.embed(part, signal);
    signal.throwIfAborted();
    const score = relevance(queryVector, vector, part);
    if (score > maximum) {
      maximum = score;
      best = span;
    }
  }
  return best;
}
