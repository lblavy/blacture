import {
  maxFolderDepth,
  maxFolderName,
  type LibraryFolder,
} from "../domain/library-folders";
import { sha256 } from "../import/identity";

export interface LibraryBackupMetadata {
  capturedAt: number;
  folders: LibraryFolder[];
  placements: { workId: string; folderId: string | null }[];
  visits: { workId: string; at: number }[];
}

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });
const signature = encoder.encode("BLACLB01");
const digestOffset = signature.length + 4;
const headerSize = digestOffset + 64;
const maxManifestSize = 16 * 1024 * 1024;
const maxBookSize = 80 + 3 * 128 * 1024 * 1024;
const maxBooks = 4096;
const maxFolders = 16384;
const maxIdentifierLength = 2048;
const maxVisitAt = Date.UTC(2100, 0, 1) - 1;
const maxVisitClockSkew = 24 * 60 * 60 * 1000;

function invalidLibraryArchive(): never {
  throw new Error(
    "Sauvegarde de bibliothèque Blacture invalide ou incomplète.",
  );
}

function fields(value: unknown, count: number) {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).length !== count
  )
    invalidLibraryArchive();
  return value as Record<string, unknown>;
}

function collection<T>(
  value: unknown,
  limit: number,
  parse: (entry: unknown) => T,
) {
  if (!Array.isArray(value) || value.length > limit) invalidLibraryArchive();
  return value.map(parse);
}

function checkDistinct<T>(entries: T[], key: (entry: T) => string) {
  if (new Set(entries.map(key)).size !== entries.length)
    invalidLibraryArchive();
}

function identifier(value: unknown) {
  if (typeof value !== "string" || !value || value.length > maxIdentifierLength)
    invalidLibraryArchive();
  return value;
}

function positiveInteger(value: unknown, max: number) {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > max
  )
    invalidLibraryArchive();
  return value;
}

function readFolder(value: unknown): LibraryFolder {
  const { id, name, parent } = fields(value, 3);
  if (typeof name !== "string" || !name.trim() || name.length > maxFolderName)
    invalidLibraryArchive();
  return {
    id: identifier(id),
    name,
    parent: parent === null ? null : identifier(parent),
  };
}

function checkFolderPath(
  start: LibraryFolder,
  byId: ReadonlyMap<string, LibraryFolder>,
) {
  let current = start;
  for (let depth = 1; current.parent !== null; depth++) {
    const parent = byId.get(current.parent);
    // Both cycles and overlong paths exceed the folder depth limit.
    if (!parent || depth >= maxFolderDepth) invalidLibraryArchive();
    current = parent;
  }
}

function readPlacement(
  value: unknown,
  folderIds: ReadonlyMap<string, LibraryFolder>,
) {
  const { workId, folderId } = fields(value, 2);
  const folder = folderId === null ? null : identifier(folderId);
  if (folder !== null && !folderIds.has(folder)) invalidLibraryArchive();
  return { workId: identifier(workId), folderId: folder };
}

function readVisit(value: unknown) {
  const { workId, at } = fields(value, 2);
  return { workId: identifier(workId), at: positiveInteger(at, maxVisitAt) };
}

function readManifest(value: unknown) {
  const payload = fields(value, 5);
  const capturedAt = positiveInteger(payload.capturedAt, maxVisitAt);
  const bookSizes = collection(payload.bookSizes, maxBooks, (size) =>
    positiveInteger(size, maxBookSize),
  );
  const folders = collection(payload.folders, maxFolders, readFolder);
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  if (byId.size !== folders.length) invalidLibraryArchive();
  for (const folder of folders) checkFolderPath(folder, byId);
  const placements = collection(payload.placements, bookSizes.length, (entry) =>
    readPlacement(entry, byId),
  );
  checkDistinct(placements, ({ workId }) => workId);
  const visits = collection(payload.visits, bookSizes.length, readVisit);
  checkDistinct(visits, ({ workId }) => workId);
  return { metadata: { capturedAt, folders, placements, visits }, bookSizes };
}

export async function encodeLibraryArchive(
  metadata: LibraryBackupMetadata,
  books: readonly Blob[],
  signal?: AbortSignal,
): Promise<Blob> {
  signal?.throwIfAborted();
  const payload = { ...metadata, bookSizes: books.map(({ size }) => size) };
  readManifest(payload);
  const bytes = encoder.encode(JSON.stringify(payload));
  if (bytes.length > maxManifestSize)
    throw new Error("Le catalogue de la sauvegarde est trop volumineux.");
  const header = new Uint8Array(headerSize);
  header.set(signature);
  new DataView(header.buffer).setUint32(signature.length, bytes.length);
  header.set(encoder.encode(await sha256(bytes)), digestOffset);
  signal?.throwIfAborted();
  return new Blob([header, bytes, ...books], {
    type: "application/octet-stream",
  });
}

async function readBytes(
  file: Blob,
  start: number,
  end: number,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  const bytes = new Uint8Array(await file.slice(start, end).arrayBuffer());
  signal?.throwIfAborted();
  return bytes;
}

function matchesSignature(bytes: Uint8Array) {
  return signature.every((byte, index) => byte === bytes[index]);
}

export async function isLibraryArchive(
  file: Blob,
  signal?: AbortSignal,
): Promise<boolean> {
  return matchesSignature(await readBytes(file, 0, signature.length, signal));
}

function parseManifest(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(decoder.decode(bytes)) as unknown;
  } catch {
    return invalidLibraryArchive();
  }
}

async function readCheckedManifest(file: Blob, signal?: AbortSignal) {
  const header = await readBytes(file, 0, headerSize, signal);
  if (header.length !== headerSize || !matchesSignature(header))
    invalidLibraryArchive();
  const size = new DataView(header.buffer).getUint32(signature.length);
  const next = headerSize + size;
  if (size === 0 || size > maxManifestSize || next > file.size)
    invalidLibraryArchive();
  const bytes = await readBytes(file, headerSize, next, signal);
  const digest = encoder.encode(await sha256(bytes));
  signal?.throwIfAborted();
  if (!digest.every((byte, index) => byte === header[digestOffset + index]))
    throw new Error(
      "L’empreinte de la sauvegarde de bibliothèque ne correspond pas à son contenu.",
    );
  return { ...readManifest(parseManifest(bytes)), next };
}

export async function decodeLibraryArchive(
  file: Blob,
  signal?: AbortSignal,
): Promise<{ metadata: LibraryBackupMetadata; books: Blob[] }> {
  const { metadata, bookSizes, next } = await readCheckedManifest(file, signal);
  const end = bookSizes.reduce((offset, size) => offset + size, next);
  if (end !== file.size) invalidLibraryArchive();
  let offset = next;
  const books = bookSizes.map((size) => {
    const book = file.slice(offset, offset + size);
    offset += size;
    return book;
  });
  // An implausible clock should not prevent recovery or make restored history
  // supersede real actions. Resume positions live in each book archive.
  const latestVisit = Date.now() + maxVisitClockSkew;
  const capturedAt =
    metadata.capturedAt <= latestVisit ? metadata.capturedAt : 1;
  const visits = metadata.visits.filter(({ at }) => at <= latestVisit);
  return { metadata: { ...metadata, capturedAt, visits }, books };
}
