import {
  AnnotationType,
  getDocument,
  GlobalWorkerOptions,
  PasswordException,
  PermissionFlag,
  VerbosityLevel,
  type PDFDocumentProxy,
  type PDFPageProxy,
} from "pdfjs-dist/legacy/build/pdf.mjs";
import pdfWorkerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import type { RefProxy } from "pdfjs-dist/types/src/display/api";
import { collectPdfIllustrations, maxPdfImagePixels } from "./pdf-images";
import {
  collectPdfText,
  escapePdfText,
  impliedPdfHeading,
  representPdfText,
  type PdfTextLink,
  type TextBlock,
} from "./pdf-text";
import { FormatImportError, type ConvertedPublication } from "./publication";

type PdfWarnings = NonNullable<ConvertedPublication["warnings"]>;
type Warning = PdfWarnings[number];
type Destination = string | unknown[] | null;
const maxConvertedHtml = 120 * 1024 * 1024;
const maxPageIllustrationHtml = 24 * 1024 * 1024;
interface Bookmark {
  title: string;
  dest: Destination;
  items: Bookmark[];
}
interface LinkAnnotation {
  annotationType: number;
  rect: PdfTextLink["rectangle"];
  url?: string;
  dest?: Destination;
}
interface Heading {
  label: string;
  y: number;
  level: number;
}

interface PositionedHtml {
  y: number;
  html: string;
}

export async function convertPdf(
  bytes: Uint8Array<ArrayBuffer>,
): Promise<ConvertedPublication> {
  if (typeof process === "undefined")
    GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  const task = getDocument({
    data: bytes,
    verbosity: VerbosityLevel.ERRORS,
    disableFontFace: true,
    enableXfa: false,
    fontExtraProperties: true,
    isImageDecoderSupported: false,
    isOffscreenCanvasSupported: false,
    maxImageSize: maxPdfImagePixels,
    stopAtErrors: true,
    useWasm: false,
    useWorkerFetch: false,
  });
  try {
    return await convertDocument(await task.promise);
  } catch (error) {
    if (error instanceof FormatImportError) throw error;
    if (error instanceof PasswordException)
      throw new FormatImportError(
        "Ce PDF est protégé par un mot de passe. Sélectionne une version non protégée.",
        { cause: error },
      );
    throw new FormatImportError(
      "Ce PDF est illisible. Vérifie que le fichier s’ouvre dans un lecteur PDF.",
      { cause: error },
    );
  } finally {
    await task.destroy();
  }
}

async function convertDocument(
  document: PDFDocumentProxy,
): Promise<ConvertedPublication> {
  const [bookmarks, metadata, permissions] = await Promise.all([
    document.getOutline(),
    document.getMetadata(),
    document.getPermissions(),
  ]);
  if (permissions && !permissions.has(PermissionFlag.COPY))
    throw new FormatImportError(
      "Ce PDF ne permet pas de copier son contenu. Sélectionne une version non protégée.",
    );
  const headings = await collectHeadings(document, bookmarks ?? []);
  const warnings = new Set<Warning>();
  const html = await convertPages(document, headings, warnings);
  const rawTitle = (metadata.info as { Title?: unknown }).Title;
  const title = typeof rawTitle === "string" ? rawTitle.trim() : "";
  return {
    html,
    ...(title ? { title } : {}),
    ...(warnings.size ? { warnings: [...warnings] } : {}),
  };
}

async function convertPages(
  document: PDFDocumentProxy,
  headings: Map<number, Heading[]>,
  warnings: Set<Warning>,
) {
  const sections: string[] = [];
  let hasText = false;
  let htmlLength = 0;
  for (let number = 1; number <= document.numPages; number += 1) {
    const page = await document.getPage(number);
    try {
      const section = await convertPage(
        document,
        page,
        headings.get(number) ?? [],
        Math.min(maxPageIllustrationHtml, maxConvertedHtml - htmlLength),
        warnings,
      );
      hasText ||= section.hasText;
      htmlLength += section.html.length;
      if (htmlLength > maxConvertedHtml)
        throw new FormatImportError(
          "Le contenu de ce PDF est trop volumineux. Essaie de diviser le document avant de l’importer.",
        );
      sections.push(section.html);
    } finally {
      page.cleanup();
    }
  }
  if (!hasText)
    throw new FormatImportError(
      "Ce PDF ne contient pas de texte exploitable. Essaie une version avec du texte sélectionnable.",
    );
  return sections.join("\n");
}

async function destinationPage(
  document: PDFDocumentProxy,
  destination: Destination,
) {
  const resolved =
    typeof destination === "string"
      ? await document.getDestination(destination)
      : destination;
  if (!resolved?.length) return;
  const [reference, mode, , top] = resolved as [
    number | RefProxy,
    { name?: string },
    unknown,
    unknown,
  ];
  try {
    const page =
      typeof reference === "number"
        ? reference + 1
        : (await document.getPageIndex(reference)) + 1;
    if (page > 0 && page <= document.numPages)
      return { page, y: destinationY(mode?.name, top) };
  } catch {
    // An invalid destination is unrelated to the recoverable page contents.
  }
  return undefined;
}

