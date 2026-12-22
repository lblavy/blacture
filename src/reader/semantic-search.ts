import { readManifest, type CatalogEntry, type Manifest } from "../storage";
import { normalizedQuery, normalizedText, scanBookText } from "./book-search";
import { sectionPath, type LibrarySearchHit } from "./library-search";
import {
  indexedFragmentIds,
  pruneIndex,
  readIndexedFragments,
  saveIndexedFragment,
  withSemanticIndex,
  type IndexedPassage,
} from "./semantic-index";

export interface SemanticEmbedder {
  version: string;
  embed(text: string, signal: AbortSignal): Promise<Float32Array>;
}

export interface SemanticProgress {
  phase: "index" | "search";
  completed: number;
  total: number;
  title: string;
}

export interface SemanticSearchOptions {
  exclude?: SemanticSearchOrigin;
  hybrid?: boolean;
  onBookError?: (entry: CatalogEntry) => void;
}

export interface SemanticSearchOrigin {
  editionKey: string;
  fragmentId: string;
  endFragmentId?: string;
}

type Progress = (progress: SemanticProgress) => void;
type Passage = Omit<IndexedPassage, "vector">;
const maxWords = 150;
const maxCharacters = 900;
const resultLimit = 100;
const strongSimilarity = 0.35;
const supportingSimilarity = 0.25;
const readBatch = 24;
const timeBudget = 12;
const wordPattern =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|[^\s\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+/gu;

function anchorLocator(source: string) {
  const normalized = normalizedText(source);
  const cursors = new Map<string, { next: number; count: number }>();
  let originalOffset = 0;
  let normalizedOffset = 0;

  function occurrence(term: string) {
    if (!term) return undefined;
    const cursor = cursors.get(term) ?? {
      next: normalized.indexOf(term),
      count: 0,
    };
    while (cursor.next >= 0 && cursor.next < normalizedOffset) {
      cursor.next = normalized.indexOf(term, cursor.next + term.length);
      cursor.count++;
    }
    cursors.set(term, cursor);
    return cursor.next === normalizedOffset ? cursor.count : undefined;
  }
  return (text: string, offset: number): Passage | undefined => {
    const first = text.match(wordPattern)?.[0] ?? text;
    const letters = Array.from(first);
    normalizedOffset += normalizedText(
      source.slice(originalOffset, offset),
    ).length;
    originalOffset = offset;
    const matchText = letters.slice(0, 40).join("");
    const exact = occurrence(normalizedQuery(matchText));
    if (exact !== undefined) return { text, matchText, occurrence: exact };
    const single = letters[0] ?? "";
    const fallback = occurrence(normalizedQuery(single));
    if (fallback !== undefined)
      return { text, matchText: single, occurrence: fallback };
    return undefined;
  };
}

function* tokens(block: string) {
  for (const token of block.matchAll(wordPattern)) {
    if (token[0].length <= maxCharacters) {
      yield { index: token.index, length: token[0].length };
      continue;
    }
    for (const part of token[0].matchAll(/[\s\S]{1,450}/gu))
      yield { index: token.index + part.index, length: part[0].length };
  }
}

function* blockPieces(block: string, offset: number) {
  let start = 0;
  let words = 0;
  for (const token of tokens(block)) {
    if (
      words &&
      (words >= maxWords || token.index + token.length - start > maxCharacters)
    ) {
      yield {
        text: block.slice(start, token.index).trim(),
        offset: offset + start,
        words,
      };
      start = token.index;
      words = 0;
    }
    words++;
  }
  if (words)
    yield { text: block.slice(start).trim(), offset: offset + start, words };
}

function* pieces(source: string) {
  for (const block of source.matchAll(/[^\0]+/gu)) {
    const trimmed = block[0].trim();
    if (!trimmed) continue;
    yield* blockPieces(trimmed, block.index + block[0].indexOf(trimmed));
  }
}

function* chunkText(source: string): Generator<Passage> {
  const anchor = anchorLocator(source);
  let pendingText = "";
  let pendingWords = 0;
  let pendingOffset = 0;
  for (const piece of pieces(source)) {
    if (
      pendingText &&
      (pendingWords + piece.words > maxWords ||
        pendingText.length + piece.text.length + 1 > maxCharacters)
    ) {
      const passage = anchor(pendingText, pendingOffset);
      if (passage) yield passage;
      pendingText = "";
      pendingWords = 0;
    }
    if (!pendingText) pendingOffset = piece.offset;
    pendingText += pendingText ? `\n${piece.text}` : piece.text;
    pendingWords += piece.words;
  }
  if (pendingText) {
    const passage = anchor(pendingText, pendingOffset);
    if (passage) yield passage;
  }
}

function normalizeVector(vector: Float32Array) {
  const norm = Math.hypot(...vector);
  if (!Number.isFinite(norm)) throw new Error("Vecteur sémantique invalide.");
  return norm ? Float32Array.from(vector, (value) => value / norm) : vector;
}

async function indexEntry(
  db: IDBDatabase,
  entry: CatalogEntry,
  manifest: Manifest,
  embedder: SemanticEmbedder,
  signal: AbortSignal,
  progress: Progress,
) {
  const order = manifest.sections.flatMap((section) => section.fragmentIds);
  const existing = await indexedFragmentIds(db, embedder.version, entry.key);
  const firstMissing = order.findIndex((id) => !existing.has(id));
  const start = firstMissing === -1 ? order.length : firstMissing;
  let completed = start;
  const report = () =>
    progress({
      phase: "index",
      completed,
      total: order.length,
      title: entry.title,
    });
  report();
  let started = performance.now();
  for await (const { fragmentId, text } of scanBookText(
    entry.key,
    order,
    signal,
    start,
  )) {
    const passages: IndexedPassage[] = [];
    for (const passage of chunkText(text)) {
      signal.throwIfAborted();
      const vector = normalizeVector(
        await embedder.embed(passage.text, signal),
      );
      signal.throwIfAborted();
      passages.push({ ...passage, vector });
      if (performance.now() - started >= timeBudget) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        signal.throwIfAborted();
        started = performance.now();
      }
    }
    await saveIndexedFragment(db, {
      version: embedder.version,
      editionKey: entry.key,
      fragmentId,
      passages,
    });
    completed++;
    report();
    signal.throwIfAborted();
  }
  return order;
}

