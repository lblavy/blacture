import "fake-indexeddb/auto";
import { createHash, webcrypto } from "node:crypto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  FULL_COVERAGE,
  READING_TIME_MS,
  observeReadings,
  setLastConsultation,
  summarizeProgress,
  type ReadingSample,
} from "../src/domain/progress";
import { importMarkdown } from "../src/import";
import { writeExplicitImport } from "../src/import/readd-book";
import type { ImportedBook } from "../src/import/types";
import {
  changeLibraryFolders,
  changeReadingTabs,
  deleteBookEverywhere,
  exportBookBackup,
  exportEdition,
  exportPreviousEdition,
  hasPendingDriveProgress,
  listBooks,
  mergeFolderSync,
  readBookmarks,
  readBookmarkSyncState,
  readDriveBinding,
  readDriveProgressCursor,
  readDriveSelections,
  readFolderSync,
  readLibraryChanges,
  readLibraryFolders,
  readManifest,
  readProgress,
  readProgressJournal,
  readReadingIndex,
  readReadingTabs,
  removeBookmark,
  removeLocalEdition,
  replaceEdition,
  restoreBookBackup,
  saveBookmarkAnnotation,
  saveEdition,
  updateProgress,
} from "../src/storage";
import {
  createDriveLibrary,
  DriveEditionRenderConflict,
} from "../src/sync/drive-library";
import { createDriveTransport } from "../src/sync/drive-transport";
import { encodeEditionPackage } from "../src/sync/edition-package";
import { fingerprintProgressIndex } from "../src/sync/progress-batches";

const png =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAwAAAAICAIAAABChommAAAAFUlEQVR4nGPQja9FQ89O9KAhhlFFAIjAnJFx1hCGAAAAAElFTkSuQmCC";
const title = "Manuel imaginaire des constellations";
const manuscript = `# ${title}

![Image du ciel](${png})

[Consulter la carte](#carte).

## Chapitre 30 {#carte}

Chercher les étoiles à l’est.

## Chapitre 31

Observer l’horizon sans précipitation.

## Chapitre 35

Reconnaître les étoiles à l’ouest.
`;
const correctedManuscript = `${manuscript}
## Chapitre 37

Une nouvelle carte d’observation.
`;
const tokens = {
  primary: { token: "controle-synthetique-principal" },
  renewed: { token: "controle-synthetique-renouvele" },
  other: { token: "controle-synthetique-secondaire" },
};
const primaryAccount = "fixture-account-a";
const googleOrigin = "https://www.googleapis.com";
const uploadPath = "/upload/drive/v3/files";
const resourcePath = "/drive/v3/files";
const libraryScope = createHash("sha256")
  .update(JSON.stringify(["library-state", 1]))
  .digest("hex");
const folderScope = createHash("sha256")
  .update(JSON.stringify(["library-folders", 1]))
  .digest("hex");

function rerendered(book: ImportedBook): ImportedBook {
  return {
    ...book,
    fragments: book.fragments.map((fragment) => ({
      ...fragment,
      html: fragment.html.replace(
        "Chercher les étoiles",
        "Compter les étoiles",
      ),
    })),
  };
}

interface FixtureDescriptor {
  id: string;
  name: string;
  size: string;
  parents?: string[];
  appProperties: {
    blacture: string;
    kind: string;
    digest: string;
    edition?: string;
    predecessor?: string;
    source?: string;
  };
}

interface StoredFile {
  account: string;
  descriptor: FixtureDescriptor;
  body: Uint8Array<ArrayBuffer>;
}

interface FixtureFolder {
  id: string;
  name: string;
  mimeType: string;
  parents?: string[];
  shared: boolean;
  appProperties: { blactureFolder: string };
}

function requestAccount(init: RequestInit | undefined) {
  const authorization = new Headers(init?.headers).get("Authorization");
  if (authorization === `Bearer ${tokens.other.token}`)
    return "fixture-account-b";
  expect([
    `Bearer ${tokens.primary.token}`,
    `Bearer ${tokens.renewed.token}`,
  ]).toContain(authorization);
  return primaryAccount;
}

function fixtureDrive() {
  const files = new Map<string, StoredFile>();
  const folders = new Map<string, { account: string; folder: FixtureFolder }>();
  const pending = new Map<string, Omit<StoredFile, "body">>();
  const faults = {
    loseProgressAcknowledgment: false,
    corruptResource: false,
    corruptProgress: false,
    corruptNextEditionDownload: false,
    unknownProgressUnit: false,
    legacyRevisionMetadata: false,
    unknownRevisionIds: new Set<string>(),
  };
  const counters = {
    reservations: 0,
    publications: [] as string[],
    editionDownloads: 0,
    progressDownloads: 0,
    listings: [] as { resources: number; total: number }[],
  };

  function beginUpload(account: string, init: RequestInit | undefined) {
    const descriptor = JSON.parse(String(init?.body)) as FixtureDescriptor;
    expect(init?.method).toBe("POST");
    expect(descriptor.appProperties.blacture).toBe("1");
    if (files.has(descriptor.id)) return new Response(null, { status: 409 });
    const size = new Headers(init?.headers).get("X-Upload-Content-Length");
    expect(size).toMatch(/^\d+$/);
    pending.set(descriptor.id, {
      account,
      descriptor: { ...descriptor, size: size! },
    });
    return new Response(null, {
      headers: {
        Location: `${googleOrigin}${uploadPath}?upload_id=${descriptor.id}`,
      },
    });
  }

  function uploadStatus(account: string, id: string) {
    const committed = files.get(id);
    if (committed?.account === account)
      return Response.json(committed.descriptor);
    return new Response(null, {
      status: pending.get(id)?.account === account ? 308 : 404,
    });
  }

  function finishUpload(account: string, id: string, init: RequestInit = {}) {
    const { method, headers, body } = init;
    expect(method).toBe("PUT");
    const range = new Headers(headers).get("Content-Range") ?? "";
    if (range.startsWith("bytes */")) return uploadStatus(account, id);
    const record = pending.get(id);
    if (!record || record.account !== account)
      return new Response(null, { status: 404 });
    const size = Number(record.descriptor.size);
    expect(range).toBe(`bytes 0-${size - 1}/${size}`);
    expect(ArrayBuffer.isView(body)).toBe(true);
    const bytes = new Uint8Array(body as Uint8Array<ArrayBuffer>);
    expect(bytes.length).toBe(size);
    files.set(id, { ...record, body: bytes });
    pending.delete(id);
    const { kind } = record.descriptor.appProperties;
    counters.publications.push(kind);
    if (kind === "progress" && faults.loseProgressAcknowledgment) {
      faults.loseProgressAcknowledgment = false;
      return new Response(null, { status: 503 });
    }
    return Response.json(record.descriptor);
  }

  function revisionHeader(file: StoredFile): StoredFile {
    const unknownRevision = faults.unknownRevisionIds.has(file.descriptor.id);
    if (
      (unknownRevision || faults.legacyRevisionMetadata) &&
      (file.descriptor.appProperties.predecessor ||
        file.descriptor.appProperties.source)
    ) {
      const descriptor = structuredClone(file.descriptor);
      if (unknownRevision) descriptor.name = "Édition sans métadonnées";
      delete descriptor.appProperties.predecessor;
      delete descriptor.appProperties.source;
      return { ...file, descriptor };
    }
    return file;
  }

  function advertisedFile(file: StoredFile): StoredFile {
    if (
      !faults.unknownProgressUnit ||
      file.descriptor.appProperties.kind !== "progress"
    )
      return revisionHeader(file);
    const batch = JSON.parse(new TextDecoder().decode(file.body)) as {
      events?: { samples?: ReadingSample[] }[];
    };
    const sample = batch.events?.find(({ samples }) => samples?.length)
      ?.samples?.[0];
    if (!sample) return file;
    sample.unitId = "passage-synthetique-introuvable";
    const body = new TextEncoder().encode(JSON.stringify(batch));
    return {
      ...file,
      body,
      descriptor: {
        ...file.descriptor,
        size: String(body.byteLength),
        appProperties: {
          ...file.descriptor.appProperties,
          digest: createHash("sha256").update(body).digest("hex"),
        },
      },
    };
  }

  function readFile(account: string, url: URL, init?: RequestInit) {
    const stored = files.get(url.pathname.slice(resourcePath.length + 1));
    if (!stored || stored.account !== account)
      return new Response(null, { status: 404 });
    const file = advertisedFile(stored);
    if (url.searchParams.get("alt") !== "media")
      return Response.json(file.descriptor);
    const body = file.body.slice();
    const { kind } = file.descriptor.appProperties;
    if (
      (faults.corruptResource && kind === "resource") ||
      (faults.corruptProgress && kind === "progress")
    )
      body[0] = 0;
    const range = new Headers(init?.headers).get("Range");
    if (range) return readBodyPrefix(body, range);
    countDownload(kind, body);
    return new Response(body);
  }

  function countDownload(kind: string, body: Uint8Array) {
    if (kind === "progress") counters.progressDownloads++;
    if (kind !== "edition") return;
    counters.editionDownloads++;
    if (!faults.corruptNextEditionDownload) return;
    faults.corruptNextEditionDownload = false;
    body[0] = 0;
  }

  function listFiles(account: string, url: URL) {
    const query = url.searchParams.get("q") ?? "";
    const kinds = [...query.matchAll(/key='kind' and value='([^']+)'/gu)].map(
      ([, kind]) => kind,
    );
    const candidates = [...files.values()]
      .reverse()
      .filter(
        ({ account: owner, descriptor }) =>
          owner === account &&
          (!kinds.length || kinds.includes(descriptor.appProperties.kind)),
      );
    const offset = Number(url.searchParams.get("pageToken") ?? 0);
    const limit = Number(url.searchParams.get("pageSize") ?? 100);
    const page = candidates.slice(offset, offset + limit);
    counters.listings.push({
      resources: page.filter(
        ({ descriptor }) => descriptor.appProperties.kind === "resource",
      ).length,
      total: page.length,
    });
    return Response.json({
      files: page.map((file) => advertisedFile(file).descriptor),
      ...(offset + limit < candidates.length
        ? { nextPageToken: String(offset + limit) }
        : {}),
    });
  }

  function folderRequest(account: string, url: URL, init?: RequestInit) {
    if (init?.method === "POST") {
      const metadata = JSON.parse(String(init.body)) as Omit<
        FixtureFolder,
        "id" | "shared"
      >;
      const id = `fixture-folder-${folders.size + 1}`;
      const folder = { ...metadata, id, shared: false };
      folders.set(id, { account, folder });
      return Response.json(folder);
    }
    const query = url.searchParams.get("q") ?? "";
    const role = /key='blactureFolder' and value='([^']+)'/u.exec(query)?.[1];
    if (!role) return listFiles(account, url);
    const parent = /'([^']+)' in parents/u.exec(query)?.[1];
    return Response.json({
      files: [...folders.values()]
        .filter(
          ({ account: owner, folder }) =>
            owner === account &&
            folder.appProperties.blactureFolder === role &&
            (folder.parents?.[0] ?? "root") === parent,
        )
        .map(({ folder }) => folder),
    });
  }

  function readBodyPrefix(body: Uint8Array<ArrayBuffer>, range: string) {
    const inclusiveEnd = /^bytes=0-(\d+)$/u.exec(range)?.[1];
    if (inclusiveEnd === undefined) return new Response(null, { status: 416 });
    const size = Math.min(Number(inclusiveEnd) + 1, body.length);
    return new Response(body.slice(0, size), {
      status: 206,
      headers: { "Content-Range": `bytes 0-${size - 1}/${body.length}` },
    });
  }

  const http = vi.fn<typeof fetch>(async (input, init) => {
    init?.signal?.throwIfAborted();
    const url = new URL(String(input));
    expect(url.origin).toBe(googleOrigin);
    const account = requestAccount(init);
    switch (url.pathname) {
      case "/drive/v3/about":
        return Response.json({ user: { permissionId: account } });
      case `${resourcePath}/generateIds`:
        return Response.json({
          ids: [`fixture-file-${++counters.reservations}`],
        });
      case resourcePath:
        return folderRequest(account, url, init);
      case uploadPath: {
        const id = url.searchParams.get("upload_id");
        return id
          ? finishUpload(account, id, init)
          : beginUpload(account, init);
      }
      default:
        expect(url.pathname).toMatch(/^\/drive\/v3\/files\/fixture-file-\d+$/);
        return readFile(account, url, init);
    }
  });

  function addSharedDeletion(workId: string) {
    const id = `fixture-file-${++counters.reservations}`;
    const body = new TextEncoder().encode(
      JSON.stringify({
        schemaVersion: 1,
        records: [{ workId, kind: "delete" }],
      }),
    );
    files.set(id, {
      account: primaryAccount,
      body,
      descriptor: {
        id,
        name: "Changements de la bibliothèque",
        size: String(body.byteLength),
        appProperties: {
          blacture: "1",
          kind: "progress",
          edition: libraryScope,
          digest: createHash("sha256").update(body).digest("hex"),
        },
      },
    });
  }

  function addObject(
    kind: "progress" | "resource",
    contents: string,
    edition?: string,
  ) {
    const id = `fixture-file-${++counters.reservations}`;
    const body = new TextEncoder().encode(contents);
    files.set(id, {
      account: primaryAccount,
      body,
      descriptor: {
        id,
        name: `Objet synthétique ${id}`,
        size: String(body.byteLength),
        appProperties: {
          blacture: "1",
          kind,
          digest: createHash("sha256").update(body).digest("hex"),
          ...(edition ? { edition } : {}),
        },
      },
    });
  }

  return {
    createLibrary: () => createDriveLibrary(createDriveTransport(http)),
    http,
    counters,
    faults,
    addObject,
    addSharedDeletion,
    addEditionVariant(book: ImportedBook, name = book.title) {
      const id = `fixture-file-${++counters.reservations}`;
      const body = new TextEncoder().encode(encodeEditionPackage(book));
      files.set(id, {
        account: primaryAccount,
        body,
        descriptor: {
          id,
          name,
          size: String(body.byteLength),
          appProperties: {
            blacture: "1",
            kind: "edition",
            edition: createHash("sha256")
              .update(JSON.stringify([book.workId, book.editionId]))
              .digest("hex"),
            digest: createHash("sha256").update(body).digest("hex"),
          },
        },
      });
    },
    removeFile: (id: string) => files.delete(id),
    addDeclaredPredecessor(id: string) {
      files.get(id)!.descriptor.appProperties.predecessor = "c".repeat(64);
    },
    editions: () =>
      [...files.values()]
        .filter(({ descriptor }) => descriptor.appProperties.kind === "edition")
        .map(({ descriptor, body }) => ({
          id: descriptor.id,
          hash: createHash("sha256").update(body).digest("hex"),
        })),
    resourceIds: () =>
      [...files.values()]
        .filter(
          ({ descriptor }) => descriptor.appProperties.kind === "resource",
        )
        .map(({ descriptor }) => descriptor.id),
  };
}

