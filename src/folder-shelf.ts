import {
  folderContents,
  folderPath,
  maxFolderName,
  subtreeFolderIds,
  type FolderIntent,
  type LibraryFolder,
  type LibraryFolders,
} from "./domain/library-folders";
import { setStatusMessage } from "./status-message";
import {
  changeLibraryFolders,
  readLibraryFolders,
  type CatalogEntry,
} from "./storage";

export interface FolderControls {
  create: HTMLButtonElement;
  path: HTMLElement;
  dialog: HTMLDialogElement;
}

export interface FolderShelfView {
  atRoot: boolean;
  rows: HTMLLIElement[];
  books: CatalogEntry[];
}

type FolderDialog =
  | { kind: "create"; parent: string | null }
  | { kind: "rename" | "move-folder" | "remove-folder"; folder: LibraryFolder }
  | { kind: "place"; workId: string; title: string };

export function mountFolderShelf(
  { create, path, dialog }: FolderControls,
  refresh: () => void,
  changed: () => void,
) {
  const form = dialog.querySelector<HTMLFormElement>("form")!;
  const title = dialog.querySelector<HTMLElement>("h2")!;
  const name = dialog.querySelector<HTMLInputElement>("input")!;
  const destination = dialog.querySelector<HTMLSelectElement>("select")!;
  const explanation = dialog.querySelector<HTMLElement>("#folder-impact")!;
  const error = dialog.querySelector<HTMLElement>("#folder-error")!;
  const confirm = dialog.querySelector<HTMLButtonElement>('[value="confirm"]')!;
  const transfer = dialog.querySelector<HTMLButtonElement>('[value="root"]')!;
  const remove = dialog.querySelector<HTMLButtonElement>('[value="delete"]')!;
  const cancel = dialog.querySelector<HTMLButtonElement>('[value="cancel"]')!;
  let state: LibraryFolders | undefined;
  let current: string | null = null;
  let action: FolderDialog | undefined;
  let expectedContents: string | undefined;
  let writing: Promise<void> | undefined;
  let focusAfterRender: string | null | undefined;

  function navigate(folderId: string | null) {
    current = folderId;
    focusAfterRender = folderId;
    refresh();
  }

  function show(next: FolderDialog) {
    if (!state || dialog.open || create.disabled) return;
    action = next;
    expectedContents = undefined;
    const removing = next.kind === "remove-folder";
    const naming = next.kind === "create" || next.kind === "rename";
    name.parentElement!.hidden = !naming;
    name.maxLength = maxFolderName;
    name.required = naming;
    name.value = next.kind === "rename" ? next.folder.name : "";
    destination.parentElement!.hidden = naming || removing;
    explanation.hidden = !removing;
    confirm.hidden = removing;
    confirm.disabled = removing;
    transfer.hidden = !removing;
    remove.hidden = !removing;
    setStatusMessage(error, "");
    configure(next);

    dialog.showModal();
    if (naming) {
      name.focus();
      name.select();
    } else if (!removing) destination.focus();
  }

  function configure(next: FolderDialog) {
    switch (next.kind) {
      case "create":
        title.textContent = "Créer un dossier";
        confirm.textContent = "Créer";
        break;
      case "rename":
        title.textContent = `Renommer « ${next.folder.name} »`;
        confirm.textContent = "Enregistrer";
        break;
      case "move-folder":
        title.textContent = `Déplacer « ${next.folder.name} »`;
        confirm.textContent = "Déplacer";
        populateDestinations(
          next.folder.parent,
          subtreeFolderIds(state!.folders, next.folder.id),
        );
        break;
      case "place":
        title.textContent = `Déplacer « ${next.title} »`;
        confirm.textContent = "Déplacer";
        populateDestinations(state!.placements.get(next.workId) ?? null);
        break;
      case "remove-folder":
        confirmRemoval(next.folder);
        break;
    }
  }

  function confirmRemoval(folder: LibraryFolder) {
    title.textContent = `Supprimer « ${folder.name} » ?`;
    const { workIds, signature } = folderContents(state!, folder.id);
    const books = workIds.length;
    expectedContents = signature;
    explanation.textContent =
      books === 0
        ? "Ce dossier et ses sous-dossiers seront supprimés sur les appareils synchronisés."
        : `${books === 1 ? "Un ouvrage est rangé" : `${books} ouvrages sont rangés`} dans ce dossier ou ses sous-dossiers. La suppression s’applique aux appareils synchronisés. Le transfert conserve la progression et les signets.`;
    transfer.hidden = books === 0;
    remove.textContent =
      books === 0
        ? "Supprimer le dossier"
        : "Supprimer le dossier et ses ouvrages";
  }

  function populateDestinations(
    currentFolder: string | null,
    excluded = new Set<string>(),
  ) {
    const folders = state!.folders;
    const choices = [...folders.values()]
      .filter(({ id }) => !excluded.has(id))
      .map(({ id }) => ({
        id,
        label: folderPath(folders, id)
          .map(({ name }) => name)
          .join(" / "),
      }))
      .sort((left, right) => left.label.localeCompare(right.label, "fr"));
    destination.replaceChildren(new Option("Racine de la bibliothèque", ""));
    for (const { id, label } of choices) destination.add(new Option(label, id));
    destination.value = currentFolder ?? "";
  }

  function intent(value: string): FolderIntent | undefined {
    if (!action) return;
    const parent = destination.value || null;
    if (action.kind === "create") return { ...action, name: name.value };
    if (action.kind === "place")
      return { kind: "place", workId: action.workId, parent };
    const folderId = action.folder.id;
    if (action.kind === "rename")
      return { kind: "rename", folderId, name: name.value };
    if (action.kind === "move-folder")
      return { kind: "move-folder", folderId, parent };
    if (value === "root" || value === "delete")
      return {
        kind: "remove-folder",
        folderId,
        mode: value,
        ...(expectedContents === undefined ? {} : { expectedContents }),
      };
    return undefined;
  }

  form.addEventListener("submit", (event) => {
    const button = event.submitter as HTMLButtonElement | null;
    const change = intent(button?.value ?? "");
    event.preventDefault();
    if (!change || writing) return;
    const buttons = Array.from(form.querySelectorAll("button"));
    buttons.forEach((element) => {
      element.disabled = true;
    });
    writing = changeLibraryFolders(change)
      .then(
        () => {
          dialog.close();
          changed();
        },
        (failure: unknown) => {
          setStatusMessage(
            error,
            failure instanceof Error
              ? failure.message
              : "Impossible d’enregistrer le classement.",
            true,
          );
        },
      )
      .finally(() => {
        writing = undefined;
        buttons.forEach((element) => {
          element.disabled = false;
        });
        confirm.disabled = confirm.hidden === true;
      });
  });
  dialog.addEventListener("cancel", (event) => {
    if (writing) event.preventDefault();
  });
  cancel.addEventListener("click", () => dialog.close());
  create.addEventListener("click", () =>
    show({ kind: "create", parent: current }),
  );

  function row(folder: LibraryFolder) {
    const item = document.createElement("li");
    const entry = document.createElement("div");
    entry.className = "catalog-entry";
    const open = document.createElement("button");
    open.type = "button";
    open.className = "catalog-folder";
    const icon = document.createElement("span");
    icon.className = "folder-icon";
    icon.setAttribute("aria-hidden", "true");
    open.append(icon, document.createTextNode(folder.name));
    open.setAttribute("aria-label", `Ouvrir le dossier ${folder.name}`);
    open.addEventListener("click", () => navigate(folder.id));
    entry.append(open);

    const menu = document.createElement("details");
    menu.className = "catalog-actions";
    menu.setAttribute("name", "catalog-book-actions");
    const toggle = document.createElement("summary");
    toggle.textContent = "⋯";
    toggle.setAttribute("aria-label", `Actions du dossier ${folder.name}`);
    const actions = document.createElement("div");
    actions.className = "catalog-menu";
    for (const [kind, label] of [
      ["rename", "Renommer le dossier"],
      ["move-folder", "Déplacer le dossier"],
      ["remove-folder", "Supprimer le dossier"],
    ] as const) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      if (kind === "remove-folder") button.dataset.bookAction = "remove";
      button.addEventListener("click", () => {
        menu.open = false;
        toggle.focus();
        show({ kind, folder });
      });
      actions.append(button);
    }
    menu.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || !menu.open) return;
      menu.open = false;
      toggle.focus();
    });
    menu.addEventListener("focusout", ({ relatedTarget }) => {
      if (relatedTarget instanceof Node && !menu.contains(relatedTarget))
        menu.open = false;
    });
    menu.append(toggle, actions);
    item.append(entry, menu);
    return item;
  }

  function renderPath(snapshot: LibraryFolders) {
    const trail = folderPath(snapshot.folders, current);
    path.hidden = current === null;
    path.replaceChildren();
    const crumbs = [{ id: null, name: "Bibliothèque" }, ...trail];
    for (const { id, name: label } of crumbs) {
      const active = current === id;
      const crumb = document.createElement(active ? "span" : "button");
      if (id !== null) {
        const separator = document.createElement("span");
        separator.className = "folder-path-separator";
        separator.setAttribute("aria-hidden", "true");
        separator.textContent = "›";
        crumb.append(separator);
      }
      const text = document.createElement("span");
      text.textContent = label;
      crumb.append(text);
      if (active) crumb.setAttribute("aria-current", "location");
      else {
        (crumb as HTMLButtonElement).type = "button";
        crumb.addEventListener("click", () => navigate(id));
      }
      path.append(crumb);
    }
    if (focusAfterRender !== undefined) {
      focusAfterRender = undefined;
      if (current === null) create.focus({ preventScroll: true });
      else path.focus({ preventScroll: true });
    }
  }

  return {
    read: readLibraryFolders,
    async prepareUpdate() {
      create.disabled = true;
      await writing;
      if (dialog.open) dialog.close();
    },
    resumeAfterUpdate() {
      create.disabled = false;
    },
    moveBook({ key, title }: CatalogEntry) {
      const [workId] = JSON.parse(key) as [string];
      show({ kind: "place", workId, title });
    },
    render(
      snapshot: LibraryFolders,
      entries: readonly CatalogEntry[],
    ): FolderShelfView {
      state = snapshot;
      if (current !== null && !state.folders.has(current)) current = null;
      renderPath(snapshot);
      const folders = [...state.folders.values()]
        .filter(({ parent }) => parent === current)
        .sort((a, b) => a.name.localeCompare(b.name, "fr"));
      const books = entries.filter(({ key }) => {
        const [id] = JSON.parse(key) as [string];
        return (snapshot.placements.get(id) ?? null) === current;
      });
      const rows = folders.map(row);
      if (current !== null && !rows.length && !books.length) {
        const emptyFolder = document.createElement("li");
        emptyFolder.textContent = "Ce dossier est vide.";
        emptyFolder.className = "catalog-folder-empty";
        rows.push(emptyFolder);
      }
      return {
        atRoot: current === null,
        rows,
        books,
      };
    },
  };
}