function cosine(a: Float32Array, b: Float32Array) {
  if (a.length !== b.length) throw new Error("Version d’index incompatible.");
  let score = 0;
  for (let i = 0; i < a.length; i++) score += a[i]! * b[i]!;
  return score;
}

export function semanticTerms(text: string) {
  return new Set(
    normalizedQuery(text).match(
      /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|[\p{L}\p{N}]+/gu,
    ) ?? [],
  );
}

function queryTerms(query: string) {
  const all = [...semanticTerms(query)];
  // Short words count for a complete match, but keep their previous zero
  // weight in the hybrid ranking. CJK characters still rank individually.
  const ranked = all.filter((word) =>
    /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|.{3,}/u.test(word),
  );
  // Calibrated with the demo corpus and the B37 paraphrase test.
  const longWords = ranked.filter((word) => /.{3,}/u.test(word)).length;
  return { all, ranked, allowSupporting: longWords >= 5 };
}

function rankPassage(similarity: number, context: SearchContext, text: string) {
  if (!context.options.hybrid) return similarity > 0 ? similarity : undefined;
  const { all, ranked, allowSupporting } = context.lexical;
  const available = semanticTerms(text);
  const strong =
    similarity >= strongSimilarity ||
    (all.length > 0 && all.every((term) => available.has(term)));
  if (strong) context.hasStrongMatch = true;
  else if (!allowSupporting || similarity < supportingSimilarity)
    return undefined;
  const overlap = ranked.length
    ? ranked.filter((term) => available.has(term)).length / ranked.length
    : 0;
  return similarity * 0.7 + overlap * 0.3;
}

interface RankedHit {
  score: number;
  hit: LibrarySearchHit;
}

function addRanked(results: RankedHit[], item: RankedHit) {
  const index = results.findIndex((current) => current.score < item.score);
  if (index === -1) results.push(item);
  else results.splice(index, 0, item);
  if (results.length > resultLimit) results.pop();
}

function shortExcerpt(text: string, query: string) {
  const match = normalizedQuery(text).indexOf(normalizedQuery(query));
  const start = Math.max(0, match - 70);
  const end = Math.min(text.length, start + 350);
  return `${start ? "…" : ""}${text.slice(start, end).replace(/\s+/gu, " ")}${end < text.length ? "…" : ""}`;
}

interface SearchContext {
  version: string;
  query: string;
  vector: Float32Array;
  lexical: ReturnType<typeof queryTerms>;
  hasStrongMatch: boolean;
  options: SemanticSearchOptions;
  results: RankedHit[];
  signal: AbortSignal;
  progress: Progress;
}

