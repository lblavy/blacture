import type { Element, Root, RootContent } from "hast";
import { toHtml } from "hast-util-to-html";
import rehypeRaw from "rehype-raw";
import { unified } from "unified";
import { validateRasterBytes } from "../import/raster";
import { elements, stringProperty, textContent } from "../import/tree";
import { FormatImportError, type ConvertedPublication } from "./publication";

type Bytes = Uint8Array<ArrayBuffer>;
type Warning = NonNullable<ConvertedPublication["warnings"]>[number];

const tableStart = 78;
const maxFileBytes = 96 * 1024 * 1024;
const maxTextBytes = 32 * 1024 * 1024;
const maxIllustrationBytes = 64 * 1024 * 1024;
const maxFilePositions = 16_384;
const ascii = new TextDecoder();
const htmlParser = unified().use(rehypeRaw).freeze();

function malformed(): never {
  throw new FormatImportError("Ce fichier MOBI est invalide ou endommagé.");
}

function readView(bytes: Bytes) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
}

function palmRecords(bytes: Bytes) {
  if (bytes.length > maxFileBytes)
    throw new FormatImportError("Ce fichier MOBI est trop volumineux.");
  if (
    bytes.length < tableStart ||
    ascii.decode(bytes.subarray(60, 68)) !== "BOOKMOBI"
  )
    malformed();
  const file = readView(bytes);
  const count = file.getUint16(76);
  const tableEnd = tableStart + count * 8;
  if (count < 2 || tableEnd >= bytes.length) malformed();
  const starts = Array.from({ length: count }, (_, index) =>
    file.getUint32(tableStart + index * 8),
  );
  let minimum = tableEnd;
  for (const start of starts) {
    if (start < minimum || start >= bytes.length) malformed();
    minimum = start + 1;
  }
  return starts.map((start, index) => bytes.subarray(start, starts[index + 1]));
}

function readMobiHeader(record: Bytes) {
  if (record.length < 112 || ascii.decode(record.subarray(16, 20)) !== "MOBI")
    malformed();
  const header = readView(record);
  const mainHeaderEnd = 16 + header.getUint32(20);
  if (mainHeaderEnd < 112 || mainHeaderEnd > record.length) malformed();
  const { version, compression, codec } = compatibleMobi(header);
  return {
    title: mobiTitle(record, header, codec),
    codec,
    compression,
    textLength: header.getUint32(4),
    textRecords: header.getUint16(8),
    recordLength: header.getUint16(10),
    firstImage: header.getUint32(108),
    trailerFlags:
      version >= 5 && mainHeaderEnd >= 244 ? header.getUint16(242) : 0,
  };
}

function compatibleMobi(header: DataView) {
  if (header.getUint16(12) !== 0)
    throw new FormatImportError(
      "Ce fichier MOBI est protégé. Choisis une édition sans DRM.",
    );
  const version = header.getUint32(36);
  if (version < 2 || version >= 8)
    throw new FormatImportError(
      "Cette version du MOBI n’est pas prise en charge. Essaie une édition EPUB ou MOBI classique.",
    );
  const compression = header.getUint16(0);
  if (compression !== 1 && compression !== 2)
    throw new FormatImportError(
      "Cette compression MOBI n’est pas prise en charge. Essaie une édition EPUB.",
    );
  return { version, compression, codec: mobiCodec(header.getUint32(28)) };
}

function mobiTitle(record: Bytes, header: DataView, codec: string) {
  const position = header.getUint32(84);
  const titleLength = header.getUint32(88);
  if (titleLength > 1024 || position + titleLength > record.length) return "";
  return new TextDecoder(codec)
    .decode(record.subarray(position, position + titleLength))
    .trim();
}

function mobiCodec(code: number) {
  if (code === 65001) return "utf-8";
  if (code === 1252) return "windows-1252";
  throw new FormatImportError(
    "Cet encodage MOBI n’est pas pris en charge. Essaie une édition EPUB.",
  );
}

