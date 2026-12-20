import { maxProgressObjectBytes } from "../domain/progress-sync";
import { sha256 } from "../import/identity";

const drive = "https://www.googleapis.com/drive/v3";
const upload = "https://www.googleapis.com/upload/drive/v3/files";
const marker = "1";
const fileFields = "id,name,size,trashed,appProperties,parents";
const ownedFiles = "trashed = false and 'me' in owners";
const folderMime = "application/vnd.google-apps.folder";
const folderFields = "id,mimeType,shared,trashed,appProperties,createdTime";
const folderNames = { library: "Blacture", progress: "Progression" } as const;
const moveConcurrency = 4;
const binary = "application/octet-stream";
const chunkSize = 8 * 1024 * 1024;
const editionHeaderBytes = 16 * 1024;
const maxFileBytes: Record<DriveFile["kind"], number> = {
  edition: 128 * 1024 * 1024,
  resource: 16 * 1024 * 1024,
  progress: maxProgressObjectBytes,
};

export interface DriveAuthorization {
  token: string;
  signal?: AbortSignal;
}

export interface DriveFile {
  id: string;
  kind: "edition" | "resource" | "progress";
  digest: string;
  size: number;
  editionHash?: string;
  predecessorHash?: string;
  sourceHash?: string;
  title?: string;
  parents?: string[];
}

interface DriveListOptions {
  kinds?: readonly DriveFile["kind"][];
  rootOnly?: boolean;
}

type FolderRole = keyof typeof folderNames;

export interface DriveUpload {
  file: DriveFile;
  location: string;
  parent?: string;
}

type UploadState = { nextOffset: number } | { finished: true };

export class DriveHttpError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`Google Drive a retourné le statut HTTP ${status}.`);
    this.name = "DriveHttpError";
    this.status = status;
  }
}

export class DriveSharedFolderError extends Error {
  constructor() {
    super(
      "Le dossier Blacture est partagé. Les envois et le rangement sont suspendus.",
    );
    this.name = "DriveSharedFolderError";
  }
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Réponse Google Drive invalide.");
  return value as Record<string, unknown>;
}

function driveId(value: unknown): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,256}$/.test(value))
    throw new Error("Identifiant Google Drive invalide.");
  return value;
}

function driveFile(
  id: unknown,
  kind: unknown,
  digest: unknown,
  size: number,
  details: {
    editionHash?: unknown;
    predecessorHash?: unknown;
    sourceHash?: unknown;
    title?: unknown;
  } = {},
): DriveFile {
  if (kind !== "edition" && kind !== "resource" && kind !== "progress")
    throw new Error("Type de fichier Drive inconnu.");
  const file: DriveFile = {
    id: driveId(id),
    kind,
    digest: fileHash(digest, "Empreinte de fichier Drive invalide."),
    size: fileSize(kind, size),
  };
  if (details.editionHash !== undefined)
    file.editionHash = fileHash(details.editionHash);
  readEditionLineage(file, details.predecessorHash, details.sourceHash);
  if (kind === "edition" && typeof details.title === "string")
    file.title = details.title.trim().slice(0, 240);
  return file;
}

function readEditionLineage(
  file: DriveFile,
  predecessor: unknown,
  source: unknown,
) {
  if (predecessor === undefined && source === undefined) return;
  if (file.kind !== "edition" || !file.editionHash)
    throw new Error("Édition précédente ou source Drive invalide.");
  if (predecessor !== undefined) {
    file.predecessorHash = fileHash(predecessor);
    if (file.predecessorHash === file.editionHash)
      throw new Error("Édition précédente Drive invalide.");
  }
  if (source !== undefined) file.sourceHash = fileHash(source);
}

function fileHash(value: unknown, message = "Clé d’édition Drive invalide.") {
  if (typeof value !== "string" || !/^[a-f0-9]{64}$/.test(value))
    throw new Error(message);
  return value;
}

function fileSize(kind: DriveFile["kind"], size: number) {
  if (!Number.isSafeInteger(size) || size <= 0 || size > maxFileBytes[kind])
    throw new Error("Taille de fichier Drive invalide.");
  return size;
}