function scorePassages(
  passages: IndexedPassage[],
  source: Omit<LibrarySearchHit, "occurrence" | "excerpt">,
  context: SearchContext,
) {
  const { vector, results, query } = context;
  for (const passage of passages) {
    const similarity = cosine(vector, passage.vector);
    const score = rankPassage(similarity, context, passage.text);
    if (
      score === undefined ||
      (results.length >= resultLimit && score <= results.at(-1)!.score)
    )
      continue;
    addRanked(results, {
      score,
      hit: {
        ...source,
        occurrence: passage.occurrence,
        matchText: passage.matchText,
        excerpt: shortExcerpt(passage.text, query),
        pendingFocus: {
          text: passage.text,
          queryVector: vector,
          ...(context.options.hybrid
            ? { preferredTerms: context.lexical.all }
            : {}),
        },
      },
    });
  }
}

async function scanEntry(
  db: IDBDatabase,
  entry: CatalogEntry,
  manifest: Manifest,
  order: string[],
  context: SearchContext,
) {
  const excluded = excludedFragments(entry.key, order, context.options.exclude);
  const sections = new Map(
    manifest.sections.map((section) => [section.id, section]),
  );
  const fragmentSections = new Map(
    manifest.sections.flatMap((section) =>
      section.fragmentIds.map((id) => [id, section.id] as const),
    ),
  );
  for (let index = 0; index < order.length; index += readBatch) {
    context.signal.throwIfAborted();
    const fragments = await readIndexedFragments(
      db,
      context.version,
      entry.key,
      order.slice(index, index + readBatch),
    );
    for (const fragment of fragments) {
      if (!fragment) throw new Error("Un passage manque dans l’index.");
      if (excluded.has(fragment.fragmentId)) continue;
      const path = sectionPath(
        fragmentSections.get(fragment.fragmentId) ?? "",
        sections,
      );
      scorePassages(
        fragment.passages,
        {
          editionKey: entry.key,
          title: entry.title,
          fragmentId: fragment.fragmentId,
          path,
        },
        context,
      );
    }
    context.progress({
      phase: "search",
      completed: Math.min(index + readBatch, order.length),
      total: order.length,
      title: entry.title,
    });
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  context.signal.throwIfAborted();
}

function excludedFragments(
  key: string,
  order: readonly string[],
  origin?: SemanticSearchOrigin,
) {
  if (origin?.editionKey !== key) return new Set<string>();
  const start = order.indexOf(origin.fragmentId);
  const end = order.indexOf(origin.endFragmentId ?? origin.fragmentId);
  if (start < 0 || end < 0) return new Set([origin.fragmentId]);
  return new Set(order.slice(Math.min(start, end), Math.max(start, end) + 1));
}

export async function searchSemanticLibrary(
  entries: readonly CatalogEntry[],
  query: string,
  embedder: SemanticEmbedder,
  signal: AbortSignal,
  onProgress: Progress = () => {},
  options: SemanticSearchOptions = {},
): Promise<LibrarySearchHit[]> {
  signal.throwIfAborted();
  if (!query.trim() || !entries.length) return [];
  return withSemanticIndex(async (db) => {
    signal.throwIfAborted();
    await pruneIndex(db, entries, embedder.version);
    const vector = normalizeVector(await embedder.embed(query, signal));
    const results: RankedHit[] = [];
    const context: SearchContext = {
      version: embedder.version,
      query,
      vector,
      lexical: queryTerms(query),
      hasStrongMatch: false,
      options,
      results,
      signal,
      progress: onProgress,
    };
    for (const entry of entries) {
      signal.throwIfAborted();
      try {
        const manifest = await readManifest(entry.key, signal);
        if (!manifest) throw new Error("Un ouvrage n’est plus disponible.");
        const order = await indexEntry(
          db,
          entry,
          manifest,
          embedder,
          signal,
          onProgress,
        );
        await scanEntry(db, entry, manifest, order, context);
      } catch (error) {
        signal.throwIfAborted();
        if (!options.onBookError) throw error;
        options.onBookError(entry);
      }
    }
    // A strong match may arrive in the last book. Keep weaker paraphrases
    // in the bounded ranking until we know whether the query has support.
    if (options.hybrid && !context.hasStrongMatch) return [];
    return results.map((item) => item.hit);
  });
}
