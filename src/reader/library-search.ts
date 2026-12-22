import type { ImportedSection } from "../import";
import { readManifest, type CatalogEntry } from "../storage";
import {
  matchingExcerptsWithHighlights,
  normalizedQuery,
  scanBookText,
  type SearchFocus,
} from "./book-search";

export interface LibrarySearchHit {
  editionKey: string;
  title: string;
  fragmentId: string;
  occurrence: number;
  matchText?: string;
  path: string[];
  excerpt: string;
  highlight?: { start: number; end: number };
  focus?: SearchFocus;
  pendingFocus?: {
    text: string;
    queryVector: Float32Array;
    preferredTerms?: readonly string[];
  };
}

export function sectionPath(
  sectionId: string,
  sections: ReadonlyMap<string, ImportedSection>,
) {
  const path: string[] = [];
  const visited = new Set<string>();
  let section = sections.get(sectionId);
  while (section && !visited.has(section.id)) {
    visited.add(section.id);
    path.push(section.title);
    section =
      section.parentId === null ? undefined : sections.get(section.parentId);
  }
  return path.reverse();
}

async function searchEntry(
  entry: CatalogEntry,
  term: string,
  signal: AbortSignal,
  onBatch: (hits: LibrarySearchHit[]) => void,
) {
  const manifest = await readManifest(entry.key, signal);
  if (!manifest) throw new Error("Un ouvrage n’est plus disponible.");
  const order = manifest.sections.flatMap((section) => section.fragmentIds);
  const sections = new Map(
    manifest.sections.map((section) => [section.id, section]),
  );
  for await (const { fragmentId, sectionId, text } of scanBookText(
    entry.key,
    order,
    signal,
  )) {
    const path = sectionPath(sectionId, sections);
    let occurrence = 0;
    let batch: LibrarySearchHit[] = [];
    for (const match of matchingExcerptsWithHighlights(text, term)) {
      batch.push({
        editionKey: entry.key,
        title: entry.title,
        fragmentId,
        occurrence: occurrence++,
        path,
        ...match,
      });
      if (batch.length < 48) continue;
      onBatch(batch);
      signal.throwIfAborted();
      batch = [];
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      signal.throwIfAborted();
    }
    if (batch.length) onBatch(batch);
    signal.throwIfAborted();
  }
}

export async function searchLibrary(
  entries: readonly CatalogEntry[],
  query: string,
  signal: AbortSignal,
  onBatch: (hits: LibrarySearchHit[]) => void,
  onBookError?: (entry: CatalogEntry) => void,
): Promise<void> {
  signal.throwIfAborted();
  const term = normalizedQuery(query);
  if (!term) return;
  for (const entry of entries) {
    try {
      await searchEntry(entry, term, signal, onBatch);
    } catch (error) {
      signal.throwIfAborted();
      if (!onBookError) throw error;
      onBookError(entry);
    }
  }
}