function useReplica(database: IDBFactory) {
  vi.stubGlobal("indexedDB", database);
}

function transferBarrier() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

async function indexFor(key: string) {
  const manifest = await readManifest(key);
  if (!manifest) throw new Error("Fixture locale absente.");
  return { manifest, index: await readReadingIndex(key, manifest) };
}

async function readChapter(key: string, chapter: string, partial: number) {
  const { index, manifest } = await indexFor(key);
  const fragmentId = manifest.sections.find(
    (section) => section.title === chapter,
  )!.fragmentIds[0]!;
  const blockId = index.fragments[fragmentId]![0]!.id;
  const middleFragment = manifest.sections.find(
    (section) => section.title === "Chapitre 31",
  )!.fragmentIds[0]!;
  const middleId = index.fragments[middleFragment]![0]!.id;
  const samples: ReadingSample[] = [
    { unitId: blockId, elapsedMs: READING_TIME_MS, coverage: FULL_COVERAGE },
    { unitId: middleId, elapsedMs: partial, coverage: FULL_COVERAGE },
  ];
  const position = { fragmentId, blockId };
  await updateProgress(key, (previous) => ({
    state: setLastConsultation(
      index,
      observeReadings(index, previous, samples),
      position,
    ),
    events: [
      { kind: "observe", samples },
      { kind: "visit", position },
    ],
  }));
  return { middleId, position };
}

async function consultBook(key: string) {
  const { manifest, index } = await indexFor(key);
  const fragmentId = manifest.sections
    .flatMap(({ fragmentIds }) => fragmentIds)
    .find((id) => index.fragments[id]?.length)!;
  const position = { fragmentId, blockId: index.fragments[fragmentId]![0]!.id };
  await updateProgress(
    key,
    (previous, summary) => ({
      state: setLastConsultation(index, previous, position),
      summary: { status: "unstarted", percent: 0, ...summary, hasLast: true },
      events: [{ kind: "visit", position }],
    }),
    { markConsulted: true },
  );
}

async function expectFoldersAfterConflict(
  keep: boolean,
  source: string,
  nested: string,
  restorePath: boolean,
) {
  const projection = await readLibraryFolders();
  expect(projection.folders.size).toBe(restorePath ? 2 : 0);
  if (restorePath) expect(projection.folders.get(nested)?.parent).toBe(source);
  expect(projection.hidden.size).toBe(keep ? 1 : 2);
  return projection;
}

beforeEach(() => {
  vi.stubGlobal("crypto", webcrypto);
  useReplica(new IDBFactory());
});

afterEach(() => vi.unstubAllGlobals());