function parseFile(value: unknown): DriveFile {
  const { id, name, size, trashed, appProperties, parents } = record(value);
  if (trashed === true)
    throw new Error(
      "Le fichier Blacture a été placé dans la corbeille Google Drive.",
    );
  const properties = record(appProperties);
  if (
    properties.blacture !== marker ||
    typeof size !== "string" ||
    !/^\d+$/.test(size)
  )
    throw new Error("Métadonnées de fichier Drive invalides.");
  const file = driveFile(id, properties.kind, properties.digest, Number(size), {
    editionHash: properties.edition,
    predecessorHash: properties.predecessor,
    sourceHash: properties.source,
    title: name,
  });
  if (parents !== undefined) {
    if (!Array.isArray(parents) || parents.length > 1)
      throw new Error("Dossier parent Google Drive invalide.");
    file.parents = parents.map(driveId);
  }
  return file;
}

function propertyQuery(key: string, value: string) {
  return `appProperties has { key='${key}' and value='${value}' }`;
}

function listQuery({ kinds, rootOnly }: DriveListOptions) {
  const clauses = [ownedFiles, propertyQuery("blacture", marker)];
  if (rootOnly) clauses.push("'root' in parents");
  if (kinds?.length)
    clauses.push(
      `(${kinds.map((kind) => propertyQuery("kind", kind)).join(" or ")})`,
    );
  return clauses.join(" and ");
}

function parseFolder(value: unknown, role: FolderRole) {
  const { id, mimeType, shared, trashed, appProperties, createdTime } =
    record(value);
  if (
    mimeType !== folderMime ||
    trashed === true ||
    record(appProperties).blactureFolder !== role
  )
    throw new Error("Dossier Blacture invalide.");
  if (typeof shared !== "boolean")
    throw new Error("Le partage du dossier Blacture n’a pas pu être vérifié.");
  return {
    id: driveId(id),
    shared,
    createdTime: typeof createdTime === "string" ? createdTime : "",
  };
}

function confirmMove(expected: DriveFile, moved: DriveFile, parent: string) {
  if (
    moved.id !== expected.id ||
    moved.kind !== expected.kind ||
    moved.digest !== expected.digest ||
    moved.size !== expected.size ||
    moved.editionHash !== expected.editionHash ||
    !moved.parents?.includes(parent)
  )
    throw new Error("Le déplacement du fichier Blacture n’a pas été confirmé.");
}

function uploadAddress(location: string | null) {
  const url =
    location && URL.canParse(location) ? new URL(location) : undefined;
  if (
    url?.origin !== "https://www.googleapis.com" ||
    url.username ||
    url.password ||
    url.pathname !== "/upload/drive/v3/files" ||
    !url.searchParams.get("upload_id")
  ) {
    throw new Error("Adresse de transfert Google Drive invalide.");
  }
  return url.href;
}

async function readFileBytes(response: Response, size: number) {
  if (!response.body) throw new Error("Contenu Google Drive absent.");
  const reader = response.body.getReader();
  const bytes = new Uint8Array(size);
  let offset = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if (offset + chunk.value.byteLength > size) {
        await reader.cancel();
        throw new Error(
          "La taille du fichier Drive dépasse la taille attendue.",
        );
      }
      bytes.set(chunk.value, offset);
      offset += chunk.value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  if (offset !== size)
    throw new Error("La taille du fichier Drive est incomplète.");
  return bytes;
}

async function verifyDigest(bytes: Uint8Array<ArrayBuffer>, expected: string) {
  if ((await sha256(bytes)) !== expected)
    throw new DriveDigestMismatch(
      "L’empreinte du fichier Drive ne correspond pas.",
    );
}

export class DriveDigestMismatch extends Error {}

function matchesHeader(response: Response, count: number, size: number) {
  if (response.status === 200) return count === size;
  return (
    response.status === 206 &&
    response.headers.get("Content-Range") === `bytes 0-${count - 1}/${size}`
  );
}

