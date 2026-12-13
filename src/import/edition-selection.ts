import type { CatalogEntry } from "../storage";
import { matchesBook } from "../storage";
import type { ImportedBook } from "./types";

export type EditionChoice =
  | { kind: "replace"; target: CatalogEntry }
  | { kind: "copy" }
  | { kind: "cancel" };

function normalizedTitle(title: string) {
  return title.normalize("NFC").trim().replace(/\s+/gu, " ").toLowerCase();
}

function identities(entry: CatalogEntry) {
  return JSON.parse(entry.key) as [workId: string, editionId: string];
}

function matchingSource(entry: CatalogEntry, book: ImportedBook) {
  const [, editionId] = identities(entry);
  return (
    (entry.sourceEditionId ?? editionId) ===
    (book.sourceEditionId ?? book.editionId)
  );
}

export function exactEdition(
  entries: readonly CatalogEntry[],
  book: ImportedBook,
  archive: boolean,
) {
  const key = JSON.stringify([book.workId, book.editionId]);
  const exact = entries.find((entry) => entry.key === key);
  if (exact) return exact;
  const matching = entries.filter((entry) => matchingSource(entry, book));
  const sameWork = matching.find(
    (entry) => identities(entry)[0] === book.workId,
  );
  if (sameWork || archive) return sameWork;
  return matching.length === 1 ? matching[0] : undefined;
}

export function likelyEditions(
  entries: readonly CatalogEntry[],
  book: ImportedBook,
  libraryArchive = false,
) {
  const sameWork = entries.filter(
    (entry) => identities(entry)[0] === book.workId,
  );
  if (sameWork.length) return sameWork;
  if (libraryArchive)
    return entries.filter((entry) => matchesBook(entry, book, true));
  const title = normalizedTitle(book.title);
  return entries.filter((entry) => normalizedTitle(entry.title) === title);
}

export function independentCopy(
  book: ImportedBook,
  entries: readonly CatalogEntry[],
) {
  const used = new Set(entries.map(({ title }) => normalizedTitle(title)));
  let title = book.title;
  for (let count = 1; used.has(normalizedTitle(title)); count++) {
    title = `${book.title} (copie${count === 1 ? "" : ` ${count}`})`;
  }
  const copy = { ...book, title, workId: `copy-${crypto.randomUUID()}` };
  delete copy.sourceEditionId;
  delete copy.replacesEditionId;
  return copy;
}

export function chooseEdition(
  dialog: HTMLDialogElement,
  book: ImportedBook,
  candidates: readonly CatalogEntry[],
  signal: AbortSignal,
  cancelLabel = "Annuler",
) {
  signal.throwIfAborted();
  const select = dialog.querySelector<HTMLSelectElement>(
    "#import-choice-target",
  )!;
  const source = dialog.querySelector<HTMLElement>("#import-choice-source")!;
  const previous = dialog.querySelector<HTMLElement>(
    "#import-choice-previous",
  )!;
  const submit = dialog.querySelector<HTMLButtonElement>('[value="replace"]')!;
  const cancel = dialog.querySelector<HTMLButtonElement>('[value="cancel"]')!;
  cancel.textContent = cancelLabel;
  source.textContent = `Ouvrage importé « ${book.title} »`;
  const placeholder = new Option("Choisir un ouvrage", "");
  placeholder.disabled = true;
  select.replaceChildren(
    placeholder,
    ...candidates.map((entry) => new Option(entry.title, entry.key)),
  );
  select.value = candidates.length === 1 ? candidates[0]!.key : "";

  function selected() {
    return candidates.find(({ key }) => key === select.value);
  }

  function renderSelection() {
    const target = selected();
    submit.disabled = !target;
    previous.hidden = !target?.hasPreviousEdition;
  }

  return new Promise<EditionChoice>((resolve) => {
    const listeners = new AbortController();
    function finish(choice: EditionChoice) {
      listeners.abort();
      if (dialog.open) dialog.close();
      resolve(choice);
    }
    const options = { signal: listeners.signal };
    select.addEventListener("change", renderSelection, options);
    dialog.addEventListener(
      "cancel",
      (event) => {
        event.preventDefault();
        finish({ kind: "cancel" });
      },
      options,
    );
    dialog.addEventListener(
      "submit",
      (event: SubmitEvent) => {
        event.preventDefault();
        const action = (event.submitter as HTMLButtonElement | null)?.value;
        if (action === "copy" || action === "cancel") finish({ kind: action });
        if (action !== "replace") return;
        const target = selected();
        if (target) finish({ kind: "replace", target });
      },
      options,
    );
    signal.addEventListener("abort", () => finish({ kind: "cancel" }), options);
    renderSelection();
    dialog.showModal();
  });
}