describe("transferts Drive avec deux répliques IndexedDB et HTTP simulé", () => {
  it("includes a remotely placed book in the confirmation before downloading it", async () => {
    const folder = { id: "shelf", name: "Dossier" };
    const placement = {
      kind: "place",
      id: "placed",
      at: 1,
      workId: "remote",
      path: [folder],
    } as const;
    await mergeFolderSync([placement], [], new Set());
    expect(await listBooks()).toHaveLength(0);
    expect((await readLibraryFolders()).placements.get("remote")).toBe(
      folder.id,
    );
    await expect(
      changeLibraryFolders({
        kind: "remove-folder",
        folderId: folder.id,
        mode: "delete",
        expectedContents: JSON.stringify([[folder.id], []]),
      }),
    ).rejects.toThrow("Le contenu du dossier a changé");
    expect((await readLibraryFolders()).hidden.size).toBe(0);
  });

  it("keeps folder contents intact when the recursive removal exceeds the Drive transport limit", async () => {
    const folder = { id: "shelf", name: "Dossier" };
    const placements = Array.from({ length: 380 }, (_, index) => ({
      kind: "place" as const,
      id: `placement-${index}`,
      at: index + 1,
      workId: String(index).padEnd(2048, "a"),
      path: [folder],
    }));
    await mergeFolderSync(placements, [], new Set());
    await expect(
      changeLibraryFolders({
        kind: "remove-folder",
        folderId: folder.id,
        mode: "delete",
      }),
    ).rejects.toThrow("Le dossier contient trop d’éléments");
    const state = await readFolderSync();
    expect(state.pending).toHaveLength(0);
    expect(state.projection.placements.size).toBe(placements.length);
    expect(state.projection.hidden.size).toBe(0);
  });

  it("places a locally deleted and reimported book at the root", async () => {
    const book = await importMarkdown(manuscript);
    const { key } = await saveEdition(book);
    await changeLibraryFolders({
      kind: "create",
      parent: null,
      name: "Dossier",
    });
    const folder = [...(await readLibraryFolders()).folders.keys()][0]!;
    await changeLibraryFolders({
      kind: "place",
      workId: book.workId,
      parent: folder,
    });
    expect(await deleteBookEverywhere(key)).toBe(false);
    await writeExplicitImport(book, saveEdition, new AbortController().signal);
    expect(await listBooks()).toHaveLength(1);
    expect(
      (await readLibraryFolders()).placements.get(book.workId) ?? null,
    ).toBeNull();
  });

  it("reconnaît le lot de classement après une perte d’acquittement", async () => {
    const fixture = fixtureDrive();
    const library = fixture.createLibrary();
    const connection = await library.connect(tokens.primary);
    await changeLibraryFolders({
      kind: "create",
      parent: null,
      name: "Dossier",
    });
    fixture.faults.loseProgressAcknowledgment = true;
    expect((await library.synchronizeAll(connection)).failure).toBeDefined();
    expect(await hasPendingDriveProgress(primaryAccount)).toBe(true);
    expect((await library.synchronizeAll(connection)).failure).toBeUndefined();
    expect(await hasPendingDriveProgress(primaryAccount)).toBe(false);
    expect(fixture.counters.publications).toEqual(["progress"]);
    expect((await readFolderSync()).events).toHaveLength(1);
  });

  it("écarte un lot de classement invalide et continue les échanges valides", async () => {
    const fixture = fixtureDrive();
    const library = fixture.createLibrary();
    const connection = await library.connect(tokens.primary);
    fixture.addObject("progress", "{", folderScope);
    fixture.addObject(
      "progress",
      JSON.stringify([{ kind: "place", workId: "" }]),
      folderScope,
    );
    const folder = { id: "shared", name: "Partagé" };
    const valid = {
      kind: "folder",
      id: "create",
      at: Date.now(),
      path: [folder],
    };
    fixture.addObject("progress", JSON.stringify([valid, valid]), folderScope);
    fixture.addObject("progress", JSON.stringify([valid]), folderScope);
    await changeLibraryFolders({ kind: "create", parent: null, name: "Local" });

    const result = await library.synchronizeAll(connection);
    expect(result.failure).toMatchObject({
      message: expect.stringMatching(/dossiers/),
    });
    expect((await readLibraryFolders()).folders.get(folder.id)).toEqual({
      ...folder,
      parent: null,
    });
    expect(await hasPendingDriveProgress(primaryAccount)).toBe(false);
    expect(fixture.counters.publications).toContain("progress");
  });

  it.each([
    [
      "déplacement plus récent, suppression publiée en premier",
      true,
      true,
      false,
    ],
    [
      "déplacement plus récent, déplacement publié en premier",
      false,
      true,
      false,
    ],
    [
      "suppression plus récente, suppression publiée en premier",
      true,
      false,
      false,
    ],
    [
      "suppression plus récente, déplacement publié en premier",
      false,
      false,
      false,
    ],
    ["destination supprimée, suppression publiée en premier", true, true, true],
    ["destination supprimée, déplacement publié en premier", false, true, true],
  ])(
    "résout un conflit de classement avec %s",
    async (_label, deleteFirst, keep, restorePath) => {
      const windows = new IDBFactory();
      const android = new IDBFactory();
      const fixture = fixtureDrive();
      const library = fixture.createLibrary();
      useReplica(windows);
      const connection = await library.connect(tokens.primary);
      const book = await importMarkdown(manuscript);
      const { key } = await saveEdition(book);
      const other = await importMarkdown(
        "# Autre ouvrage\n\nTexte fictif à supprimer.",
      );
      await saveEdition(other);
      const { position } = await readChapter(key, "Chapitre 30", 123);
      const progress = await readProgress(key);
      await saveBookmarkAnnotation(
        key,
        {
          editionId: book.editionId,
          sectionId: book.sections.find(({ title }) => title === "Chapitre 30")!
            .id,
          title: "Chapitre 30",
          excerpt: "Chercher les étoiles à l’est.",
          position,
        },
        { note: "Conserver cette note." },
      );
      const bookmarks = await readBookmarks(book.workId);
      expect(bookmarks).toHaveLength(1);
      await changeLibraryFolders({
        kind: "create",
        parent: null,
        name: "Dossier",
      });
      const source = [...(await readLibraryFolders()).folders.keys()][0]!;
      await changeLibraryFolders({
        kind: "create",
        parent: source,
        name: "Sous-dossier",
      });
      const nested = [...(await readLibraryFolders()).folders.values()].find(
        ({ parent }) => parent === source,
      )!.id;
      await changeLibraryFolders({
        kind: "place",
        workId: book.workId,
        parent: source,
      });
      await changeLibraryFolders({
        kind: "place",
        workId: other.workId,
        parent: nested,
      });
      expect(
        (await library.synchronizeAll(connection)).failure,
      ).toBeUndefined();
      useReplica(android);
      expect(
        (await library.synchronizeAll(connection)).failure,
      ).toBeUndefined();
      expect((await readLibraryFolders()).placements.get(book.workId)).toBe(
        source,
      );

      const at = Date.now() + 1000;
      const clock = vi.spyOn(Date, "now").mockReturnValue(at + Number(!keep));
      try {
        useReplica(windows);
        await changeLibraryFolders({
          kind: "remove-folder",
          folderId: source,
          mode: "delete",
        });
        expect(await listBooks()).toHaveLength(0);
        clock.mockReturnValue(at + Number(keep));
        useReplica(android);
        await changeLibraryFolders({
          kind: "place",
          workId: book.workId,
          parent: restorePath ? nested : null,
        });
      } finally {
        clock.mockRestore();
      }

      for (const replica of deleteFirst
        ? [windows, android, windows]
        : [android, windows, android]) {
        useReplica(replica);
        expect(
          (await library.synchronizeAll(connection)).failure,
        ).toBeUndefined();
      }
      for (const replica of [windows, android]) {
        useReplica(replica);
        expect(await listBooks()).toMatchObject(keep ? [{ key }] : []);
        const projection = await expectFoldersAfterConflict(
          keep,
          source,
          nested,
          restorePath,
        );
        expect(projection.placements.get(book.workId)).toBe(
          restorePath ? nested : null,
        );
        if (keep) {
          expect(await readProgress(key)).toEqual(progress);
          expect(await readBookmarks(book.workId)).toEqual(bookmarks);
          const [resource] = (await exportEdition(key)).resources;
          expect(Array.from(resource!.bytes)).toEqual(
            Array.from(book.resources[0]!.bytes),
          );
        }
      }
    },
  );

  it("partage les onglets et leurs positions en fusionnant deux ouvertures hors ligne", async () => {
    const first = new IDBFactory();
    const second = new IDBFactory();
    const fixture = fixtureDrive();
    useReplica(first);
    const library = fixture.createLibrary();
    const account = await library.connect(tokens.primary);
    const position = {
      editionKey: '["one","edition"]',
      fragmentId: "chapter",
      blockId: "block",
      offsetRatio: 0.3,
      offsetPx: -8,
      blockHeight: 40,
    };
    const opened = (
      await changeReadingTabs({
        kind: "open",
        workId: "one",
        position,
      })
    )[0]!;
    useReplica(second);
    await changeReadingTabs({ kind: "open", workId: "two" });
    useReplica(first);
    expect(await library.synchronizeAll(account)).toMatchObject({
      conflicts: 0,
    });
    useReplica(second);
    expect((await library.synchronizeAll(account)).changed).toBe(true);
    const both = await readReadingTabs();
    expect(both).toContainEqual(opened);
    expect(both.map(({ workId }) => workId).sort()).toEqual(["one", "two"]);
    useReplica(first);
    await library.synchronizeAll(account);
    expect(await readReadingTabs()).toEqual(both);
    const reader = fixture.createLibrary();
    const closedAt = Date.now() + 1000;
    await changeReadingTabs({ kind: "close", ...opened, at: closedAt });
    await reader.synchronizeAll(account);
    useReplica(second);
    await changeReadingTabs({
      kind: "position",
      ...opened,
      position: { ...position, offsetPx: 20 },
    });
    await reader.synchronizeAll(account);
    expect((await readReadingTabs()).map(({ workId }) => workId)).toEqual([
      "two",
    ]);
    const before = fixture.http.mock.calls.length;
    await reader.synchronizeAll(account);
    expect(
      fixture.http.mock.calls
        .slice(before)
        .some(([url]) => String(url).includes("alt=media")),
    ).toBe(false);
    expect(fixture.counters.publications).toEqual([
      "progress",
      "progress",
      "progress",
    ]);
    await changeReadingTabs({
      kind: "use",
      ...opened,
      at: closedAt + 1,
      position: { ...position, offsetPx: 40 },
    });
    await reader.synchronizeAll(account);
    useReplica(first);
    expect((await reader.synchronizeAll(account)).changed).toBe(true);
    expect(await readReadingTabs()).toEqual(
      both.map((tab) =>
        tab.workId === opened.workId
          ? { ...opened, position: { ...position, offsetPx: 40 } }
          : tab,
      ),
    );
  });

  it("isole un lot d’onglets invalide et continue la synchronisation de la bibliothèque", async () => {
    const fixture = fixtureDrive();
    const library = fixture.createLibrary();
    const account = await library.connect(tokens.primary);
    const entry = await saveEdition(
      await importMarkdown("# Carnet fictif\n\nUne lecture."),
    );
    addTabBatch(
      fixture,
      "futur",
      "9999999999999-ffffffff-ffff-ffff-ffff-ffffffffffff",
    );
    const now = `${Date.now()}-11111111-1111-1111-1111-111111111111`;
    addTabBatch(fixture, "distant", now);
    addTabBatch(fixture, "activite-negative", now, -1);
    addTabBatch(fixture, "activite-fractionnaire", now, 0.5);
    addTabBatch(
      fixture,
      "activite-apres-revision",
      now,
      Number(now.slice(0, 13)) + 1,
    );
    await changeReadingTabs({ kind: "open", workId: "local" });
    const result = await library.synchronizeAll(account);
    expect(result.failure).toMatchObject({
      message: expect.stringMatching(/onglets/),
    });
    expect(fixture.editions()).toHaveLength(1);
    expect(await listBooks()).toMatchObject([{ key: entry.key }]);
    expect(await readReadingTabs()).toEqual(
      expect.arrayContaining([expect.objectContaining({ workId: "distant" })]),
    );
    expect(
      (await readReadingTabs()).map(({ workId }) => workId).sort(),
    ).toEqual(["distant", "local"]);
    expect(fixture.counters.publications).toContain("progress");
  });

  it("partage l’ordre de dernière consultation entre les appareils sans republier les ouvrages", async () => {
    const source = new IDBFactory();
    const target = new IDBFactory();
    const fixture = fixtureDrive();
    const clock = vi.spyOn(Date, "now");
    try {
      useReplica(source);
      const publisher = fixture.createLibrary();
      const publishing = await publisher.connect(tokens.primary);
      const first = await saveEdition(await importMarkdown(manuscript));
      const second = await saveEdition(
        await importMarkdown("# Carnet fictif\n\nUne autre lecture."),
      );
      clock.mockReturnValue(1_750_000_000_000);
      await consultBook(first.key);
      clock.mockReturnValue(1_750_000_010_000);
      await consultBook(second.key);
      expect(
        (await publisher.synchronizeAll(publishing)).failure,
      ).toBeUndefined();

      useReplica(target);
      const receiver = fixture.createLibrary();
      const receiving = await receiver.connect(tokens.renewed);
      expect(
        (await receiver.synchronizeAll(receiving)).failure,
      ).toBeUndefined();
      async function consultations() {
        return (await listBooks()).map(({ key, progress, ...entry }) => [
          key,
          (entry as { consultedAt?: number }).consultedAt,
          progress?.hasLast,
        ]);
      }
      expect(await consultations()).toEqual(
        expect.arrayContaining([
          [first.key, 1_750_000_000_000, true],
          [second.key, 1_750_000_010_000, true],
        ]),
      );
      clock.mockReturnValue(1_750_000_020_000);
      await consultBook(first.key);
      await receiver.synchronizeAll(receiving);

      useReplica(source);
      const localChanged = vi.fn();
      await publisher.synchronizeAll(publishing, { localChanged });
      expect(localChanged).toHaveBeenCalledOnce();
      expect(await consultations()).toEqual(
        expect.arrayContaining([
          [first.key, 1_750_000_020_000, true],
          [second.key, 1_750_000_010_000, true],
        ]),
      );
      expect(fixture.editions()).toHaveLength(2);
    } finally {
      clock.mockRestore();
    }
  });

  it("donne priorité à la suppression reçue sur la progression et les révisions d’une copie hors ligne", async () => {
    const source = new IDBFactory();
    const target = new IDBFactory();
    const fixture = fixtureDrive();
    useReplica(source);
    const writer = fixture.createLibrary();
    const writing = await writer.connect(tokens.primary);
    const manuscriptBook = await importMarkdown(manuscript);
    const old = await saveEdition(manuscriptBook);
    await writer.synchronizeAll(writing);
    const id = fixture.editions()[0]!.id;

    useReplica(target);
    const reader = fixture.createLibrary();
    const reading = await reader.connect(tokens.renewed);
    await reader.synchronizeAll(reading);
    await readChapter(old.key, "Chapitre 35", 100);
    const revision = await replaceEdition(
      old.key,
      await importMarkdown(correctedManuscript),
    );
    expect(await exportPreviousEdition(revision.key)).toBeDefined();
    fixture.addSharedDeletion(manuscriptBook.workId);
    const publications = fixture.counters.publications.slice();
    const localChanged = vi.fn();
    expect(
      (await reader.synchronizeAll(reading, { localChanged })).failure,
    ).toBeUndefined();
    expect(localChanged).toHaveBeenCalledOnce();
    expect(await listBooks()).toEqual([]);
    expect(await readManifest(revision.key)).toBeUndefined();
    expect(await exportPreviousEdition(revision.key)).toBeUndefined();
    expect(await readProgressJournal(revision.key)).toBeUndefined();
    expect(fixture.counters.publications).toEqual(publications);

    useReplica(new IDBFactory());
    const fresh = fixture.createLibrary();
    const account = await fresh.connect(tokens.primary);
    fixture.http.mockClear();
    await expect(fresh.download(account, id)).rejects.toThrow(/supprimé/u);
    await expect(fresh.synchronize(account, old.key)).rejects.toThrow(
      /supprimé/u,
    );
    expect((await fresh.synchronizeAll(account)).failure).toBeUndefined();
    expect(await listBooks()).toEqual([]);
    expect(
      fixture.http.mock.calls.some(
        ([url]) => new URL(String(url)).pathname === `${resourcePath}/${id}`,
      ),
    ).toBe(false);

    useReplica(new IDBFactory());
    const differentAccount = await fresh.connect(tokens.other);
    await saveEdition(manuscriptBook);
    expect(
      (await fresh.synchronizeAll(differentAccount)).failure,
    ).toBeUndefined();
    expect(await listBooks()).toMatchObject([{ key: old.key }]);
  });

  it("refuse de télécharger un ancien ouvrage si le registre des suppressions est illisible", async () => {
    const fixture = fixtureDrive();
    const author = fixture.createLibrary();
    const publishing = await author.connect(tokens.primary);
    const original = await importMarkdown(manuscript);
    await saveEdition(original);
    await author.synchronizeAll(publishing);
    fixture.addSharedDeletion(original.workId);
    fixture.faults.corruptProgress = true;

    useReplica(new IDBFactory());
    const reader = fixture.createLibrary();
    const receiving = await reader.connect(tokens.primary);
    await expect(reader.synchronizeAll(receiving)).rejects.toThrow(
      /empreinte/u,
    );
    expect(await listBooks()).toEqual([]);
    fixture.faults.corruptProgress = false;
    await reader.synchronizeAll(receiving);
    expect(await listBooks()).toEqual([]);
  });

  it("réessaie une suppression en attente après perte de confirmation et ne la republie pas", async () => {
    const source = new IDBFactory();
    const target = new IDBFactory();
    const fixture = fixtureDrive();
    useReplica(source);
    const publisher = fixture.createLibrary();
    const publishing = await publisher.connect(tokens.primary);
    const original = await importMarkdown(manuscript);
    const book = await saveEdition(original);
    await publisher.synchronizeAll(publishing);

    useReplica(target);
    const receiver = fixture.createLibrary();
    const receiving = await receiver.connect(tokens.renewed);
    await receiver.synchronizeAll(receiving);
    expect(await listBooks()).toMatchObject([{ key: book.key }]);

    useReplica(source);
    await deleteBookEverywhere(book.key);
    const deletion = { workId: original.workId, kind: "delete" };
    expect(await listBooks()).toEqual([]);
    expect((await readLibraryChanges()).pending).toEqual([deletion]);
    fixture.faults.loseProgressAcknowledgment = true;
    await expect(publisher.synchronizeAll(publishing)).rejects.toThrow("503");
    expect((await readLibraryChanges()).pending).toEqual([deletion]);
    const restarted = fixture.createLibrary();
    await restarted.synchronizeAll(publishing);
    expect(await readLibraryChanges()).toEqual({
      pending: [],
      records: [deletion],
    });

    useReplica(target);
    await receiver.synchronizeAll(receiving);
    expect(await listBooks()).toEqual([]);
    fixture.http.mockClear();
    await fixture.createLibrary().synchronizeAll(receiving);
    expect(
      fixture.http.mock.calls.filter(([input]) =>
        new URL(String(input)).searchParams.has("alt"),
      ),
    ).toEqual([]);
    expect(fixture.counters.publications).toEqual([
      "resource",
      "edition",
      "progress",
    ]);
  });

  it("réplique un surlignage annoté et sa suppression sans republier l’ouvrage", async () => {
    const source = new IDBFactory();
    const target = new IDBFactory();
    const fixture = fixtureDrive();
    useReplica(source);
    const publisher = fixture.createLibrary();
    const publishing = await publisher.connect(tokens.primary);
    const book = await saveEdition(await importMarkdown(manuscript));
    const { manifest, index } = await indexFor(book.key);
    const section = manifest.sections.find(
      ({ title }) => title === "Chapitre 30",
    )!;
    const fragmentId = section.fragmentIds[0]!;
    await publisher.synchronizeAll(publishing);
    const blockId = index.fragments[fragmentId]![0]!.id;
    const [bookmark] = await saveBookmarkAnnotation(
      book.key,
      {
        editionId: manifest.editionId,
        sectionId: section.id,
        title: section.title,
        excerpt: "Chercher les étoiles à l’est.",
        position: { fragmentId, blockId },
        selection: {
          start: { fragmentId, blockId, offset: 13 },
          end: { fragmentId, blockId, offset: 20 },
          quote: "étoiles",
        },
      },
      { highlighted: true, toReview: true, note: "Vérifier la carte" },
    );
    expect(
      (await readBookmarkSyncState(manifest.workId)).pendingClock,
    ).toBeDefined();
    fixture.faults.loseProgressAcknowledgment = true;
    expect((await publisher.synchronizeAll(publishing)).failure).toBeDefined();
    expect(
      (await readBookmarkSyncState(manifest.workId)).pendingClock,
    ).toBeDefined();
    expect(
      (await publisher.synchronizeAll(publishing)).failure,
    ).toBeUndefined();
    expect(
      (await readBookmarkSyncState(manifest.workId)).pendingClock,
    ).toBeUndefined();

    useReplica(target);
    const receiver = fixture.createLibrary();
    const receiving = await receiver.connect(tokens.primary);
    expect((await receiver.synchronizeAll(receiving)).failure).toBeUndefined();
    expect(await readBookmarks(manifest.workId)).toEqual([bookmark]);
    await removeBookmark(manifest.workId, bookmark!.id);
    expect((await receiver.synchronizeAll(receiving)).failure).toBeUndefined();

    useReplica(source);
    const localChanged = vi.fn();
    expect(
      (await publisher.synchronizeAll(publishing, { localChanged })).failure,
    ).toBeUndefined();
    expect(localChanged).toHaveBeenCalledOnce();
    expect(await readBookmarks(manifest.workId)).toMatchObject([
      { id: bookmark!.id, deleted: true },
    ]);
    expect(
      (await publisher.synchronizeAll(publishing)).failure,
    ).toBeUndefined();
    expect(fixture.counters.publications).toEqual([
      "resource",
      "edition",
      "progress",
      "progress",
    ]);
  });

  it("envoie puis récupère automatiquement un ouvrage et son suivi sans retransmettre son contenu", async () => {
    const source = new IDBFactory();
    const target = new IDBFactory();
    const fixture = fixtureDrive();
    useReplica(source);
    const publisher = fixture.createLibrary();
    const publishing = await publisher.connect(tokens.primary);
    const book = await saveEdition(await importMarkdown(manuscript));
    await readChapter(book.key, "Chapitre 30", 100);
    await publisher.synchronizeAll(publishing);
    expect(fixture.counters.publications).toEqual([
      "resource",
      "edition",
      "progress",
    ]);

    useReplica(target);
    const receiver = fixture.createLibrary();
    const receiving = await receiver.connect(tokens.primary);
    await receiver.synchronizeAll(receiving);
    expect((await listBooks()).map(({ key }) => key)).toEqual([book.key]);
    expect((await readProgress(book.key)).last).toBeDefined();
    await readChapter(book.key, "Chapitre 35", 100);
    await receiver.synchronizeAll(receiving);
    expect(fixture.counters.publications).toEqual([
      "resource",
      "edition",
      "progress",
      "progress",
    ]);

    useReplica(source);
    await publisher.synchronizeAll(publishing);
    const { index, manifest } = await indexFor(book.key);
    const summary = summarizeProgress(index, await readProgress(book.key));
    for (const title of ["Chapitre 30", "Chapitre 35"]) {
      const section = manifest.sections.find(
        (section) => section.title === title,
      )!;
      expect(summary.sections[section.id]?.status).toBe("complete");
    }
  });

  it("ne reliste pas les images et ne reçoit que les nouveaux lots après relance", async () => {
    const fixture = fixtureDrive();
    const publisher = fixture.createLibrary();
    const publishing = await publisher.connect(tokens.primary);
    const book = await saveEdition(await importMarkdown(manuscript));
    expect(
      (await publisher.synchronizeAll(publishing)).failure,
    ).toBeUndefined();

    const { index, manifest } = await indexFor(book.key);
    const fingerprint = await fingerprintProgressIndex(index);
    const scope = createHash("sha256").update(book.key).digest("hex");
    const deviceId = "fixture-reading-device";
    const unitFor = (title: string) => {
      const section = manifest.sections.find((entry) => entry.title === title)!;
      return index.fragments[section.fragmentIds[0]!]![0]!.id;
    };
    const addBatch = (clock: number, unitId: string) =>
      fixture.addObject(
        "progress",
        JSON.stringify({
          schemaVersion: 1,
          editionKey: book.key,
          indexFingerprint: fingerprint,
          deviceId,
          events: [
            {
              kind: "observe",
              clock,
              deviceId,
              samples: [
                {
                  unitId,
                  elapsedMs: READING_TIME_MS,
                  coverage: FULL_COVERAGE,
                },
              ],
            },
          ],
        }),
        scope,
      );
    for (let count = 0; count < 2_000; count++) {
      fixture.addObject("resource", `image synthétique ${count}`);
    }
    for (let clock = 1; clock <= 210; clock++) {
      addBatch(clock, unitFor("Chapitre 30"));
    }

    useReplica(new IDBFactory());
    const receiver = fixture.createLibrary();
    const receiving = await receiver.connect(tokens.primary);
    expect((await receiver.synchronizeAll(receiving)).failure).toBeUndefined();
    expect(
      (await readProgress(book.key)).observations[unitFor("Chapitre 30")],
    ).toMatchObject({ elapsedMs: READING_TIME_MS });

    const restarted = fixture.createLibrary();
    const afterRestart = await restarted.connect(tokens.renewed);
    fixture.counters.progressDownloads = 0;
    fixture.counters.listings.length = 0;
    const localChanged = vi.fn();
    const unchanged = await restarted.synchronizeAll(afterRestart, {
      localChanged,
    });
    expect(fixture.counters.progressDownloads).toBe(0);
    expect(unchanged).toEqual({ changed: false, conflicts: 0 });
    expect(localChanged).not.toHaveBeenCalled();
    expect(fixture.counters.listings).toEqual([
      { resources: 0, total: 100 },
      { resources: 0, total: 100 },
      { resources: 0, total: 11 },
    ]);

    addBatch(211, unitFor("Chapitre 35"));
    fixture.faults.corruptProgress = true;
    const failed = await restarted.synchronizeAll(afterRestart);
    expect(failed.failure).toBeInstanceOf(Error);
    expect(
      (await readProgress(book.key)).observations[unitFor("Chapitre 35")],
    ).toBeUndefined();
    expect(fixture.counters.progressDownloads).toBe(1);

    fixture.faults.corruptProgress = false;
    expect(
      (await restarted.synchronizeAll(afterRestart, { localChanged })).changed,
    ).toBe(true);
    expect(fixture.counters.progressDownloads).toBe(2);
    expect(localChanged).toHaveBeenCalledOnce();
    expect(
      (await readProgress(book.key)).observations[unitFor("Chapitre 35")],
    ).toMatchObject({ elapsedMs: READING_TIME_MS });
    expect(
      (await restarted.synchronizeAll(afterRestart)).failure,
    ).toBeUndefined();
    expect(fixture.counters.progressDownloads).toBe(2);

    await removeLocalEdition(book.key);
    expect(await listBooks()).toEqual([]);
    expect(
      (await restarted.synchronizeAll(afterRestart)).failure,
    ).toBeUndefined();
    expect(fixture.counters.progressDownloads).toBe(2 + 211);
    expect(
      (await readProgress(book.key)).observations[unitFor("Chapitre 35")],
    ).toMatchObject({ elapsedMs: READING_TIME_MS });
  });

  it.each([false, true])(
    "signale le premier ouvrage pendant la récupération du second (image corrompue %s)",
    async (corruptResource) => {
      const fixture = fixtureDrive();
      const publisher = fixture.createLibrary();
      const publishing = await publisher.connect(tokens.primary);
      const plain = "# Plaine\n\nUne nouvelle parcelle.";
      const slow = await saveEdition(
        await importMarkdown(corruptResource ? manuscript : plain),
      );
      await publisher.synchronizeAll(publishing);
      const fast = await saveEdition(
        await importMarkdown(corruptResource ? plain : manuscript),
      );
      await publisher.synchronizeAll(publishing);

      useReplica(new IDBFactory());
      const receiver = fixture.createLibrary();
      const receiving = await receiver.connect(tokens.primary);
      const downloadStarted = transferBarrier();
      const continueDownload = transferBarrier();
      const normalFetch = fixture.http.getMockImplementation()!;
      const blockedId = corruptResource
        ? fixture.resourceIds()[0]!
        : fixture.editions()[0]!.id;
      const blockedPath = `${resourcePath}/${blockedId}`;
      fixture.faults.corruptResource = corruptResource;
      fixture.http.mockImplementation(async (input, init) => {
        const url = new URL(String(input));
        if (url.pathname === blockedPath && url.searchParams.has("alt")) {
          downloadStarted.release();
          await continueDownload.promise;
        }
        return normalFetch(input, init);
      });

      const activity: (boolean | "installed")[] = [];
      const options = {
        localChanged: vi.fn(),
        downloadActivity: (active: boolean) => activity.push(active),
        editionInstalled: () => activity.push("installed"),
      };
      const receivingBooks = receiver.synchronizeAll(receiving, options);
      try {
        await Promise.race([
          downloadStarted.promise,
          receivingBooks.then(() => {
            throw new Error("Le second téléchargement doit rester en cours.");
          }),
        ]);
        expect((await listBooks()).map(({ key }) => key)).toEqual([fast.key]);
        expect([...activity]).toEqual([true, false, "installed", true]);
      } finally {
        continueDownload.release();
        await receivingBooks;
      }

      const result = await receivingBooks;
      expect(Boolean(result.failure)).toBe(corruptResource);
      expect(activity.slice(4)).toEqual(
        corruptResource ? [false] : [false, "installed"],
      );
      expect(Boolean(await readManifest(slow.key))).toBe(!corruptResource);
      expect(options.localChanged).toHaveBeenCalledOnce();
    },
  );

  it("conserve une édition locale malgré un conflit de rendu et récupère les ouvrages indépendants dans les deux sens", async () => {
    const windows = new IDBFactory();
    const android = new IDBFactory();
    const fixture = fixtureDrive();
    const original = await importMarkdown(manuscript);

    useReplica(android);
    const androidLibrary = fixture.createLibrary();
    const androidConnection = await androidLibrary.connect(tokens.primary);
    const androidCopy = await saveEdition(original);
    const sources = await saveEdition(
      await importMarkdown("# Sources fictives\n\nUne liste de sources."),
    );
    await androidLibrary.synchronizeAll(androidConnection);

    useReplica(windows);
    const windowsLibrary = fixture.createLibrary();
    const windowsConnection = await windowsLibrary.connect(tokens.primary);
    const windowsCopy = await saveEdition(rerendered(original));
    const newBook = await saveEdition(
      await importMarkdown("# Fougères\n\nUne fougère pousse près du mur."),
    );
    await consultBook(newBook.key);
    const last = (await readProgress(newBook.key)).last;
    expect(last).toBeDefined();
    expect(windowsCopy.key).toBe(androidCopy.key);
    const result = await windowsLibrary.synchronizeAll(windowsConnection);
    expect(result.failure).toBeInstanceOf(DriveEditionRenderConflict);
    expect(result.failure).toMatchObject({
      message: expect.stringContaining("autre rendu"),
      title: windowsCopy.title,
    });
    const sharedKeys = [windowsCopy.key, sources.key, newBook.key].sort();
    expect((await listBooks()).map(({ key }) => key).sort()).toEqual(
      sharedKeys,
    );

    useReplica(android);
    expect(
      await androidLibrary.synchronizeAll(androidConnection),
    ).toMatchObject({ changed: true });
    expect((await listBooks()).map(({ key }) => key).sort()).toEqual(
      sharedKeys,
    );
    expect((await readProgress(newBook.key)).last).toEqual(last);

    await androidLibrary.synchronizeAll(androidConnection);
    useReplica(windows);
    await windowsLibrary.synchronizeAll(windowsConnection);
    expect((await listBooks()).map(({ key }) => key).sort()).toEqual(
      sharedKeys,
    );
    expect((await readProgress(newBook.key)).last).toEqual(last);
    expect((await readManifest(windowsCopy.key))?.title).toBe(
      windowsCopy.title,
    );
  });

  it("reconnaît la même édition malgré des titres et diagnostics différents", async () => {
    const fixture = fixtureDrive();
    const original = await importMarkdown(manuscript);
    const android = fixture.createLibrary();
    await saveEdition(original);
    await android.synchronizeAll(await android.connect(tokens.primary));

    useReplica(new IDBFactory());
    const windows = fixture.createLibrary();
    const connection = await windows.connect(tokens.primary);
    const local = await saveEdition({
      ...original,
      title: "Autre titre de classement",
      diagnostics: [{ code: "archive", severity: "warning", count: 1 }],
    });
    expect(await windows.synchronizeAll(connection)).toEqual({
      changed: false,
      conflicts: 0,
    });
    expect(fixture.editions()).toHaveLength(1);
    expect(await listBooks()).toEqual([local]);
  });

  it("installe une seule variante de métadonnées et réutilise la preuve lors de l’échange suivant", async () => {
    const fixture = fixtureDrive();
    const original = await importMarkdown(manuscript);
    const publisher = fixture.createLibrary();
    const local = await saveEdition(original);
    await publisher.synchronizeAll(await publisher.connect(tokens.primary));
    fixture.addEditionVariant({
      ...original,
      title: "Variante du titre affiché",
    });

    useReplica(new IDBFactory());
    const client = fixture.createLibrary();
    const connection = await client.connect(tokens.primary);
    expect(await client.synchronizeAll(connection)).toEqual({
      changed: true,
      conflicts: 0,
    });
    expect((await listBooks()).map(({ key }) => key)).toEqual([local.key]);
    expect(fixture.editions()).toHaveLength(2);
    const requests = fixture.counters.editionDownloads;
    expect(await client.synchronizeAll(connection)).toEqual({
      changed: false,
      conflicts: 0,
    });
    expect(fixture.counters.editionDownloads).toBe(requests);

    fixture.addDeclaredPredecessor(fixture.editions()[1]!.id);
    const changedMetadata = await client.synchronizeAll(connection);
    expect(changedMetadata.failure).toMatchObject({
      message: expect.stringContaining("références de révision"),
    });
    expect(fixture.counters.editionDownloads).toBe(requests);
  });

  it("ne déduplique pas des variantes distantes au rendu différent", async () => {
    const fixture = fixtureDrive();
    const original = await importMarkdown(manuscript);
    fixture.addEditionVariant(original);
    fixture.addEditionVariant(rerendered(original));
    const client = fixture.createLibrary();
    const result = await client.synchronizeAll(
      await client.connect(tokens.primary),
    );
    expect(result.conflicts).toBe(1);
    expect(await listBooks()).toHaveLength(0);
    expect(fixture.editions()).toHaveLength(2);
  });

  it("conserve le conflit lorsque les variantes distantes équivalentes diffèrent du rendu local suivi", async () => {
    const fixture = fixtureDrive();
    const localReplica = new IDBFactory();
    useReplica(localReplica);
    const original = await importMarkdown(manuscript);
    const client = fixture.createLibrary();
    const connection = await client.connect(tokens.primary);
    const local = await saveEdition(original);
    await client.synchronizeAll(connection);
    fixture.removeFile(fixture.editions()[0]!.id);
    const different = rerendered(original);
    fixture.addEditionVariant(different);
    fixture.addEditionVariant({
      ...different,
      title: "Variante du titre affiché",
    });

    useReplica(new IDBFactory());
    await saveEdition(different);
    const updated = await replaceEdition(
      local.key,
      await importMarkdown(correctedManuscript),
    );
    const successor = await exportEdition(updated.key);
    fixture.addEditionVariant(
      successor,
      `${successor.title} · édition mise à jour`,
    );

    useReplica(localReplica);
    const result = await client.synchronizeAll(connection);
    expect(result.failure).toBeInstanceOf(DriveEditionRenderConflict);
    expect((await listBooks()).map(({ key }) => key)).toEqual([local.key]);
    expect(encodeEditionPackage(await exportEdition(local.key))).toBe(
      encodeEditionPackage(original),
    );
    expect(fixture.editions()).toHaveLength(3);
  });

  it("retrouve la filiation de deux variantes héritées dont les métadonnées Drive sont absentes", async () => {
    const fixture = fixtureDrive();
    const publisher = fixture.createLibrary();
    const plain = "# Herbier\n\nLa mousse recouvre la pierre.";
    const old = await saveEdition(await importMarkdown(plain));
    await publisher.synchronizeAll(await publisher.connect(tokens.primary));
    const updated = await replaceEdition(
      old.key,
      await importMarkdown(
        `${plain}\n\n## Rivage\n\nLe sentier descend vers l’eau.`,
      ),
    );
    const successor = await exportEdition(updated.key);
    fixture.addEditionVariant(successor);
    fixture.addEditionVariant({
      ...successor,
      title: "Variante du titre affiché",
    });

    useReplica(new IDBFactory());
    const client = fixture.createLibrary();
    const result = await client.synchronizeAll(
      await client.connect(tokens.primary),
    );
    expect(result).toEqual({ changed: true, conflicts: 0 });
    expect((await listBooks()).map(({ key }) => key)).toEqual([updated.key]);
  });

  it.each([false, true])(
    "préserve le local si la comparaison de rendu échoue avant le verdict (suivi existant : %s)",
    async (tracked) => {
      const fixture = fixtureDrive();
      const localReplica = new IDBFactory();
      useReplica(localReplica);
      const plain = "# Herbier\n\nLa mousse recouvre la pierre.";
      const original = await importMarkdown(plain);
      const local = await saveEdition(original);
      const client = fixture.createLibrary();
      const connection = await client.connect(tokens.primary);
      if (tracked) await client.synchronizeAll(connection);
      fixture.addEditionVariant({
        ...original,
        title: "Variante du titre affiché",
      });

      useReplica(new IDBFactory());
      await saveEdition(original);
      const revised = await replaceEdition(
        local.key,
        await importMarkdown(
          `${plain}\n\n## Rivage\n\nLe sentier descend vers l’eau.`,
        ),
      );
      const successor = await exportEdition(revised.key);
      fixture.addEditionVariant(
        successor,
        `${successor.title} · édition mise à jour`,
      );
      const independent = await importMarkdown(
        "# Forêt\n\nLe sous-bois s’épaissit.",
      );
      fixture.addEditionVariant(independent);

      useReplica(localReplica);
      fixture.faults.corruptNextEditionDownload = true;
      const result = await client.synchronizeAll(connection);
      expect(result.failure).toMatchObject({
        message: "L’empreinte du fichier Drive ne correspond pas.",
      });
      expect(await readManifest(local.key)).toBeDefined();
      expect(await readManifest(revised.key)).toBeUndefined();
      expect(await listBooks()).toHaveLength(2);
    },
  );

  it("continue une révision fiable lorsqu’un autre ouvrage identifié échoue au téléchargement", async () => {
    const source = new IDBFactory();
    const target = new IDBFactory();
    const fixture = fixtureDrive();
    const plain = "# Herbier\n\nLa mousse recouvre la pierre.";
    useReplica(source);
    const publisher = fixture.createLibrary();
    const publishing = await publisher.connect(tokens.primary);
    const original = await saveEdition(await importMarkdown(plain));
    await publisher.synchronizeAll(publishing);

    useReplica(target);
    const receiver = fixture.createLibrary();
    const receiving = await receiver.connect(tokens.primary);
    await receiver.synchronizeAll(receiving);

    useReplica(source);
    const withMissingImage = await saveEdition(
      await importMarkdown(manuscript),
    );
    const revised = await replaceEdition(
      original.key,
      await importMarkdown(
        `${plain}\n\n## Rivage\n\nLe sentier descend vers l’eau.`,
      ),
    );
    await publisher.synchronizeAll(publishing);

    useReplica(target);
    fixture.faults.corruptResource = true;
    const result = await receiver.synchronizeAll(receiving);
    expect(result.failure).toBeDefined();
    expect(result.conflicts).toBe(0);
    expect((await listBooks()).map(({ key }) => key)).toEqual([revised.key]);
    expect(await readManifest(withMissingImage.key)).toBeUndefined();
  });

  it("applique une ancienne suppression partagée à la réimportation faite avant le premier échange", async () => {
    const fixture = fixtureDrive();
    const book = await importMarkdown(manuscript);
    fixture.addSharedDeletion(book.workId);
    const library = fixture.createLibrary();
    const connection = await library.connect(tokens.primary);
    const imported = await saveEdition(book);
    expect(await listBooks()).toEqual([imported]);

    await library.synchronizeAll(connection);
    expect(await listBooks()).toHaveLength(0);
    expect(await readLibraryChanges()).toEqual({
      pending: [],
      records: [{ kind: "delete", workId: book.workId }],
    });
    expect(fixture.counters.publications).not.toContain("edition");

    const restored = await writeExplicitImport(
      book,
      (candidate) => saveEdition(candidate),
      new AbortController().signal,
    );
    expect(restored.key).not.toBe(imported.key);
    await library.synchronizeAll(connection);
    useReplica(new IDBFactory());
    const receiver = fixture.createLibrary();
    await receiver.synchronizeAll(await receiver.connect(tokens.primary));
    expect(await listBooks()).toEqual([restored]);
  });

  it("conserve le suivi de l’édition reçue lorsque la lecture du journal échoue", async () => {
    const fixture = fixtureDrive();
    const publisher = fixture.createLibrary();
    const publishing = await publisher.connect(tokens.primary);
    const book = await saveEdition(await importMarkdown(manuscript));
    await readChapter(book.key, "Chapitre 30", 100);
    await publisher.synchronizeAll(publishing);

    fixture.faults.corruptProgress = true;
    useReplica(new IDBFactory());
    const receiver = fixture.createLibrary();
    const receiving = await receiver.connect(tokens.primary);
    const localChanged = vi.fn();
    const result = await receiver.synchronizeAll(receiving, { localChanged });
    expect(result.failure).toBeDefined();
    expect(localChanged).toHaveBeenCalledOnce();
    expect((await listBooks()).map(({ key }) => key)).toEqual([book.key]);
    expect(fixture.removeFile(fixture.editions()[0]!.id)).toBe(true);

    fixture.faults.corruptProgress = false;
    expect((await receiver.synchronizeAll(receiving)).failure).toBeDefined();
    expect((await listBooks()).map(({ key }) => key)).toEqual([book.key]);
    expect(fixture.editions()).toHaveLength(0);
    expect(
      fixture.counters.publications.filter((kind) => kind === "edition"),
    ).toHaveLength(1);
  });

  it("réintègre dans la bibliothèque commune une copie retirée par une ancienne version", async () => {
    const source = new IDBFactory();
    const target = new IDBFactory();
    const fixture = fixtureDrive();
    useReplica(source);
    const publisher = fixture.createLibrary();
    const publishing = await publisher.connect(tokens.primary);
    const original = await importMarkdown(manuscript);
    const book = await saveEdition(original);
    await publisher.synchronizeAll(publishing);

    useReplica(target);
    const receiver = fixture.createLibrary();
    const receiving = await receiver.connect(tokens.primary);
    await receiver.synchronizeAll(receiving);
    await removeLocalEdition(book.key);
    expect(await listBooks()).toHaveLength(0);
    await receiver.synchronizeAll(receiving);
    expect((await listBooks()).map(({ key }) => key)).toEqual([book.key]);

    useReplica(source);
    const revised = await replaceEdition(
      book.key,
      await importMarkdown(correctedManuscript),
    );
    await publisher.synchronizeAll(publishing);
    useReplica(target);
    await receiver.synchronizeAll(receiving);
    expect((await listBooks()).map(({ key }) => key)).toEqual([revised.key]);
    expect(await exportPreviousEdition(revised.key)).toBeDefined();
  });

  it("ne choisit aucune branche de révision divergente en synchronisation automatique", async () => {
    const local = new IDBFactory();
    const fixture = fixtureDrive();
    const library = fixture.createLibrary();
    useReplica(local);
    const connected = await library.connect(tokens.primary);
    const book = await saveEdition(await importMarkdown(manuscript));
    await library.synchronizeAll(connected);
    const first = fixture.editions()[0]!;
    for (const change of [
      correctedManuscript,
      `${manuscript}\n## Autre chapitre\n\nUn ajout distinct.`,
    ]) {
      useReplica(new IDBFactory());
      await library.download(connected, first.id);
      const revision = await replaceEdition(
        book.key,
        await importMarkdown(change),
      );
      await library.synchronize(connected, revision.key);
    }
    const revisions = fixture.editions().filter(({ id }) => id !== first.id);
    for (let unknown = 0; unknown <= revisions.length; unknown++) {
      useReplica(local);
      const result = await library.synchronizeAll(connected);
      expect(result.conflicts).toBeGreaterThan(0);
      expect((await listBooks()).map(({ key }) => key)).toEqual([book.key]);
      const revision = revisions[unknown];
      if (revision) fixture.faults.unknownRevisionIds.add(revision.id);
    }
    fixture.faults.unknownRevisionIds.clear();
    useReplica(new IDBFactory());
    expect((await library.synchronizeAll(connected)).conflicts).toBeGreaterThan(
      0,
    );
    expect(await listBooks()).toHaveLength(0);
  });

  it("conserve la sauvegarde précédente tant que la version exacte n’est pas confirmée", async () => {
    const source = new IDBFactory();
    const target = new IDBFactory();
    const fixture = fixtureDrive();
    useReplica(source);
    const publisher = fixture.createLibrary();
    const publishing = await publisher.connect(tokens.primary);
    const original = await saveEdition(await importMarkdown(manuscript));
    await publisher.synchronizeAll(publishing);

    useReplica(target);
    const receiver = fixture.createLibrary();
    const receiving = await receiver.connect(tokens.primary);
    await receiver.synchronizeAll(receiving);

    useReplica(source);
    const first = await replaceEdition(
      original.key,
      await importMarkdown(correctedManuscript),
    );
    await publisher.synchronizeAll(publishing);
    useReplica(target);
    await receiver.synchronizeAll(receiving);
    expect(await exportPreviousEdition(first.key)).toBeDefined();

    useReplica(source);
    const second = await replaceEdition(
      first.key,
      await importMarkdown(
        `${correctedManuscript}\n\n## Ajout\n\nUn autre chapitre.`,
      ),
    );
    await publisher.synchronizeAll(publishing);

    useReplica(target);
    const { review } = await receiver.synchronizeAll(receiving);
    expect(review).toBeDefined();
    if (!review) throw new Error("Révision en attente absente.");
    expect((await listBooks()).map(({ key }) => key)).toEqual([first.key]);
    expect(
      (
        await receiver.synchronizeAll(receiving, {
          reviewed: { ...review, digest: "différent" },
        })
      ).review,
    ).toEqual(review);
    expect((await listBooks()).map(({ key }) => key)).toEqual([first.key]);
    expect(
      (await receiver.synchronizeAll(receiving, { reviewed: review })).changed,
    ).toBe(true);
    expect((await listBooks()).map(({ key }) => key)).toEqual([second.key]);
    expect(await exportPreviousEdition(second.key)).toBeDefined();
  });

  it.each([
    "actuelles",
    "anciennes sur petit fichier",
    "anciennes sur grand fichier",
  ])(
    "affiche la révision accessible sans doubler les mises à jour (métadonnées %s)",
    async (metadata) => {
      const replicaA = new IDBFactory();
      const replicaB = new IDBFactory();
      const publisher = new IDBFactory();
      const fixture = fixtureDrive();
      const library = fixture.createLibrary();
      const large = metadata === "anciennes sur grand fichier";
      const padding = large
        ? `\n\n## Annexe\n\n${"Constellations du ciel nocturne. ".repeat(700)}`
        : "";
      const original = await importMarkdown(`${manuscript}${padding}`);

      useReplica(publisher);
      const connection = await library.connect(tokens.primary);
      const editionA = await saveEdition(original);
      await library.synchronize(connection, editionA.key);
      const first = fixture.editions()[0]!;

      useReplica(replicaA);
      await library.download(connection, first.id);
      useReplica(publisher);
      const editionB = await replaceEdition(
        editionA.key,
        await importMarkdown(`${correctedManuscript}${padding}`),
      );
      await library.synchronize(connection, editionB.key);
      const second = fixture.editions()[1]!;

      useReplica(replicaB);
      expect(await library.download(connection, second.id)).toBe(editionB.key);
      useReplica(publisher);
      const editionC = await replaceEdition(editionB.key, original);
      expect(editionC.key).not.toBe(editionA.key);
      await library.synchronize(connection, editionC.key);
      const expected = fixture.editions();
      expect(expected).toHaveLength(3);
      const third = expected[2]!;
      const revised = (id: string) => ({
        key: id,
        title: `${title} · édition mise à jour`,
      });
      const legacy = metadata !== "actuelles";
      fixture.faults.legacyRevisionMetadata = legacy;
      fixture.http.mockClear();

      expect((await library.list(connection)).remote).toEqual([
        revised(third.id),
      ]);
      useReplica(new IDBFactory());
      expect((await library.list(connection)).remote).toEqual([
        revised(third.id),
      ]);
      useReplica(replicaA);
      expect((await library.list(connection)).remote).toEqual([
        revised(second.id),
      ]);
      useReplica(replicaB);
      expect((await library.list(connection)).remote).toEqual([
        revised(third.id),
      ]);
      expect(fixture.editions()).toEqual(expected);
      const mediaReads = fixture.http.mock.calls.filter(([input]) =>
        new URL(String(input)).searchParams.has("alt"),
      );
      if (legacy) {
        expect(
          mediaReads.map(([input]) => new URL(String(input)).pathname).sort(),
        ).toEqual([
          `${resourcePath}/${second.id}`,
          `${resourcePath}/${third.id}`,
        ]);
        expect(
          mediaReads.every(
            ([, init]) => new Headers(init?.headers).has("Range") === large,
          ),
        ).toBe(true);
      } else {
        expect(mediaReads).toEqual([]);
      }
    },
  );

  it("conserve deux ouvrages indépendants ayant le même titre", async () => {
    const fixture = fixtureDrive();
    const library = fixture.createLibrary();
    const connection = await library.connect(tokens.primary);
    const entries = [];
    for (const content of [manuscript, correctedManuscript]) {
      entries.push(await saveEdition(await importMarkdown(content, { title })));
    }
    for (const { key } of entries) await library.synchronize(connection, key);
    const files = fixture.editions();
    expect(files).toHaveLength(2);
    const { remote } = await library.list(connection);
    expect(remote).toHaveLength(2);
    expect(remote).toEqual(
      expect.arrayContaining(files.map(({ id }) => ({ key: id, title }))),
    );
  });

  it.each([false, true])(
    "regroupe deux publications de la même source séparées par une édition restée locale (anciens fichiers Drive : %s)",
    async (legacyRevisionMetadata) => {
      const fixture = fixtureDrive();
      const publisher = new IDBFactory();
      const reader = new IDBFactory();
      useReplica(publisher);
      const library = fixture.createLibrary();
      const connection = await library.connect(tokens.primary);
      const original = await importMarkdown(manuscript);
      const corrected = await importMarkdown(correctedManuscript);
      const editionA = await saveEdition(original);
      await library.synchronize(connection, editionA.key);
      const first = fixture.editions()[0]!;

      useReplica(reader);
      await library.download(connection, first.id);
      useReplica(publisher);
      const firstB = await replaceEdition(editionA.key, corrected);
      await library.synchronize(connection, firstB.key);
      const localA = await replaceEdition(firstB.key, original);
      const lastB = await replaceEdition(localA.key, corrected);
      expect(lastB.key).not.toBe(firstB.key);
      await library.synchronize(connection, lastB.key);
      const files = fixture.editions();
      expect(files).toHaveLength(3);
      fixture.faults.legacyRevisionMetadata = legacyRevisionMetadata;

      expect((await library.list(connection)).remote).toEqual([
        { key: files[2]!.id, title: `${title} · édition mise à jour` },
      ]);
      useReplica(new IDBFactory());
      expect((await library.list(connection)).remote).toEqual([
        { key: files[2]!.id, title: `${title} · édition mise à jour` },
      ]);
      useReplica(reader);
      expect((await library.list(connection)).remote).toEqual([
        { key: files[1]!.id, title: `${title} · édition mise à jour` },
      ]);
      expect(fixture.editions()).toEqual(files);
    },
  );

  it("conserve deux révisions divergentes issues du même prédécesseur", async () => {
    const fixture = fixtureDrive();
    const library = fixture.createLibrary();
    const connection = await library.connect(tokens.primary);
    const editionA = await saveEdition(await importMarkdown(manuscript));
    await library.synchronize(connection, editionA.key);
    const first = fixture.editions()[0]!;

    for (const content of [
      correctedManuscript,
      `${manuscript}\n## Chapitre 40\n\nDe nouvelles coordonnées.`,
    ]) {
      useReplica(new IDBFactory());
      await library.download(connection, first.id);
      const revision = await replaceEdition(
        editionA.key,
        await importMarkdown(content),
      );
      await library.synchronize(connection, revision.key);
    }
    const successors = fixture
      .editions()
      .slice(1)
      .map(({ id }) => id);
    expect(successors).toHaveLength(2);
    useReplica(new IDBFactory());
    expect(
      (await library.list(connection)).remote.map(({ key }) => key).sort(),
    ).toEqual(successors.sort());
    await library.download(connection, first.id);
    expect(
      (await library.list(connection)).remote.map(({ key }) => key).sort(),
    ).toEqual(successors);
  });

  it("fusionne deux migrations de la même édition sans recompter les anciennes lectures", async () => {
    const first = new IDBFactory();
    const second = new IDBFactory();
    const fixture = fixtureDrive();
    const corrected = await importMarkdown(correctedManuscript);
    const original = await importMarkdown(manuscript);

    useReplica(first);
    const publisher = fixture.createLibrary();
    const connectionA = await publisher.connect(tokens.primary);
    const { key } = await saveEdition(original);
    const { middleId } = await readChapter(key, "Chapitre 30", 3_000);
    await publisher.synchronize(connectionA, key);
    const oldFile = (await publisher.list(connectionA)).remote[0]!;

    useReplica(second);
    const receiver = fixture.createLibrary();
    const connectionB = await receiver.connect(tokens.primary);
    await expect(receiver.download(connectionB, oldFile.key)).resolves.toBe(
      key,
    );
    expect((await readProgress(key)).observations[middleId]?.elapsedMs).toBe(
      3_000,
    );
    await readChapter(key, "Chapitre 35", 2_000);
    const editionB = await replaceEdition(key, corrected);
    await readChapter(editionB.key, "Chapitre 35", 1_000);

    useReplica(first);
    await readChapter(key, "Chapitre 30", 1_000);
    const editionA = await replaceEdition(key, corrected);
    expect(editionA.key).toBe(editionB.key);
    expect(editionA.key).not.toBe(key);
    await readChapter(editionA.key, "Chapitre 30", 1_000);
    await publisher.synchronize(connectionA, editionA.key);

    useReplica(second);
    await receiver.synchronize(connectionB, editionB.key);
    const merged = await readProgress(editionB.key);
    expect(merged.observations[middleId]).toEqual({
      elapsedMs: 7_000,
      coverage: FULL_COVERAGE,
    });
    expect(await listBooks()).toMatchObject([{ key: editionB.key }]);
    expect(
      (await exportPreviousEdition(editionB.key))?.progress.observations[
        middleId
      ]?.elapsedMs,
    ).toBe(5_000);

    useReplica(first);
    const restarted = fixture.createLibrary();
    const renewed = await restarted.connect(tokens.renewed);
    await restarted.synchronize(renewed, editionA.key, true);
    expect(await readProgress(editionA.key)).toEqual(merged);
    expect(await listBooks()).toMatchObject([{ key: editionA.key }]);
    const archive = await exportPreviousEdition(editionA.key);
    expect(archive?.progress.observations[middleId]?.elapsedMs).toBe(4_000);
    expect(encodeEditionPackage(archive!.book)).toBe(
      encodeEditionPackage(original),
    );
    const publications = [...fixture.counters.publications];
    await restarted.synchronize(renewed, editionA.key, true);
    expect(await readProgress(editionA.key)).toEqual(merged);
    expect(fixture.counters.publications).toEqual(publications);
    expect(publications.filter((kind) => kind === "edition")).toHaveLength(2);
    expect(publications.filter((kind) => kind === "resource")).toHaveLength(1);
    expect((await restarted.list(renewed)).remote).not.toContainEqual(oldFile);

    useReplica(new IDBFactory());
    const archiveReader = fixture.createLibrary();
    const connectionC = await archiveReader.connect(tokens.primary);
    await expect(
      archiveReader.download(connectionC, oldFile.key),
    ).resolves.toBe(key);
    expect((await readProgress(key)).observations[middleId]?.elapsedMs).toBe(
      3_000,
    );
    expect(encodeEditionPackage(await exportEdition(key))).toBe(
      encodeEditionPackage(original),
    );
  });

  it("adopte la révision Drive avec accord, archive la copie locale et attend la prochaine synchronisation pour envoyer son suivi", async () => {
    const publisherDatabase = new IDBFactory();
    const readerDatabase = new IDBFactory();
    const fixture = fixtureDrive();
    const original = await importMarkdown(manuscript);
    const corrected = await importMarkdown(correctedManuscript);

    useReplica(publisherDatabase);
    const publisher = fixture.createLibrary();
    const publisherAccount = await publisher.connect(tokens.primary);
    const { key } = await saveEdition(original);
    const { middleId } = await readChapter(key, "Chapitre 30", 3_000);
    await publisher.synchronize(publisherAccount, key);
    const oldFile = (await publisher.list(publisherAccount)).remote[0]!;
    await readChapter(key, "Chapitre 30", 1_000);
    const revision = await replaceEdition(key, corrected);
    await readChapter(revision.key, "Chapitre 30", 750);
    await publisher.synchronize(publisherAccount, revision.key);
    const newFile = (await publisher.list(publisherAccount)).remote.find(
      (file) => file.key !== oldFile.key,
    )!;

    useReplica(readerDatabase);
    const reader = fixture.createLibrary();
    const readerAccount = await reader.connect(tokens.primary);
    await reader.download(readerAccount, oldFile.key);
    await readChapter(key, "Chapitre 35", 2_000);
    const beforeReplacement = await readProgress(key);
    expect(beforeReplacement.observations[middleId]?.elapsedMs).toBe(5_000);
    const publications = [...fixture.counters.publications];

    await expect(reader.download(readerAccount, newFile.key)).rejects.toThrow();
    const decline = vi.fn(() => false);
    await Promise.allSettled([
      reader.download(readerAccount, newFile.key, decline),
    ]);
    expect(decline).toHaveBeenCalledExactlyOnceWith(title);
    expect(await listBooks()).toMatchObject([{ key }]);
    expect(await readProgress(key)).toEqual(beforeReplacement);

    const accept = vi.fn(() => true);
    fixture.faults.corruptProgress = true;
    await expect(
      reader.download(readerAccount, newFile.key, accept),
    ).rejects.toThrow(/empreinte/u);
    expect(await listBooks()).toMatchObject([{ key }]);
    expect(await readProgress(key)).toEqual(beforeReplacement);
    expect(await exportPreviousEdition(revision.key)).toBeUndefined();
    fixture.faults.corruptProgress = false;

    fixture.faults.unknownProgressUnit = true;
    await expect(
      reader.download(readerAccount, newFile.key, accept),
    ).rejects.toThrow(/référence invalide/u);
    expect(await listBooks()).toMatchObject([{ key }]);
    expect(await readProgress(key)).toEqual(beforeReplacement);
    expect(await exportPreviousEdition(revision.key)).toBeUndefined();
    fixture.faults.unknownProgressUnit = false;

    const startTransfer = transferBarrier();
    const continueTransfer = transferBarrier();
    const normalFetch = fixture.http.getMockImplementation()!;
    let pauseNextDownload = false;
    fixture.http.mockImplementation(async (input, init) => {
      if (pauseNextDownload && new URL(String(input)).searchParams.has("alt")) {
        pauseNextDownload = false;
        startTransfer.release();
        await continueTransfer.promise;
      }
      return normalFetch(input, init);
    });
    accept.mockImplementationOnce(() => {
      pauseNextDownload = true;
      return true;
    });
    const adoption = reader.download(readerAccount, newFile.key, accept);
    try {
      await Promise.race([
        startTransfer.promise,
        adoption.then(() => {
          throw new Error(
            "Le transfert s’est terminé sans passer par la pause.",
          );
        }),
      ]);
      await readChapter(key, "Chapitre 35", 250);
    } finally {
      continueTransfer.release();
    }
    await expect(adoption).resolves.toBe(revision.key);
    expect(await listBooks()).toMatchObject([{ key: revision.key }]);
    expect(await readDriveSelections(primaryAccount)).toEqual([]);
    expect(fixture.counters.publications).toEqual(publications);
    const merged = await readProgress(revision.key);
    expect(merged.observations[middleId]?.elapsedMs).toBe(6_000);
    const previous = await exportPreviousEdition(revision.key);
    expect(previous?.progress).toMatchObject({
      ...beforeReplacement,
      observations: {
        ...beforeReplacement.observations,
        [middleId]: { elapsedMs: 5_250, coverage: FULL_COVERAGE },
      },
    });
    expect(encodeEditionPackage(previous!.book)).toBe(
      encodeEditionPackage(original),
    );
    accept.mockClear();
    await expect(
      reader.download(readerAccount, oldFile.key, accept),
    ).rejects.toThrow();
    expect(accept).not.toHaveBeenCalled();
    expect(await listBooks()).toMatchObject([{ key: revision.key }]);
    expect(await readProgress(revision.key)).toEqual(merged);
    await expect(reader.download(readerAccount, newFile.key)).resolves.toBe(
      revision.key,
    );
    expect(await readProgress(revision.key)).toEqual(merged);
    expect(fixture.counters.publications).toEqual(publications);

    await readChapter(revision.key, "Chapitre 35", 250);
    await reader.synchronize(readerAccount, revision.key);
    useReplica(publisherDatabase);
    const restarted = fixture.createLibrary();
    await restarted.synchronize(
      await restarted.connect(tokens.renewed),
      revision.key,
      true,
    );
    expect(
      (await readProgress(revision.key)).observations[middleId]?.elapsedMs,
    ).toBe(6_250);
    expect((await restarted.list(publisherAccount)).remote).not.toContainEqual(
      oldFile,
    );
  });

  it("renvoie une lecture restaurée même si elle était restée hors ligne", async () => {
    const fixture = fixtureDrive();
    const library = fixture.createLibrary();
    const { key } = await saveEdition(await importMarkdown(manuscript));
    const { middleId } = await readChapter(key, "Chapitre 30", 2000);
    const original = await library.connect(tokens.primary);
    await library.synchronize(original, key);
    await readChapter(key, "Chapitre 35", 1000);
    const backup = await exportBookBackup(key);

    useReplica(new IDBFactory());
    await restoreBookBackup(backup);
    const restored = await library.connect(tokens.primary);
    await library.synchronize(restored, key);
    const remote = (await library.list(restored)).remote[0]!;

    useReplica(new IDBFactory());
    const receiver = await library.connect(tokens.primary);
    await library.download(receiver, remote.key);
    expect((await readProgress(key)).observations[middleId]?.elapsedMs).toBe(
      3000,
    );
  });

  it("retrouve ses lectures Drive après retrait et réinstallation sur le même appareil", async () => {
    const fixture = fixtureDrive();
    const library = fixture.createLibrary();
    const account = await library.connect(tokens.primary);
    const { key } = await saveEdition(await importMarkdown(manuscript));
    const { middleId } = await readChapter(key, "Chapitre 30", 3_500);
    await library.synchronize(account, key);
    const saved = await readProgress(key);
    const device = (await readProgressJournal(key))!.deviceId;
    const remote = (await library.list(account)).remote[0]!;

    await removeLocalEdition(key);
    expect(await listBooks()).toEqual([]);
    expect((await library.list(account)).remote).toEqual([remote]);
    const restoredLibrary = fixture.createLibrary();
    const renewed = await restoredLibrary.connect(tokens.renewed);
    await expect(restoredLibrary.download(renewed, remote.key)).resolves.toBe(
      key,
    );
    expect(await readProgress(key)).toEqual(saved);
    expect((await readProgressJournal(key))?.deviceId).not.toBe(device);

    await readChapter(key, "Chapitre 35", 1_000);
    await restoredLibrary.synchronize(renewed, key);
    const merged = await readProgress(key);
    expect(merged.observations[middleId]?.elapsedMs).toBe(4_500);
    useReplica(new IDBFactory());
    const another = fixture.createLibrary();
    await another.download(await another.connect(tokens.primary), remote.key);
    expect(await readProgress(key)).toEqual(merged);
  });
  it("importe une fois, fusionne les lectures hors ligne et reprend après la perte de l’accusé de transfert", async () => {
    const deviceA = new IDBFactory();
    const deviceB = new IDBFactory();
    const fake = fixtureDrive();

    useReplica(deviceA);
    const libraryA = fake.createLibrary();
    const accountA = await libraryA.connect(tokens.primary);
    expect(await readDriveBinding()).toBeUndefined();
    const original = await importMarkdown(manuscript);
    const { key } = await saveEdition(original);
    await libraryA.synchronize(accountA, key);
    expect(fake.counters.publications).toEqual(["resource", "edition"]);
    expect(await readDriveBinding()).toBe(primaryAccount);

    useReplica(deviceB);
    const libraryB = fake.createLibrary();
    const accountB = await libraryB.connect(tokens.primary);
    const catalog = await libraryB.list(accountB);
    expect(catalog.local).toEqual([]);
    expect(catalog.remote).toEqual([{ key: expect.any(String), title }]);
    expect(await libraryB.download(accountB, catalog.remote[0]!.key)).toBe(key);
    expect(encodeEditionPackage(await exportEdition(key))).toBe(
      encodeEditionPackage(original),
    );
    const restored = await exportEdition(key);
    expect(Array.from(restored.resources[0]!.bytes)).toEqual(
      Array.from(original.resources[0]!.bytes),
    );
    const readingB = await readChapter(key, "Chapitre 35", 1_750);

    useReplica(deviceA);
    const readingA = await readChapter(key, "Chapitre 30", 1_250);
    const beforeFailure = await readProgress(key);
    fake.faults.loseProgressAcknowledgment = true;
    await expect(
      libraryA.synchronize(accountA, key, true),
    ).rejects.toMatchObject({
      status: 503,
    });
    expect(await readProgress(key)).toEqual(beforeFailure);
    expect(await readDriveProgressCursor(primaryAccount, key)).toEqual({
      sentThrough: 0,
      pendingThrough: 2,
    });

    useReplica(deviceB);
    await libraryB.synchronize(accountB, key, true);
    const mergedB = await readProgress(key);
    expect(mergedB.observations[readingB.middleId]).toEqual({
      elapsedMs: 3_000,
      coverage: FULL_COVERAGE,
    });

    useReplica(deviceA);
    const restarted = fake.createLibrary();
    const renewed = await restarted.connect(tokens.renewed);
    await restarted.synchronize(renewed, key, true);
    const mergedA = await readProgress(key);
    expect(mergedA).toEqual(mergedB);
    expect(mergedA.observations[readingA.middleId]?.elapsedMs).toBe(3_000);
    expect([readingA.position, readingB.position]).toContainEqual(mergedA.last);
    const { index, manifest } = await indexFor(key);
    const summarized = summarizeProgress(index, mergedA);
    for (const chapter of ["Chapitre 30", "Chapitre 35"]) {
      const id = manifest.sections.find(
        (section) => section.title === chapter,
      )!.id;
      expect(summarized.sections[id]?.status).toBe("complete");
    }
    expect(await readDriveProgressCursor(primaryAccount, key)).toEqual({
      sentThrough: 2,
    });
    await restarted.synchronize(renewed, key, true);
    useReplica(deviceB);
    await libraryB.synchronize(accountB, key, true);
    expect(await readProgress(key)).toEqual(mergedB);
    expect(fake.counters.publications).toEqual([
      "resource",
      "edition",
      "progress",
      "progress",
    ]);
    expect(fake.counters.reservations).toBe(4);
  });

  it("n’insère pas d’ouvrage partiel quand l’image échoue au contrôle et permet de réessayer", async () => {
    const fake = fixtureDrive();
    const library = fake.createLibrary();
    const account = await library.connect(tokens.primary);
    const { key } = await saveEdition(await importMarkdown(manuscript));
    await library.synchronize(account, key);
    const { remote } = await library.list(account);

    useReplica(new IDBFactory());
    const otherReplica = fake.createLibrary();
    const reader = await otherReplica.connect(tokens.renewed);
    fake.faults.corruptResource = true;
    await expect(otherReplica.download(reader, remote[0]!.key)).rejects.toThrow(
      /empreinte/u,
    );
    expect(await listBooks()).toEqual([]);
    fake.faults.corruptResource = false;
    await expect(otherReplica.download(reader, remote[0]!.key)).resolves.toBe(
      key,
    );
    expect(await listBooks()).toMatchObject([{ key, title }]);
  });

  it("refuse un autre compte sur une bibliothèque liée avant toute lecture de son catalogue", async () => {
    const fake = fixtureDrive();
    const library = fake.createLibrary();
    const primary = await library.connect(tokens.primary);
    const entry = await saveEdition(await importMarkdown(manuscript));
    await library.synchronize(primary, entry.key);
    const requestCount = fake.http.mock.calls.length;

    await expect(library.connect(tokens.other)).rejects.toThrow(
      /autre compte/u,
    );
    expect(fake.http.mock.calls.length).toBe(requestCount + 1);
    expect(String(fake.http.mock.calls.at(-1)?.[0])).toContain(
      "/drive/v3/about",
    );
    expect(await listBooks()).toEqual([entry]);
    expect(await readDriveBinding()).toBe(primaryAccount);
  });

  it("réévalue l’association avant le listing d’un onglet connecté plus tôt", async () => {
    const fake = fixtureDrive();
    const firstTab = fake.createLibrary();
    const secondTab = fake.createLibrary();
    const staleAccount = await secondTab.connect(tokens.other);
    const primary = await firstTab.connect(tokens.primary);
    const entry = await saveEdition(await importMarkdown(manuscript));
    await firstTab.synchronize(primary, entry.key);
    const requestCount = fake.http.mock.calls.length;

    await expect(secondTab.list(staleAccount)).rejects.toThrow(/autre compte/u);
    expect(fake.http.mock.calls).toHaveLength(requestCount);
    expect(await readDriveBinding()).toBe(primaryAccount);
  });
});

function addTabBatch(
  fixture: ReturnType<typeof fixtureDrive>,
  workId: string,
  stamp: string,
  at?: number,
) {
  const tabScope = createHash("sha256")
    .update(JSON.stringify(["reading-tabs", 1]))
    .digest("hex");
  fixture.addObject(
    "progress",
    JSON.stringify({
      schemaVersion: 1,
      records: [
        {
          kind: "open",
          workId,
          opening: stamp,
          rank: stamp,
          revision: stamp,
          at,
        },
      ],
    }),
    tabScope,
  );
}