function trailerLength(bytes: Bytes, end: number): number {
  let length = 0;
  for (let cursor = 0; cursor < Math.min(4, end); cursor += 1) {
    const byte = bytes[end - 1 - cursor]!;
    length += (byte & 127) * 128 ** cursor;
    if ((byte & 128) === 0) continue;
    if (length < cursor + 1 || length > end) malformed();
    return length;
  }
  return malformed();
}

function withoutTrailers(record: Bytes, flags: number) {
  let end = record.length;
  for (let trailing = flags >>> 1; trailing > 0; trailing >>>= 1) {
    if (trailing & 1) end -= trailerLength(record, end);
  }
  if (flags & 1) {
    if (end === 0) malformed();
    end -= (record[end - 1]! & 3) + 1;
  }
  if (end < 0) malformed();
  return record.subarray(0, end);
}

// Each PalmDOC text record is decoded independently.
function decompressPalmDoc(record: Bytes, maxBytes: number): Bytes {
  const output = new Uint8Array(maxBytes);
  let written = 0;
  for (let offset = 0; offset < record.length;) {
    const token = record[offset++]!;
    if (token > 0 && token <= 8) {
      if (offset + token > record.length || written + token > maxBytes)
        malformed();
      output.set(record.subarray(offset, offset + token), written);
      offset += token;
      written += token;
    } else if (token <= 0x7f) {
      output[written++] = token;
    } else if (token >= 0xc0) {
      output[written++] = 32;
      output[written++] = token ^ 0x80;
    } else {
      written += copyMatch(output, written, token, record[offset++]);
    }
    if (written > maxBytes) malformed();
  }
  return output.subarray(0, written);
}

function copyMatch(
  output: Bytes,
  start: number,
  first: number,
  second?: number,
) {
  if (second === undefined) malformed();
  const pair = ((first << 8) | second) & 0x3fff;
  const distance = pair >>> 3;
  const length = (pair & 7) + 3;
  if (!distance || distance > start || start + length > output.length)
    malformed();
  for (let index = start; index < start + length; index += 1)
    output[index] = output[index - distance]!;
  return length;
}

function readMarkup(
  records: Bytes[],
  header: ReturnType<typeof readMobiHeader>,
) {
  const { textLength, textRecords, compression, recordLength, trailerFlags } =
    header;
  if (textLength > maxTextBytes)
    throw new FormatImportError(
      "Le texte de cet ouvrage MOBI est trop volumineux.",
    );
  if (
    !textRecords ||
    textRecords >= records.length ||
    !recordLength ||
    !textLength
  )
    malformed();
  const text = new Uint8Array(textLength);
  let used = 0;
  for (const record of records.slice(1, textRecords + 1)) {
    const encoded = withoutTrailers(record, trailerFlags);
    const available = Math.min(recordLength, text.length - used);
    const part =
      compression === 2 ? decompressPalmDoc(encoded, available) : encoded;
    if (part.length > available) malformed();
    text.set(part, used);
    used += part.length;
  }
  if (used !== text.length) malformed();
  return text;
}

function decodeMarkup(bytes: Bytes, codec: string) {
  try {
    return new TextDecoder(codec, { fatal: true, ignoreBOM: true }).decode(
      bytes,
    );
  } catch {
    return malformed();
  }
}

function numericProperty(node: Element, key: string): number | undefined {
  const value = node.properties[key];
  if (typeof value !== "string" && typeof value !== "number") return;
  if (/^\d{1,10}$/u.test(String(value))) return Number(value);
  return undefined;
}

function characterOffsets(bytes: Bytes, codec: string, positions: Set<number>) {
  if (positions.size > maxFilePositions) malformed();
  const decoder = new TextDecoder(codec, { ignoreBOM: true });
  const offsets = new Map<number, number>();
  let previous = 0,
    characters = 0;
  for (const position of [...positions].sort((a, b) => a - b)) {
    if (position >= bytes.length || bytes[position] !== 60) continue;
    characters += decoder.decode(bytes.subarray(previous, position), {
      stream: true,
    }).length;
    offsets.set(position, characters);
    previous = position;
  }
  return offsets;
}