function confirmedOffset(response: Response, minimum: number, maximum: number) {
  const range = response.headers.get("Range");
  const match = range?.match(/^bytes=0-(\d+)$/);
  const next = range === null ? 0 : match ? Number(match[1]) + 1 : NaN;
  if (!Number.isSafeInteger(next) || next < minimum || next > maximum)
    throw new Error("Position du transfert Google Drive invalide.");
  return next;
}

async function readUploadState(
  response: Response,
  file: DriveFile,
  minimum: number,
  maximum: number,
): Promise<UploadState> {
  if (response.status === 308)
    return {
      nextOffset: confirmedOffset(
        response,
        minimum,
        Math.min(maximum, file.size - 1),
      ),
    };
  const completed = parseFile(await response.json());
  if (
    maximum !== file.size ||
    completed.id !== file.id ||
    completed.digest !== file.digest ||
    completed.kind !== file.kind ||
    completed.size !== file.size ||
    completed.editionHash !== file.editionHash ||
    completed.predecessorHash !== file.predecessorHash ||
    completed.sourceHash !== file.sourceHash
  ) {
    throw new Error("Confirmation de transfert Google Drive incohérente.");
  }
  return { finished: true };
}

export function createDriveTransport(http: typeof fetch = globalThis.fetch) {
  const requestedFolders = new WeakMap<
    DriveAuthorization,
    Map<string, Promise<string>>
  >();

  async function request(
    auth: DriveAuthorization,
    url: string,
    init: RequestInit = {},
    allowPartial = false,
  ) {
    auth.signal?.throwIfAborted();
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${auth.token}`);
    const response = await http(url, {
      ...init,
      headers,
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      signal: auth.signal ?? null,
    });
    if (!response.ok && !(allowPartial && response.status === 308))
      throw new DriveHttpError(response.status);
    return response;
  }

  async function* listPages(
    auth: DriveAuthorization,
    query: string,
    fields: string,
    pageSize = "100",
  ) {
    const params = new URLSearchParams({
      q: query,
      spaces: "drive",
      fields: `nextPageToken,incompleteSearch,files(${fields})`,
      orderBy: "modifiedTime desc,name",
      pageSize,
    });
    const visited = new Set<string>();
    for (;;) {
      const response = await request(auth, `${drive}/files?${params}`);
      const page = record(await response.json());
      if (page.incompleteSearch || !Array.isArray(page.files))
        throw new Error("La recherche Google Drive est incomplète.");
      yield page.files as unknown[];
      const next = page.nextPageToken;
      if (next === undefined) return;
      if (typeof next !== "string" || !next || visited.has(next))
        throw new Error("Pagination Google Drive invalide.");
      visited.add(next);
      params.set("pageToken", next);
    }
  }

  async function collectFiles<File>(
    auth: DriveAuthorization,
    query: string,
    fields: string,
    parse: (value: unknown) => File,
  ) {
    const files: File[] = [];
    for await (const page of listPages(auth, query, fields))
      files.push(...page.map(parse));
    return files;
  }

  async function list(
    auth: DriveAuthorization,
    options: DriveListOptions = {},
  ) {
    if (options.kinds?.length === 0) return [];
    return collectFiles(auth, listQuery(options), fileFields, parseFile);
  }

  async function hasRootFiles(auth: DriveAuthorization) {
    const pages = listPages(auth, listQuery({ rootOnly: true }), "id", "1");
    for await (const page of pages) {
      if (!page.length) continue;
      driveId(record(page[0]).id);
      return true;
    }
    return false;
  }

  async function findFolder(
    auth: DriveAuthorization,
    role: FolderRole,
    parent?: string,
  ) {
    const query = [
      ownedFiles,
      `mimeType = '${folderMime}'`,
      `'${parent ?? "root"}' in parents`,
      propertyQuery("blactureFolder", role),
    ].join(" and ");
    const candidates = await collectFiles(auth, query, folderFields, (value) =>
      parseFolder(value, role),
    );
    const unshared = candidates.filter(({ shared }) => !shared);
    if (candidates.length && !unshared.length)
      throw new DriveSharedFolderError();
    unshared.sort(
      (left, right) =>
        left.createdTime.localeCompare(right.createdTime) ||
        left.id.localeCompare(right.id),
    );
    return unshared[0]?.id;
  }

  async function ensureFolder(
    auth: DriveAuthorization,
    role: FolderRole,
    parent?: string,
  ) {
    const existing = await findFolder(auth, role, parent);
    if (existing) return existing;
    const response = await request(
      auth,
      `${drive}/files?fields=${folderFields}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: folderNames[role],
          mimeType: folderMime,
          ...(parent ? { parents: [parent] } : {}),
          appProperties: { blactureFolder: role },
        }),
      },
    );
    const created = parseFolder(await response.json(), role);
    if (created.shared) throw new DriveSharedFolderError();
    // Two devices can both create the same folder before they see each other.
    return (await findFolder(auth, role, parent)) ?? created.id;
  }

  function getFolder(
    auth: DriveAuthorization,
    role: FolderRole,
    parent?: string,
  ) {
    let folders = requestedFolders.get(auth);
    if (!folders) {
      folders = new Map();
      requestedFolders.set(auth, folders);
    }
    const key = `${role}:${parent ?? "root"}`;
    const cached = folders.get(key);
    if (cached) return cached;
    const pending = ensureFolder(auth, role, parent).catch((error: unknown) => {
      folders.delete(key);
      throw error;
    });
    folders.set(key, pending);
    return pending;
  }

  async function parentFor(auth: DriveAuthorization, kind: DriveFile["kind"]) {
    const library = await getFolder(auth, "library");
    return kind === "progress" ? getFolder(auth, "progress", library) : library;
  }

  async function moveFile(
    auth: DriveAuthorization,
    file: DriveFile,
    parent: string,
  ) {
    if (!file.parents?.length)
      throw new Error(
        "Impossible de vérifier l’emplacement actuel du fichier Blacture.",
      );
    const params = new URLSearchParams({
      fields: fileFields,
      addParents: parent,
      removeParents: file.parents.join(","),
    });
    const response = await request(
      auth,
      `${drive}/files/${file.id}?${params}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      },
    );
    confirmMove(file, parseFile(await response.json()), parent);
  }

  async function organizeFiles(auth: DriveAuthorization) {
    const existing = await list(auth, { rootOnly: true });
    if (!existing.length) return 0;
    // Revalidate the privacy of both destinations for every explicit operation.
    requestedFolders.delete(auth);
    const library = await getFolder(auth, "library");
    const progress = await getFolder(auth, "progress", library);
    let moved = 0;
    for (let offset = 0; offset < existing.length; offset += moveConcurrency) {
      auth.signal?.throwIfAborted();
      const batch = existing.slice(offset, offset + moveConcurrency);
      const results = await Promise.allSettled(
        batch.map((file) =>
          moveFile(auth, file, file.kind === "progress" ? progress : library),
        ),
      );
      for (const result of results) {
        if (result.status === "rejected") throw result.reason;
        moved++;
      }
    }
    return moved;
  }

  async function beginUpload(
    auth: DriveAuthorization,
    file: DriveFile,
    parent: string,
  ): Promise<DriveUpload> {
    const fields = new URLSearchParams({
      uploadType: "resumable",
      fields: fileFields,
    });
    const response = await request(auth, `${upload}?${fields}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Upload-Content-Type": binary,
        "X-Upload-Content-Length": String(file.size),
      },
      body: JSON.stringify({
        id: file.id,
        name: file.title || `blacture-${file.kind}-${file.digest.slice(0, 24)}`,
        mimeType: binary,
        parents: [parent],
        appProperties: {
          blacture: marker,
          kind: file.kind,
          digest: file.digest,
          edition: file.editionHash,
          predecessor: file.predecessorHash,
          source: file.sourceHash,
        },
      }),
    });
    return {
      file,
      location: uploadAddress(response.headers.get("Location")),
      parent,
    };
  }

  return {
    async account(auth: DriveAuthorization) {
      const response = await request(
        auth,
        `${drive}/about?fields=user(permissionId)`,
      );
      return driveId(record(record(await response.json()).user).permissionId);
    },
    list,
    hasRootFiles,
    organizeFiles,
    async reserveId(auth: DriveAuthorization) {
      const response = await request(
        auth,
        `${drive}/files/generateIds?count=1&space=drive&type=files`,
      );
      const { ids } = record(await response.json());
      return driveId(Array.isArray(ids) ? ids[0] : undefined);
    },
    async metadata(auth: DriveAuthorization, id: string) {
      const response = await request(
        auth,
        `${drive}/files/${driveId(id)}?fields=${fileFields}`,
      );
      return parseFile(await response.json());
    },
    async download(auth: DriveAuthorization, descriptor: DriveFile) {
      const file = driveFile(
        descriptor.id,
        descriptor.kind,
        descriptor.digest,
        descriptor.size,
        descriptor,
      );
      const response = await request(
        auth,
        `${drive}/files/${file.id}?alt=media`,
      );
      const bytes = await readFileBytes(response, file.size);
      await verifyDigest(bytes, file.digest);
      return bytes;
    },
    async readEditionHeader(auth: DriveAuthorization, descriptor: DriveFile) {
      if (descriptor.kind !== "edition") return undefined;
      const { id, size, digest } = driveFile(
        descriptor.id,
        descriptor.kind,
        descriptor.digest,
        descriptor.size,
        descriptor,
      );
      const count = Math.min(size, editionHeaderBytes);
      const options =
        size > count ? { headers: { Range: `bytes=0-${count - 1}` } } : {};
      const response = await request(
        auth,
        `${drive}/files/${id}?alt=media`,
        options,
      );
      if (!matchesHeader(response, count, size)) {
        await response.body?.cancel();
        return undefined;
      }
      const bytes = await readFileBytes(response, count);
      if (count === size) await verifyDigest(bytes, digest);
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes, {
        stream: count < size,
      });
    },
    async startUpload(
      auth: DriveAuthorization,
      descriptor: DriveFile,
    ): Promise<DriveUpload> {
      const file = driveFile(
        descriptor.id,
        descriptor.kind,
        descriptor.digest,
        descriptor.size,
        descriptor,
      );
      try {
        return await beginUpload(auth, file, await parentFor(auth, file.kind));
      } catch (error) {
        if (!(error instanceof DriveHttpError) || error.status !== 404)
          throw error;
        requestedFolders.delete(auth);
        return beginUpload(auth, file, await parentFor(auth, file.kind));
      }
    },
    async probeUpload(auth: DriveAuthorization, transfer: DriveUpload) {
      // A resumable session may have been created before its parent was shared.
      requestedFolders.delete(auth);
      const parent = await parentFor(auth, transfer.file.kind);
      if (transfer.parent !== parent) return undefined;
      const response = await request(
        auth,
        uploadAddress(transfer.location),
        {
          method: "PUT",
          headers: { "Content-Range": `bytes */${transfer.file.size}` },
        },
        true,
      );
      return readUploadState(response, transfer.file, 0, transfer.file.size);
    },
    async sendChunk(
      auth: DriveAuthorization,
      transfer: DriveUpload,
      bytes: Uint8Array<ArrayBuffer>,
      offset: number,
    ) {
      const size = transfer.file.size;
      if (
        bytes.length !== size ||
        !Number.isSafeInteger(offset) ||
        offset < 0 ||
        offset >= size
      )
        throw new Error(
          "Position ou taille du transfert Google Drive invalide.",
        );
      const end = Math.min(offset + chunkSize, size);
      const response = await request(
        auth,
        uploadAddress(transfer.location),
        {
          method: "PUT",
          headers: {
            "Content-Type": binary,
            "Content-Range": `bytes ${offset}-${end - 1}/${size}`,
          },
          body: bytes.subarray(offset, end),
        },
        true,
      );
      return readUploadState(response, transfer.file, offset + 1, end);
    },
  };
}
