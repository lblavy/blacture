import { describe, expect, it } from "vitest";
import {
  folderContents,
  folderEventFor,
  isFolderEvent,
  projectLibraryFolders,
} from "../src/domain/library-folders";

const shelf = { id: "shelf", name: "Classiques" };
const child = { id: "child", name: "Philosophie" };
const setup = [
  { id: "1", at: 1, kind: "folder", path: [shelf, child] },
  { id: "2", at: 2, kind: "place", workId: "book", path: [shelf, child] },
  { id: "3", at: 3, kind: "place", workId: "other", path: [shelf] },
] as const;
const remove = {
  id: "4",
  at: 4,
  kind: "remove-folder",
  folderId: shelf.id,
  mode: "delete",
  folderIds: [shelf.id, child.id],
  workIds: ["book", "other"],
} as const;
const move = {
  id: "5",
  at: 5,
  kind: "place",
  workId: "book",
  path: [],
} as const;

describe("library folders", () => {
  it.each([
    [remove, move],
    [move, remove],
  ])("honours the newer move in either arrival order", (...events) => {
    const { folders, placements, hidden } = projectLibraryFolders([
      ...setup,
      ...events,
    ]);
    expect(folders.size).toBe(0);
    expect(placements.get("book")).toBeNull();
    expect([...hidden]).toEqual(["other"]);
  });

  it("recreates a destination path removed by an older action", () => {
    const projection = projectLibraryFolders([
      ...setup,
      remove,
      { ...move, path: [shelf, child] },
    ]);
    expect(projection.folders.get(child.id)).toEqual({
      ...child,
      parent: shelf.id,
    });
    expect(projection.placements.get("book")).toBe(child.id);
    expect([...projection.hidden]).toEqual(["other"]);
  });

  it("retains all the nested books when removing the folder with transfer", () => {
    const projection = projectLibraryFolders([
      ...setup,
      { ...remove, mode: "root" },
    ]);
    expect([...projection.placements]).toEqual([
      ["book", null],
      ["other", null],
    ]);
    expect(projection.hidden.size).toBe(0);
    expect(projection.folders.size).toBe(0);
  });

  it("includes a book that entered the folder before a recursive deletion", () => {
    const projection = projectLibraryFolders([
      ...setup,
      { ...move, at: 3, workId: "incoming", path: [shelf, child] },
      remove,
    ]);
    expect(projection.hidden).toEqual(new Set(["book", "other", "incoming"]));
  });

  it("guards against cycles even when concurrent folder moves were each legal offline", () => {
    const first = { id: "first", name: "Première" };
    const second = { id: "second", name: "Deuxième" };
    const projection = projectLibraryFolders([
      { id: "1", at: 1, kind: "folder", path: [first] },
      { id: "2", at: 2, kind: "folder", path: [second] },
      { id: "3", at: 3, kind: "folder", path: [second, first] },
      { id: "4", at: 3, kind: "folder", path: [first, second] },
    ]);
    expect(projection.folders.get(first.id)?.parent).toBe(second.id);
    expect(projection.folders.get(second.id)?.parent).toBeNull();
  });

  it("keeps all descendants within the syncable depth when moving a folder", () => {
    const source = Array.from({ length: 17 }, (_, index) => ({
      id: `source-${index}`,
      name: `Source ${index}`,
    }));
    const destination = Array.from({ length: 16 }, (_, index) => ({
      id: `destination-${index}`,
      name: `Destination ${index}`,
    }));
    const state = projectLibraryFolders([
      { kind: "folder", id: "source", at: 1, path: source },
      { kind: "folder", id: "destination", at: 2, path: destination },
    ]);
    expect(() =>
      folderEventFor(
        state,
        {
          kind: "move-folder",
          folderId: source[0]!.id,
          parent: destination.at(-1)!.id,
        },
        { id: "move", at: 3 },
      ),
    ).toThrow("trop profondément imbriqué");
    const fits = folderEventFor(
      state,
      {
        kind: "move-folder",
        folderId: source[0]!.id,
        parent: destination.at(-2)!.id,
      },
      { id: "move", at: 3 },
    );
    expect(isFolderEvent(fits)).toBe(true);
  });

  it("preserves a subtree when concurrent moves would exceed the syncable depth", () => {
    const source = Array.from({ length: 17 }, (_, index) => ({
      id: `source-${index}`,
      name: `Source ${index}`,
    }));
    const destination = Array.from({ length: 16 }, (_, index) => ({
      id: `destination-${index}`,
      name: `Destination ${index}`,
    }));
    const events = [
      { kind: "folder", id: "source", at: 1, path: source },
      { kind: "folder", id: "destination", at: 2, path: destination },
      { kind: "folder", id: "move", at: 3, path: [...destination, source[0]!] },
    ] as const;
    expect(events.every(isFolderEvent)).toBe(true);
    const projection = projectLibraryFolders(events);
    expect(projection.folders.get(source[0]!.id)?.parent).toBeNull();
    const place = folderEventFor(
      projection,
      {
        kind: "place",
        workId: "book",
        parent: source.at(-1)!.id,
      },
      { id: "place", at: 4 },
    );
    expect(isFolderEvent(place)).toBe(true);
  });

  it("rechecks the recursive selection at confirmation time", () => {
    const before = projectLibraryFolders(setup);
    const after = projectLibraryFolders([...setup, move]);
    const action = {
      kind: "remove-folder",
      folderId: shelf.id,
      mode: "delete",
      expectedContents: folderContents(before, shelf.id).signature,
    } as const;
    expect(() => folderEventFor(after, action, { id: "6", at: 6 })).toThrow(
      "Le contenu du dossier a changé",
    );
  });

  it.each([
    null,
    { ...remove, workIds: ["same", "same"] },
    { ...move, path: [shelf, shelf] },
    { ...move, path: [{ ...shelf, name: " " }] },
    { ...move, at: Number.MAX_SAFE_INTEGER },
  ])("rejects malformed or out-of-range remote data", (event) => {
    expect(isFolderEvent(event)).toBe(false);
  });
});