function sourceOffset(node: Element) {
  return node.position?.start.offset ?? -1;
}

function parseMobiHtml(source: string) {
  const pageBreaks: number[] = [];
  // Keep the original offsets for links, but let following content remain siblings.
  const markup = source.replace(
    /<\/?mbp:pagebreak\b[^>]*>/giu,
    (tag, offset: number) => {
      pageBreaks.push(offset);
      return " ".repeat(tag.length);
    },
  );
  const tree = htmlParser.runSync({
    type: "root",
    children: [
      {
        type: "raw",
        value: markup,
        position: {
          start: { line: 1, column: 1, offset: 0 },
          end: { line: 1, column: markup.length + 1, offset: markup.length },
        },
      },
    ],
  }) as Root;
  return { tree, pageBreaks };
}

interface MarkupIndex {
  links: { node: Element; depth: number }[];
  byOffset: Map<number, Element>;
  positions: Set<number>;
  idOwners: Map<string, Element>;
  toc: number | undefined;
}

function indexMobiMarkup(nodes: RootContent[]): MarkupIndex {
  const index: MarkupIndex = {
    links: [],
    byOffset: new Map(),
    positions: new Set(),
    idOwners: new Map(),
    toc: undefined,
  };
  const stack = [{ iterator: nodes[Symbol.iterator](), depth: 0 }];
  for (let parent = stack.at(-1); parent; parent = stack.at(-1)) {
    const current = parent.iterator.next();
    if (current.done) {
      stack.pop();
      continue;
    }
    const node = current.value;
    if (node.type !== "element") continue;
    addMobiMarkupNode(index, node, parent.depth);
    const level = Number(node.tagName === "ol" || node.tagName === "ul");
    stack.push({
      iterator: node.children[Symbol.iterator](),
      depth: parent.depth + level,
    });
  }
  return index;
}

function addMobiMarkupNode(index: MarkupIndex, node: Element, depth: number) {
  index.byOffset.set(sourceOffset(node), node);
  const id = stringProperty(node, "id");
  if (id) index.idOwners.set(id, node);
  const position = numericProperty(node, "filepos");
  if (position !== undefined) index.positions.add(position);
  if (node.tagName === "reference" && stringProperty(node, "type") === "toc")
    index.toc = position;
  if (node.tagName === "a" && Object.hasOwn(node.properties, "filepos"))
    index.links.push({ node, depth });
}

function positionId(
  target: Element,
  offset: number,
  ids: Map<string, Element>,
) {
  const previous = stringProperty(target, "id");
  if (previous && ids.get(previous) === target) return previous;
  let suffix = 0;
  let id = `mobi-${offset}`;
  while (ids.has(id)) id = `mobi-${offset}-${++suffix}`;
  ids.set(id, target);
  target.properties.id = id;
  return id;
}

function promoteHeading(node: Element, depth: number, warnings: Set<Warning>) {
  if (/^h[1-6]$/u.test(node.tagName)) return;
  const title = textContent(node).trim();
  if (node.tagName !== "p" || !title || title.length > 200) {
    warnings.add("simplified-structure");
    return;
  }
  node.tagName = `h${Math.min(6, Math.max(1, depth))}`;
}

function restoreLinks(
  index: MarkupIndex,
  offsets: Map<number, number>,
  pageBreaks: number[],
  warnings: Set<Warning>,
) {
  const toc = offsets.get(index.toc ?? -1) ?? Infinity;
  const tocEnd = pageBreaks.find((offset) => offset > toc) ?? -Infinity;
  for (const { node, depth } of index.links) {
    const target = restoreLink(node, index, offsets);
    if (!target) {
      warnings.add("incomplete-content");
      continue;
    }
    const from = sourceOffset(node);
    if (from >= toc && from < tocEnd && sourceOffset(target) > tocEnd)
      promoteHeading(target, depth, warnings);
  }
}

