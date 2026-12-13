export interface FolderName {
  id: string;
  name: string;
}

export interface LibraryFolder extends FolderName {
  parent: string | null;
}

export type FolderRemoval = "root" | "delete";

type FolderChange =
  | { kind: "folder"; path: readonly FolderName[] }
  | { kind: "place"; workId: string; path: readonly FolderName[] }
  | {
      kind: "remove-folder";
      folderId: string;
      mode: FolderRemoval;
      folderIds: readonly string[];
      workIds: readonly string[];
    };

export type FolderEvent = FolderChange & { id: string; at: number };

export type FolderIntent =
  | { kind: "create"; parent: string | null; name: string }
  | { kind: "rename"; folderId: string; name: string }
  | { kind: "move-folder"; folderId: string; parent: string | null }
  | { kind: "place"; workId: string; parent: string | null }
  | {
      kind: "remove-folder";
      folderId: string;
      mode: FolderRemoval;
      expectedContents?: string;
    };

export interface LibraryFolders {
  folders: Map<string, LibraryFolder>;
  placements: Map<string, string | null>;
  hidden: Set<string>;
}

export const maxFolderName = 120;
export const maxFolderDepth = 32;

export function folderPath(
  folders: ReadonlyMap<string, LibraryFolder>,
  id: string | null,
): LibraryFolder[] {
  const path: LibraryFolder[] = [];
  while (id !== null) {
    const folder = folders.get(id);
    if (!folder) break;
    path.unshift(folder);
    id = folder.parent;
  }
  return path;
}

export function mergeFolderEvents(
  old: readonly FolderEvent[],
  incoming: readonly FolderEvent[],
): FolderEvent[] {
  const byId = new Map(old.map((event) => [event.id, event]));
  for (const event of incoming)
    if (!byId.has(event.id)) byId.set(event.id, event);
  return [...byId.values()].sort(
    (a, b) => a.at - b.at || (a.id < b.id ? -1 : 1),
  );
}

function isWithin(
  folders: ReadonlyMap<string, LibraryFolder>,
  id: string | null,
  ancestor: string,
) {
  return folderPath(folders, id).some((folder) => folder.id === ancestor);
}

export function subtreeFolderIds(
  folders: ReadonlyMap<string, LibraryFolder>,
  ancestor: string,
): Set<string> {
  return new Set(
    [...folders.keys()].filter((id) => isWithin(folders, id, ancestor)),
  );
}

function subtreeHeight(
  folders: ReadonlyMap<string, LibraryFolder>,
  id: string,
) {
  let height = 1;
  if (!folders.has(id)) return height;
  for (const candidate of folders.keys()) {
    const path = folderPath(folders, candidate);
    const index = path.findIndex((folder) => folder.id === id);
    if (index >= 0) height = Math.max(height, path.length - index);
  }
  return height;
}

export function folderContents(state: LibraryFolders, id: string) {
  const subtree = subtreeFolderIds(state.folders, id);
  const folderIds = [...subtree].sort();
  const workIds = [...state.placements]
    .flatMap(([workId, folder]) =>
      folder !== null && subtree.has(folder) ? [workId] : [],
    )
    .sort();
  return {
    folderIds,
    workIds,
    signature: JSON.stringify([folderIds, workIds]),
  };
}

export function projectLibraryFolders(
  events: readonly FolderEvent[],
): LibraryFolders {
  const folders = new Map<string, LibraryFolder>();
  const placements = new Map<string, string | null>();
  const hidden = new Set<string>();

  function ensurePath(path: readonly FolderName[], updateLast: boolean) {
    let parent: string | null = null;
    for (const [index, folder] of path.entries()) {
      const previous = folders.get(folder.id);
      if (!previous) {
        // A concurrent move can make the recorded parent too deep.
        const ancestors = folderPath(folders, parent);
        const eligibleParent = ancestors.slice(0, maxFolderDepth - 1).at(-1);
        folders.set(folder.id, {
          ...folder,
          parent: eligibleParent?.id ?? null,
        });
      } else if (updateLast && index === path.length - 1) {
        const canMove =
          parent === previous.parent ||
          (!isWithin(folders, parent, folder.id) &&
            folderPath(folders, parent).length +
              subtreeHeight(folders, folder.id) <=
              maxFolderDepth);
        if (canMove) folders.set(folder.id, { ...folder, parent });
      }
      parent = folder.id;
    }
    return parent;
  }

  function removeFolder(
    event: Extract<FolderEvent, { kind: "remove-folder" }>,
  ) {
    // Include both the selection explicitly confirmed and earlier moves into it.
    const declared = new Set([event.folderId, ...event.folderIds]);
    const removed = new Set(
      [...folders.keys()].filter((id) =>
        folderPath(folders, id).some((folder) => declared.has(folder.id)),
      ),
    );
    for (const id of removed) folders.delete(id);
    const workIds = new Set(event.workIds);
    for (const [workId, folder] of placements) {
      if (folder !== null && removed.has(folder)) workIds.add(workId);
    }
    for (const workId of workIds) {
      placements.set(workId, null);
      if (event.mode === "delete") hidden.add(workId);
      else hidden.delete(workId);
    }
  }

  for (const event of mergeFolderEvents([], events)) {
    switch (event.kind) {
      case "folder":
        ensurePath(event.path, true);
        break;
      case "place":
        placements.set(event.workId, ensurePath(event.path, false));
        hidden.delete(event.workId);
        break;
      case "remove-folder":
        removeFolder(event);
        break;
    }
  }
  return { folders, placements, hidden };
}

