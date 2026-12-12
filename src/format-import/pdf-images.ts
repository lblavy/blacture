import { zlibSync } from "fflate";
import {
  AnnotationMode,
  ImageKind,
  OPS,
  Util,
  type PDFPageProxy,
} from "pdfjs-dist/legacy/build/pdf.mjs";
import { maxImageBytes } from "../import/raster";
import { FormatImportError } from "./publication";

type Matrix = [number, number, number, number, number, number];

export interface PdfIllustration {
  y: number;
  html: string;
}

interface PdfImage {
  width: number;
  height: number;
  kind: number;
  data: Uint8Array | Uint8ClampedArray;
}

export const maxPdfImagePixels = 8_000_000;

const pngSignature = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);
const illustrationPrefix = '<figure><img src="data:image/png;base64,';
const illustrationSuffix = '" alt=""></figure>';
const textEncoder = new TextEncoder();
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  let crc = value;
  for (let bit = 0; bit < 8; bit += 1)
    crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  return crc;
});

function pngChunk(name: string, data: Uint8Array): Uint8Array<ArrayBuffer> {
  const chunk = new Uint8Array(data.length + 12);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length);
  chunk.set(textEncoder.encode(name), 4);
  chunk.set(data, 8);
  let crc = 0xffffffff;
  for (const byte of chunk.subarray(4, -4))
    crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255]!;
  view.setUint32(chunk.length - 4, crc ^ 0xffffffff);
  return chunk;
}

function pngParameters(kind: number, width: number) {
  switch (kind) {
    case ImageKind.GRAYSCALE_1BPP:
      return { bitDepth: 1, colorType: 0, stride: Math.ceil(width / 8) };
    case ImageKind.RGB_24BPP:
      return { bitDepth: 8, colorType: 2, stride: width * 3 };
    case ImageKind.RGBA_32BPP:
      return { bitDepth: 8, colorType: 6, stride: width * 4 };
  }
  return undefined;
}

function base64(bytes: Uint8Array) {
  const chunks: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 16384)
    chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 16384)));
  return btoa(chunks.join(""));
}

function encodeIllustration(
  image: PdfImage,
  remaining: number,
): string | undefined {
  const { width, height, data, kind } = image;
  const parameters = pngParameters(kind, width);
  if (!parameters) return;
  const { bitDepth, colorType, stride } = parameters;
  if (data.length !== stride * height) return;
  const rows = new Uint8Array((stride + 1) * height);
  for (let row = 0; row < height; row += 1)
    rows.set(
      data.subarray(row * stride, (row + 1) * stride),
      row * (stride + 1) + 1,
    );
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([bitDepth, colorType], 8);
  const compressed = pngChunk("IDAT", zlibSync(rows, { level: 3 }));
  const parts = [
    pngSignature,
    pngChunk("IHDR", header),
    compressed,
    pngChunk("IEND", new Uint8Array()),
  ];
  const length = parts.reduce((total, part) => total + part.length, 0);
  if (length > maxImageBytes) return;
  const htmlLength =
    illustrationPrefix.length +
    Math.ceil(length / 3) * 4 +
    illustrationSuffix.length;
  if (htmlLength > remaining)
    throw new FormatImportError(
      "Les illustrations de ce PDF sont trop volumineuses. Essaie une version allégée ou divisée en plusieurs parties.",
    );
  const png = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    png.set(part, offset);
    offset += part.length;
  }
  return illustrationPrefix + base64(png) + illustrationSuffix;
}

function imageData(value: unknown): PdfImage | undefined {
  if (!value || typeof value !== "object") return;
  const image = value as PdfImage;
  if (
    Number.isInteger(image.width) &&
    Number.isInteger(image.height) &&
    image.width > 0 &&
    image.height > 0 &&
    image.width * image.height <= maxPdfImagePixels &&
    ArrayBuffer.isView(image.data)
  )
    return image;
  return undefined;
}

function lookupImage(page: PDFPageProxy, reference: unknown) {
  if (typeof reference !== "string") return imageData(reference);
  for (const pool of [page.objs, page.commonObjs])
    if (pool.has(reference)) return imageData(pool.get(reference));
  return undefined;
}

function placedTop(matrix: Matrix) {
  const [, b, , d, , f] = matrix;
  return Math.max(f, f + b, f + d, f + b + d);
}

function imageOperations() {
  return new Set<number>([
    OPS.paintImageXObject,
    OPS.paintInlineImageXObject,
    OPS.paintInlineImageXObjectGroup,
    OPS.paintImageXObjectRepeat,
  ]);
}

export async function collectPdfIllustrations(
  page: PDFPageProxy,
  budget: number,
  reportUnsupported: () => void,
): Promise<{ illustrations: PdfIllustration[]; hasOperators: boolean }> {
  const { fnArray, argsArray } = await page.getOperatorList({
    annotationMode: AnnotationMode.DISABLE,
  });
  const imageOperators = imageOperations();
  const stack: Matrix[] = [];
  const illustrations: PdfIllustration[] = [];
  let remaining = budget;
  let matrix: Matrix = [1, 0, 0, 1, 0, 0];
  for (const [index, operator] of fnArray.entries()) {
    const args = argsArray[index] as unknown[];
    switch (operator) {
      case OPS.save:
        stack.push(matrix);
        break;
      case OPS.restore:
      case OPS.paintFormXObjectEnd:
        matrix = stack.pop() ?? matrix;
        break;
      case OPS.paintFormXObjectBegin:
        stack.push(matrix);
        if (args[0])
          matrix = Util.transform(matrix, args[0] as Matrix) as Matrix;
        break;
      case OPS.transform:
        matrix = Util.transform(matrix, args as Matrix) as Matrix;
        break;
      default:
        if (imageOperators.has(operator)) addImage(operator, args[0], matrix);
    }
  }
  return { illustrations, hasOperators: fnArray.length > 0 };

  function addImage(operator: number, reference: unknown, placement: Matrix) {
    if (
      operator !== OPS.paintImageXObject &&
      operator !== OPS.paintInlineImageXObject
    ) {
      reportUnsupported();
      return;
    }
    const image = lookupImage(page, reference);
    const html = image && encodeIllustration(image, remaining);
    if (!html) {
      reportUnsupported();
      return;
    }
    remaining -= html.length;
    illustrations.push({ y: placedTop(placement), html });
  }
}