function restoreLink(
  node: Element,
  index: MarkupIndex,
  offsets: Map<number, number>,
) {
  const position = numericProperty(node, "filepos") ?? -1;
  delete node.properties.filepos;
  const offset = offsets.get(position);
  const target = offset === undefined ? undefined : index.byOffset.get(offset);
  if (!target) {
    delete node.properties.href;
    return;
  }
  node.properties.href =
    "#" + encodeURIComponent(positionId(target, position, index.idOwners));
  return target;
}

function rasterType(bytes: Bytes) {
  if (bytes.length < 12) return;
  const view = readView(bytes);
  if (view.getUint32(0) === 0x89504e47) return "image/png";
  if (view.getUint16(0) === 0xffd8) return "image/jpeg";
  if (view.getUint32(0) === 0x52494646 && view.getUint32(8) === 0x57454250)
    return "image/webp";
  return undefined;
}

function base64(bytes: Bytes) {
  const chunks: string[] = [];
  const length = 3 * 8192;
  for (let offset = 0; offset < bytes.length; offset += length) {
    chunks.push(
      btoa(String.fromCharCode(...bytes.subarray(offset, offset + length))),
    );
  }
  return chunks.join("");
}

interface EmbeddedImage {
  length: number;
  url: string;
}

function readImage(
  node: Element,
  images: Bytes[],
  firstImage: number,
  cached: Map<number, EmbeddedImage>,
) {
  const number = numericProperty(node, "recindex") ?? 0;
  if (number === 0) return;
  const index = firstImage + number - 1;
  const earlier = cached.get(index);
  if (earlier) return earlier;
  const bytes = images[index];
  if (!bytes) return;
  const mime = rasterType(bytes);
  if (!mime || !validateRasterBytes(mime, bytes)) return;
  const image = {
    length: bytes.length,
    url: `data:${mime};base64,${base64(bytes)}`,
  };
  cached.set(index, image);
  return image;
}

function useImageDescription(node: Element) {
  const { id, alt } = node.properties;
  node.tagName = "span";
  node.properties = id ? { id } : {};
  node.children = [{ type: "text", value: typeof alt === "string" ? alt : "" }];
}

function restoreImages(
  nodes: RootContent[],
  images: Bytes[],
  firstImage: number,
  warnings: Set<Warning>,
) {
  const cached = new Map<number, EmbeddedImage>();
  let used = 0;
  for (const node of elements(nodes)) {
    if (node.tagName !== "img") continue;
    const image = readImage(node, images, firstImage, cached);
    if (!image) {
      warnings.add("incomplete-content");
      useImageDescription(node);
      continue;
    }
    used += image.length;
    if (used > maxIllustrationBytes)
      throw new FormatImportError(
        "Les illustrations de ce MOBI sont trop volumineuses.",
      );
    delete node.properties.recindex;
    node.properties.src = image.url;
  }
}

export async function convertMobi(bytes: Bytes): Promise<ConvertedPublication> {
  const records = palmRecords(bytes);
  const header = readMobiHeader(records[0]!);
  const text = readMarkup(records, header);
  const { tree, pageBreaks } = parseMobiHtml(decodeMarkup(text, header.codec));
  const index = indexMobiMarkup(tree.children);
  const warnings = new Set<Warning>();
  restoreLinks(
    index,
    characterOffsets(text, header.codec, index.positions),
    pageBreaks,
    warnings,
  );
  tree.children = tree.children.filter(
    (node) =>
      node.type !== "element" ||
      (node.tagName !== "guide" && node.tagName !== "reference"),
  );
  restoreImages(tree.children, records, header.firstImage, warnings);
  return {
    ...(header.title ? { title: header.title } : {}),
    html: toHtml(tree),
    ...(warnings.size ? { warnings: [...warnings] } : {}),
  };
}