export function folderEventFor(
  state: LibraryFolders,
  intent: FolderIntent,
  stamp: Pick<FolderEvent, "at" | "id">,
): FolderEvent {
  function target(id: string | null) {
    if (id !== null && !state.folders.has(id))
      throw new Error("Ce dossier n’existe plus.");
    return folderPath(state.folders, id).map(({ id, name }) => ({ id, name }));
  }

  switch (intent.kind) {
    case "place":
      return {
        ...stamp,
        kind: "place",
        workId: intent.workId,
        path: target(intent.parent),
      };
    case "remove-folder": {
      target(intent.folderId);
      const { folderId, mode, expectedContents } = intent;
      const { signature, folderIds, workIds } = folderContents(state, folderId);
      if (expectedContents !== undefined && signature !== expectedContents)
        throw new Error(
          "Le contenu du dossier a changé. Rouvrez la confirmation.",
        );
      return {
        ...stamp,
        kind: "remove-folder",
        folderId,
        mode,
        folderIds,
        workIds,
      };
    }
    case "create":
      return writeFolder(target(intent.parent), stamp.id, intent.name);
    case "rename": {
      const folder = target(intent.folderId);
      return writeFolder(folder.slice(0, -1), intent.folderId, intent.name);
    }
    case "move-folder": {
      const folder = target(intent.folderId).at(-1)!;
      return writeFolder(target(intent.parent), folder.id, folder.name);
    }
  }

  function writeFolder(
    path: FolderName[],
    id: string,
    value: string,
  ): FolderEvent {
    const name = value.trim();
    if (!name || name.length > maxFolderName)
      throw new Error("Renseignez un nom de dossier valide.");
    if (path.some((folder) => folder.id === id))
      throw new Error(
        "Impossible de déplacer un dossier dans sa propre arborescence.",
      );
    if (path.length + subtreeHeight(state.folders, id) > maxFolderDepth)
      throw new Error("Ce dossier est trop profondément imbriqué.");
    return { ...stamp, kind: "folder", path: [...path, { id, name }] };
  }
}

export function isFolderEvent(value: unknown): value is FolderEvent {
  if (!value || typeof value !== "object") return false;
  const event = value as Record<string, unknown>;
  if (!identifier(event.id) || !isEventTime(event.at)) return false;
  if (event.kind === "remove-folder") return isFolderRemoval(event);
  if (!isWirePath(event.path)) return false;
  if (event.kind === "place") return identifier(event.workId);
  return event.kind === "folder" && event.path.length > 0;
}

function isFolderRemoval(event: Record<string, unknown>) {
  return (
    identifier(event.folderId) &&
    (event.mode === "root" || event.mode === "delete") &&
    isIdList(event.folderIds) &&
    isIdList(event.workIds)
  );
}

function isIdList(value: unknown) {
  return (
    Array.isArray(value) &&
    value.every(identifier) &&
    new Set(value).size === value.length
  );
}

function isEventTime(value: unknown) {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value > 0 &&
    value <= Date.now() + 24 * 60 * 60 * 1000
  );
}

function isWirePath(path: unknown): path is FolderName[] {
  if (!Array.isArray(path) || path.length > maxFolderDepth) return false;
  const seen = new Set<string>();
  for (const part of path) {
    if (
      !part ||
      !identifier(part.id) ||
      seen.has(part.id) ||
      typeof part.name !== "string" ||
      !part.name.trim() ||
      part.name.length > maxFolderName
    )
      return false;
    seen.add(part.id);
  }
  return true;
}

function identifier(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 2048;
}
