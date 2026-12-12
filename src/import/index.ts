import type { Root } from "hast";
import type { ConvertedPublication } from "../format-import/publication";
import { indexAnchors, rewriteReferences } from "./anchors";
import { assemble } from "./assemble";
import { compactImages } from "./compact-images";
import { sha256 } from "./identity";
import { outlineBlocks } from "./outline";
import { parseMarkdown, parsePublicationHtml } from "./parse";
import { extractResources } from "./resources";
import { visibleNodes, walk } from "./tree";
import type {
  ImportedBook,
  ImportDiagnostic,
  ImportOptions,
  ImportStage,
  ReportDiagnostic,
} from "./types";

export type {
  ImportedBook,
  ImportedFragment,
  ImportedResource,
  ImportedSection,
  ImportDestination,
  ImportDiagnostic,
  ImportOptions,
  ImportStage,
} from "./types";

export async function importMarkdown(
  source: string,
  options: ImportOptions = {},
): Promise<ImportedBook> {
  announce(options, "parse");
  const normalized = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const editionId = await sha256(new TextEncoder().encode(normalized));
  options.signal?.throwIfAborted();
  return importArticle(normalized, editionId, options, parseMarkdown);
}

export function importConvertedPublication(
  publication: ConvertedPublication,
  editionId: string,
  options: ImportOptions = {},
): Promise<ImportedBook> {
  const title = publication.title?.trim();
  return importArticle(
    publication.html,
    editionId,
    title ? { ...options, title } : options,
    parsePublicationHtml,
    publication.warnings ?? [],
  );
}

async function importArticle(
  source: string,
  editionId: string,
  options: ImportOptions,
  parse: typeof parseMarkdown,
  conversionWarnings?: ConvertedPublication["warnings"],
): Promise<ImportedBook> {
  const diagnostics = new Map<string, ImportDiagnostic>();
  const report: ReportDiagnostic = (code, severity, line) => {
    const previous = diagnostics.get(code);
    if (previous) previous.count += 1;
    else diagnostics.set(code, { code, severity, count: 1 });
    if (line !== undefined) options.onDiagnosticLine?.(code, line);
  };
  for (const warning of conversionWarnings ?? []) report(warning, "warning");
  const compacted = compactImages(source);
  const tree = parse(
    compacted.source,
    report,
    compacted.restoreEditorialText,
    options.onReadingLoss,
  );
  const outline = outlineBlocks(visibleNodes(tree));
  const nodes = outline.map(({ node }) => node);
  if (conversionWarnings ? !hasReadableContent(tree) : nodes.length === 0)
    report("empty-document", "error");

  announce(options, "resources");
  const resources = await extractResources(
    nodes,
    report,
    options.signal,
    compacted.imageUrl,
  );

  announce(options, "assemble");
  const headings = outline.flatMap(({ heading }) => heading ?? []);
  const anchors = indexAnchors(nodes, headings, report);
  rewriteReferences(nodes, anchors, (code, severity, line) => {
    // A converted book may keep all of its prose when one link cannot survive sanitization.
    report(
      code,
      conversionWarnings && code === "unresolved-anchor" ? "warning" : severity,
      line,
    );
  });
  const article = assemble(outline, anchors);
  const firstHeading = article.sections.find(({ level }) => level > 0);
  return {
    schemaVersion: 1,
    workId: options.workId ?? `work-${editionId}`,
    editionId,
    title: options.title?.trim() || firstHeading?.title || "Ouvrage sans titre",
    ...article,
    resources,
    diagnostics: [...diagnostics.values()],
  };
}

function hasReadableContent(tree: Root) {
  for (const node of walk(tree.children)) {
    if (node.type === "text" && node.value.trim()) return true;
    if (node.type === "element" && node.tagName === "img") return true;
  }
  return false;
}

function announce(options: ImportOptions, stage: ImportStage) {
  options.signal?.throwIfAborted();
  options.onProgress?.(stage);
}
