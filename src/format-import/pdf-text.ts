import type { PDFPageProxy } from "pdfjs-dist";
import type {
  StructTreeNode,
  TextItem,
  TextMarkedContent,
} from "pdfjs-dist/types/src/display/api";

type Role = "paragraph" | "caption" | "quote" | "heading";
export interface TextBlock {
  text: string;
  html: string;
  x: number;
  y: number;
  size: number;
  endX: number;
  lastY: number;
  endLine: boolean;
  role?: Role;
  level?: number;
  group?: number;
}

interface StructureItem {
  role: Role;
  level?: number;
  group: number;
}

interface FontStyle {
  bold: boolean;
  italic: boolean;
}

interface PdfFont {
  name?: string;
  cssFontInfo?: { fontWeight?: string | number; italicAngle?: string | number };
}

export interface PdfTextLink {
  rectangle: [number, number, number, number];
  href: string;
}

const roles = new Map<string, Role>([
  ["P", "paragraph"],
  ["Caption", "caption"],
  ["BlockQuote", "quote"],
  ["H", "heading"],
]);

export function escapePdfText(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function mapStructure(root: StructTreeNode | null) {
  const content = new Map<string, StructureItem>();
  const queue = root
    ? [{ node: root, structure: undefined as StructureItem | undefined }]
    : [];
  let hasTable = false;
  let group = 0;
  while (queue.length) {
    const { node, structure } = queue.pop()!;
    if (node.role === "Table") hasTable = true;
    const next = structureItem(node.role, group++) ?? structure;
    for (const child of node.children) {
      if ("role" in child) queue.push({ node: child, structure: next });
      else if (next && child.type === "content") content.set(child.id, next);
    }
  }
  return { content, hasTable };
}

function structureItem(tag: string, group: number): StructureItem | undefined {
  const heading = /^H([1-6])$/u.exec(tag);
  if (heading) return { role: "heading", level: Number(heading[1]), group };
  const role = roles.get(tag);
  return role && { role, group };
}

function fontStyler(page: PDFPageProxy) {
  const fonts = new Map<string, FontStyle>();
  return (item: TextItem) => {
    const name = item.fontName;
    const cached = fonts.get(name);
    if (cached) return cached;
    const font = page.commonObjs.has(name)
      ? (page.commonObjs.get(name) as PdfFont | undefined)
      : undefined;
    const style = fontStyle(font);
    fonts.set(name, style);
    return style;
  };
}

function fontStyle({ name = "", cssFontInfo }: PdfFont = {}): FontStyle {
  return {
    bold:
      /bold|black|demi|heavy/iu.test(name) ||
      Number(cssFontInfo?.fontWeight) >= 600,
    italic:
      /italic|oblique/iu.test(name) ||
      Boolean(Number(cssFontInfo?.italicAngle)),
  };
}

function applicableLink(item: TextItem, links: PdfTextLink[]) {
  // The text transform anchors a spanning item on the baseline. Its midpoint
  // avoids capturing a whole line immediately beside a short hyperlinked run.
  const x = item.transform[4]! + item.width / 2;
  const y = item.transform[5]! + item.height / 3;
  return links.find(
    ({ rectangle: [x0, y0, x1, y1] }) =>
      x >= x0 && x <= x1 && y >= y0 && y <= y1,
  )?.href;
}

function formatRun(item: TextItem, style: FontStyle, links: PdfTextLink[]) {
  let value = escapePdfText(item.str);
  if (style.bold) value = `<strong>${value}</strong>`;
  if (style.italic) value = `<em>${value}</em>`;
  const href = applicableLink(item, links);
  if (href) value = `<a href="${escapePdfText(href)}">${value}</a>`;
  return value;
}

function canAppend(block: TextBlock, run: TextBlock) {
  if (block.group !== run.group) return false;
  if (run.group !== undefined) return true;
  if (Math.abs(run.size - block.size) > block.size * 0.18) return false;
  const height = block.lastY - run.y;
  if (Math.abs(height) < block.size * 0.3)
    return (
      run.x >= block.x - block.size * 0.3 &&
      run.x <= block.endX + block.size * 1.8
    );
  return (
    height > 0 &&
    height <= block.size * 1.45 &&
    Math.abs(block.x - run.x) < block.size
  );
}

function appendRun(block: TextBlock, run: TextBlock) {
  const boundary =
    block.endLine ||
    Math.abs(block.lastY - run.y) > run.size * 0.4 ||
    run.x - block.endX > run.size * 0.25;
  const separator =
    boundary && !/[\s-]$/u.test(block.text) && !/^\s/u.test(run.text)
      ? " "
      : "";
  block.html += separator + run.html;
  block.text += separator + run.text;
  block.lastY = run.y;
  block.endLine = run.endLine;
  block.endX = run.endX;
}

function createRun(
  item: TextItem,
  structure: StructureItem | undefined,
  style: FontStyle,
  links: PdfTextLink[],
) {
  const x = item.transform[4]!;
  const y = item.transform[5]!;
  return {
    text: item.str,
    html: formatRun(item, style, links),
    x,
    y,
    size: Math.max(Math.hypot(item.transform[2]!, item.transform[3]!), 1),
    endX: x + item.width,
    lastY: y,
    endLine: item.hasEOL,
    ...structure,
  };
}

export async function collectPdfText(page: PDFPageProxy, links: PdfTextLink[]) {
  const [text, structure] = await Promise.all([
    page.getTextContent({ includeMarkedContent: true }),
    page.getStructTree(),
  ]);
  const { content, hasTable } = mapStructure(structure);
  const styleOf = fontStyler(page);
  const blocks: TextBlock[] = [];
  let previous: TextBlock | undefined;
  for (const [item, marked] of markedText(text.items, content)) {
    if (!item.str.trim()) {
      if (previous) appendSpace(previous, item);
      continue;
    }
    const run = createRun(item, marked, styleOf(item), links);
    if (previous && canAppend(previous, run)) appendRun(previous, run);
    else {
      blocks.push(run);
      previous = run;
    }
  }
  return { blocks, hasTable };
}

function* markedText(
  items: (TextItem | TextMarkedContent)[],
  structures: Map<string, StructureItem>,
): Generator<[TextItem, StructureItem | undefined]> {
  const active: (StructureItem | undefined)[] = [];
  for (const item of items) {
    if ("str" in item) yield [item, active.at(-1)];
    else if (item.type === "endMarkedContent") active.pop();
    else active.push(structures.get(item.id!) ?? active.at(-1));
  }
}

function appendSpace(block: TextBlock, { str, hasEOL }: TextItem) {
  if (str) {
    block.text += " ";
    block.html += " ";
  }
  block.endLine ||= hasEOL;
}

export function representPdfText(block: TextBlock) {
  if (block.role === "quote")
    return `<blockquote><p>${block.html}</p></blockquote>`;
  if (block.role === "caption") return `<p class="caption">${block.html}</p>`;
  return `<p>${block.html}</p>`;
}

export function impliedPdfHeading(block: TextBlock, normalSize: number) {
  if (block.role !== undefined || block.text.length > 110) return undefined;
  if (block.size >= normalSize * 1.5) return 1;
  if (block.size >= normalSize * 1.25) return 2;
  return undefined;
}