function destinationY(mode: string | undefined, top: unknown) {
  return mode === "XYZ" && typeof top === "number" ? top : Infinity;
}

async function collectHeadings(
  document: PDFDocumentProxy,
  bookmarks: Bookmark[],
) {
  const result = new Map<number, Heading[]>();
  const stack = bookmarks.map((bookmark) => ({ bookmark, level: 1 })).reverse();
  while (stack.length) {
    const { bookmark, level } = stack.pop()!;
    const destination = await destinationPage(document, bookmark.dest);
    const label = bookmark.title.trim();
    if (destination && label) {
      const { page, y } = destination;
      const list = result.get(page) ?? [];
      list.push({ label, y, level });
      result.set(page, list);
    }
    for (let i = bookmark.items.length - 1; i >= 0; i -= 1)
      stack.push({
        bookmark: bookmark.items[i]!,
        level: Math.min(level + 1, 6),
      });
  }
  return result;
}

async function collectLinks(document: PDFDocumentProxy, page: PDFPageProxy) {
  const links: PdfTextLink[] = [];
  const annotations = (await page.getAnnotations()) as LinkAnnotation[];
  for (const { annotationType, rect, url, dest } of annotations) {
    if (annotationType !== AnnotationType.LINK || !validRectangle(rect))
      continue;
    const location = dest && (await destinationPage(document, dest));
    const href = location ? `#pdf-page-${location.page}` : url;
    if (href && /^(?:#pdf-page-|https?:|mailto:)/iu.test(href))
      links.push({ rectangle: rect, href });
  }
  return links;
}

function validRectangle(rectangle: PdfTextLink["rectangle"]) {
  return (
    Array.isArray(rectangle) &&
    rectangle.length === 4 &&
    rectangle.every(Number.isFinite)
  );
}

async function convertPage(
  document: PDFDocumentProxy,
  page: PDFPageProxy,
  headings: Heading[],
  illustrationBudget: number,
  warnings: Set<Warning>,
) {
  const [{ illustrations, hasOperators }, links] = await Promise.all([
    collectPdfIllustrations(page, illustrationBudget, () =>
      warnings.add("incomplete-content"),
    ),
    collectLinks(document, page),
  ]);
  const { blocks, hasTable } = await collectPdfText(page, links);
  if (blocks.length && !hasOperators)
    throw new FormatImportError(
      `Impossible d’analyser tous les éléments de la page ${page.pageNumber} du PDF. Essaie une version dont les illustrations sont allégées.`,
    );
  if (hasTable || page.rotate !== 0) warnings.add("simplified-structure");
  const { entries, additionalHeadings } = renderTextBlocks(blocks, headings);
  return {
    hasText: blocks.length > 0,
    html: renderPageContent(page.pageNumber, entries, [
      ...additionalHeadings,
      ...illustrations,
    ]),
  };
}

function renderPageContent(
  page: number,
  text: PositionedHtml[],
  additions: PositionedHtml[],
) {
  const output: string[] = [];
  additions.sort((a, b) => b.y - a.y);
  let next = 0;
  for (const { y, html } of text) {
    // Keep the PDF text stream order, including multi-column layouts whose
    // lines are visually at the same height.
    while (additions[next] && additions[next]!.y > y)
      output.push(additions[next++]!.html);
    output.push(html);
  }
  for (; next < additions.length; next += 1) output.push(additions[next]!.html);
  const anchor = `id="pdf-page-${page}"`;
  if (!output.length) return `<span ${anchor}></span>`;
  output[0] = output[0]!.replace(/^<[a-z][a-z0-9]*/u, `$& ${anchor}`);
  return output.join("\n");
}

function normalizedTitle(title: string) {
  return title
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

function pageBodyFontSize(blocks: TextBlock[]) {
  const lengths = new Map<number, number>();
  for (const block of blocks) {
    const size = Math.round(block.size * 2) / 2;
    lengths.set(size, (lengths.get(size) ?? 0) + block.text.length);
  }
  return [...lengths].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 12;
}

function headingMarkup(label: string, level: number) {
  return `<h${level}>${escapePdfText(label)}</h${level}>`;
}

function renderTextBlocks(blocks: TextBlock[], headings: Heading[]) {
  const remaining = new Map(
    headings.map((heading) => [normalizedTitle(heading.label), heading]),
  );
  const normalSize = pageBodyFontSize(blocks);
  const entries = blocks.map((block) => {
    const key = normalizedTitle(block.text);
    const heading = remaining.get(key);
    if (heading) remaining.delete(key);
    const level =
      heading?.level ??
      block.level ??
      (block.role === "heading" ? 1 : impliedPdfHeading(block, normalSize));
    return {
      y: block.y,
      html: level
        ? headingMarkup(block.text.trim(), level)
        : representPdfText(block),
    };
  });
  const additionalHeadings = [...remaining.values()].map(
    ({ label, y, level }) => ({
      y,
      html: headingMarkup(label, level),
    }),
  );
  return { entries, additionalHeadings };
}
