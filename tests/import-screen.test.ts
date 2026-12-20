import { afterEach, expect, it, vi } from "vitest";
import { startImportScreen } from "../src/import-screen";
import type { ImportedBook } from "../src/import";
import page from "../index.html?raw";
import { BackupDifferentEditionError, WorkDeletedError } from "../src/storage";

const entry = {
  key: JSON.stringify(["stored-work", "stored-edition"]),
  title: "Livre importé",
  firstFragmentId: "first",
  resourceBytes: 0,
};

const incoming = {
  workId: "new-work",
  editionId: "new-edition",
  title: "Article",
  diagnostics: [],
} as unknown as ImportedBook;

function fixture() {
  document.body.innerHTML = new DOMParser().parseFromString(
    page,
    "text/html",
  ).body.innerHTML;
  const controls = {
    form: document.querySelector<HTMLFormElement>("#import-form")!,
    file: document.querySelector<HTMLInputElement>("#markdown-file")!,
    submit: document.querySelector<HTMLButtonElement>("#import-submit")!,
    cancel: document.querySelector<HTMLButtonElement>("#import-cancel")!,
    status: document.querySelector<HTMLElement>("#import-status")!,
    diagnostics: document.querySelector<HTMLElement>("#import-diagnostics")!,
    catalog: document.querySelector<HTMLElement>("#catalog")!,
    empty: document.querySelector<HTMLElement>("#catalog-empty")!,
    latestReading: document.querySelector<HTMLElement>("#latest-reading")!,
  };
  Object.defineProperty(controls.file, "files", {
    get: () => ({ item: () => file }),
  });
  let file = new File(["# Article"], "article.md");
  const dialog = document.querySelector<HTMLDialogElement>(
    "#import-choice-dialog",
  )!;
  Object.defineProperties(dialog, {
    showModal: {
      value: vi.fn(() => {
        dialog.open = true;
      }),
    },
    close: {
      value: vi.fn(() => {
        dialog.open = false;
      }),
    },
  });
  const actions = {
    open: vi.fn().mockResolvedValue(undefined),
    setBookMode: vi.fn().mockResolvedValue(undefined),
  };
  const services = {
    runImport: vi.fn().mockResolvedValue(incoming),
    saveEdition: vi.fn().mockResolvedValue(entry),
    replaceEdition: vi
      .fn()
      .mockResolvedValue({ key: "2", omitted: 1, replaced: true }),
    decodeArchive: vi.fn(),
    isLibraryArchive: vi.fn().mockResolvedValue(false),
    restoreBookBackup: vi.fn().mockResolvedValue(undefined),
    mergeBookBackup: vi.fn().mockResolvedValue({ changed: true }),
    replaceWithBookBackup: vi.fn(),
    listBooks: vi.fn().mockResolvedValue([entry]),
    backfillCatalogReadingTime: vi.fn().mockResolvedValue(undefined),
    matchesEditionRender: vi.fn().mockResolvedValue(true),
    readProgress: vi.fn().mockResolvedValue({ modes: {}, observations: {} }),
  };
  const selectFile = () => controls.file.dispatchEvent(new Event("change"));
  const submit = (selected?: File) => {
    if (selected) file = selected;
    controls.submit.click();
    selectFile();
  };
  return { controls, services, submit, selectFile, actions, dialog };
}

afterEach(() => vi.restoreAllMocks());

it("shows the remaining reading time beside the percentage on the shelf and the recent card", async () => {
  const { controls, services, actions } = fixture();
  const partial = {
    status: "partial" as const,
    percent: 38,
    hasLast: true,
    remainingWeight: 3000,
  };
  services.listBooks.mockResolvedValue([
    { ...entry, consultedAt: 100, progress: partial },
    {
      ...entry,
      key: "other",
      title: "Autre",
      progress: { ...partial, percent: 97, remainingWeight: 300 },
    },
    {
      ...entry,
      key: "complete",
      title: "Terminé",
      progress: {
        ...partial,
        status: "complete",
        percent: 100,
        remainingWeight: 0,
      },
    },
  ]);
  startImportScreen(controls, actions, services);
  await vi.waitFor(() => {
    expect(
      controls.latestReading.querySelector(".recent-reading-progress")
        ?.textContent,
    ).toBe("En cours · 38 % · ~5 min");
    expect(
      Array.from(
        controls.catalog.querySelectorAll(".catalog-progress"),
        (item) => item.textContent,
      ),
    ).toEqual(["En cours · 97 % · <1min", "Terminé"]);
  });
  expect(services.backfillCatalogReadingTime).not.toHaveBeenCalled();
});

it("enriches an older catalog entry after rendering, keeping the open book menu in place", async () => {
  const { controls, services, actions } = fixture();
  const progress = { status: "partial" as const, percent: 30, hasLast: true };
  services.listBooks.mockResolvedValue([{ ...entry, progress }]);
  let finish!: (value: typeof progress & { remainingWeight: number }) => void;
  services.backfillCatalogReadingTime.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  startImportScreen(controls, actions, services);
  const label = await vi.waitFor(() => {
    const node = controls.latestReading.querySelector(
      ".recent-reading-progress",
    );
    expect(node?.textContent).toBe("En cours · 30 %");
    expect(services.backfillCatalogReadingTime).toHaveBeenCalledExactlyOnceWith(
      entry.key,
    );
    return node!;
  });
  const menu = controls.latestReading.querySelector("details")!;
  menu.open = true;
  finish({ ...progress, remainingWeight: 36_600 });
  await vi.waitFor(() =>
    expect(label.textContent).toBe("En cours · 30 % · ~1 h 01"),
  );
  expect(controls.latestReading.querySelector("details")).toBe(menu);
  expect(menu.open).toBe(true);
});

it("imports a backup from the same picker and merges the matching edition", async () => {
  const { controls, services, submit, actions } = fixture();
  const book = {
    ...incoming,
    workId: "work-a",
    editionId: "edition-a",
    title: entry.title,
  };
  const archived = { book, progress: {}, events: [] };
  const bookKey = JSON.stringify([book.workId, book.editionId]);
  services.listBooks.mockResolvedValue([{ ...entry, key: bookKey }]);
  services.decodeArchive.mockResolvedValue(archived);
  const backup = new File(["archive"], "livre.blacture");
  startImportScreen(controls, actions, services);
  submit(backup);
  await vi.waitFor(() =>
    expect(services.mergeBookBackup).toHaveBeenCalledWith(
      bookKey,
      archived,
      expect.any(AbortSignal),
    ),
  );
  expect(services.decodeArchive).toHaveBeenCalledWith(
    backup,
    expect.any(AbortSignal),
  );
  expect(services.runImport).not.toHaveBeenCalled();
  expect(services.restoreBookBackup).not.toHaveBeenCalled();
  expect(controls.file.accept).toContain(".blacture");
  await vi.waitFor(() =>
    expect(controls.status.textContent).toBe(
      "Progression et signets récupérés.",
    ),
  );
});

it("opens an existing Markdown edition without creating a second copy", async () => {
  const { controls, services, submit, actions } = fixture();
  const book = {
    workId: "work-a",
    editionId: "edition-a",
    title: "Nouveau nom de fichier",
    diagnostics: [],
  } as unknown as ImportedBook;
  const existing = {
    ...entry,
    key: JSON.stringify([book.workId, book.editionId]),
  };
  services.runImport.mockResolvedValue(book);
  services.listBooks.mockResolvedValue([existing]);
  startImportScreen(controls, actions, services);
  submit();
  await vi.waitFor(() => expect(actions.open).toHaveBeenCalledWith(existing));
  expect(services.saveEdition).not.toHaveBeenCalled();
  expect(services.replaceEdition).not.toHaveBeenCalled();
});

it("asks before updating the stored render of the same Markdown source", async () => {
  const { controls, services, submit, actions, dialog } = fixture();
  const book = {
    ...incoming,
    workId: "stored-work",
    editionId: "stored-edition",
  };
  services.runImport.mockResolvedValue(book);
  services.matchesEditionRender.mockResolvedValue(false);
  startImportScreen(controls, actions, services);
  submit();
  await vi.waitFor(() => expect(dialog.open).toBe(true));
  expect(services.matchesEditionRender).toHaveBeenCalledWith(
    entry.key,
    book,
    expect.any(AbortSignal),
  );
  expect(actions.open).not.toHaveBeenCalled();
  expect(dialog.querySelector("select")?.value).toBe(entry.key);
  await chooseImport(dialog, "replace");
  expect(services.replaceEdition).toHaveBeenCalledWith(
    entry.key,
    book,
    expect.any(AbortSignal),
  );
  expect(services.saveEdition).not.toHaveBeenCalled();
});

it("imports a verified archive after deletion under a new identity and preserves the snapshot", async () => {
  const { controls, services, submit, actions } = fixture();
  const archived = {
    book: {
      ...incoming,
      sourceEditionId: "source",
      replacesEditionId: "previous",
    },
    progress: { last: { fragmentId: "first" } },
    events: [],
  };
  services.listBooks.mockResolvedValue([]);
  services.decodeArchive.mockResolvedValue(archived);
  services.restoreBookBackup.mockRejectedValueOnce(new WorkDeletedError());
  startImportScreen(controls, actions, services);
  submit(new File(["archive"], "carnet.BLACTURE"));
  await vi.waitFor(() =>
    expect(controls.status.textContent).toContain("restauré"),
  );
  expect(services.restoreBookBackup).toHaveBeenCalledTimes(2);
  const [restored] = services.restoreBookBackup.mock.lastCall!;
  expect(restored).toMatchObject({
    book: {
      title: archived.book.title,
      editionId: incoming.editionId,
      workId: expect.stringMatching(/^work-[a-f0-9]{64}$/u),
    },
    progress: archived.progress,
  });
  expect(restored.book).not.toHaveProperty("sourceEditionId");
  expect(restored.book).not.toHaveProperty("replacesEditionId");
});

it("reports invalid archives without invoking the publication services", async () => {
  const { controls, services, submit, actions } = fixture();
  services.decodeArchive.mockRejectedValue(
    new Error("untrusted parser detail"),
  );
  startImportScreen(controls, actions, services);
  submit(new File(["archive"], "carnet.blacture"));
  await vi.waitFor(() =>
    expect(controls.status.textContent).toContain("invalide ou incomplète"),
  );
  expect(controls.status.hasAttribute("data-error")).toBe(true);
  expect(services.restoreBookBackup).not.toHaveBeenCalled();
  expect(services.mergeBookBackup).not.toHaveBeenCalled();
  expect(controls.submit.disabled).toBe(false);
});

it("asks before using a backup whose source matches but rendering differs", async () => {
  const { controls, services, submit, actions, dialog } = fixture();
  const archived = {
    book: {
      ...incoming,
      workId: "stored-work",
      editionId: "archived-render",
      sourceEditionId: "stored-edition",
    },
    progress: {},
    events: [],
  };
  services.decodeArchive.mockResolvedValue(archived);
  services.mergeBookBackup.mockRejectedValue(new BackupDifferentEditionError());
  startImportScreen(controls, actions, services);
  submit(new File(["archive"], "carnet.blacture"));
  await vi.waitFor(() => expect(dialog.open).toBe(true));
  expect(services.mergeBookBackup).toHaveBeenCalledOnce();
  expect(dialog.querySelector("select")?.value).toBe(entry.key);
  dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
  await vi.waitFor(() =>
    expect(controls.status.textContent).toBe("Import annulé."),
  );
  expect(services.replaceWithBookBackup).not.toHaveBeenCalled();
  expect(services.restoreBookBackup).not.toHaveBeenCalled();
});

it("lets an update close an unresolved replacement without writing data", async () => {
  const { controls, services, actions, submit, dialog } = fixture();
  services.runImport.mockResolvedValue({ ...incoming, title: entry.title });
  const screen = startImportScreen(controls, actions, services);
  submit();
  await vi.waitFor(() => expect(dialog.open).toBe(true));
  await screen.prepareUpdate();
  screen.resumeAfterUpdate();
  expect(dialog.open).toBe(false);
  expect(controls.status.textContent).toBe("Import annulé.");
  expect(services.replaceEdition).not.toHaveBeenCalled();
  expect(services.saveEdition).not.toHaveBeenCalled();
});

it.each(["copy", "replace"])(
  "confirms archive %s explicitly for a different edition",
  async (decision) => {
    const { controls, services, submit, actions, dialog } = fixture();
    const archived = {
      book: {
        ...incoming,
        workId: "stored-work",
        title: entry.title,
        sourceEditionId: "source-new",
        replacesEditionId: "previous",
      },
      progress: {},
      events: [],
    };
    services.decodeArchive.mockResolvedValue(archived);
    services.replaceWithBookBackup.mockResolvedValue({
      key: "2",
      replaced: true,
      omitted: 2,
    });
    services.listBooks.mockResolvedValue([
      entry,
      {
        ...entry,
        key: JSON.stringify(["copy-id", "edition"]),
        title: `${entry.title} (copie)`,
      },
    ]);
    startImportScreen(controls, actions, services);
    submit(new File(["archive"], "archive.blacture"));
    await chooseImport(dialog, decision);
    if (decision === "copy") {
      await vi.waitFor(() =>
        expect(services.restoreBookBackup).toHaveBeenCalledOnce(),
      );
      const [snapshot] = services.restoreBookBackup.mock.lastCall!;
      expect(snapshot.book).toMatchObject({
        title: `${entry.title} (copie 2)`,
        workId: expect.stringMatching(/^copy-/u),
        editionId: incoming.editionId,
      });
      expect(snapshot.book).not.toHaveProperty("sourceEditionId");
      expect(snapshot.book).not.toHaveProperty("replacesEditionId");
      expect(services.replaceWithBookBackup).not.toHaveBeenCalled();
    } else {
      await vi.waitFor(() =>
        expect(services.replaceWithBookBackup).toHaveBeenCalledWith(
          entry.key,
          archived,
          expect.any(AbortSignal),
        ),
      );
      await vi.waitFor(() =>
        expect(controls.status.textContent).toContain("2 éléments du suivi"),
      );
      expect(services.restoreBookBackup).not.toHaveBeenCalled();
    }
    expect(services.mergeBookBackup).not.toHaveBeenCalled();
  },
);

it("opens each book from its title and keeps one card for the newest consultation", async () => {
  const { controls, services, actions } = fixture();
  const progress = { status: "partial" as const, percent: 38, hasLast: true };
  const recent = {
    ...entry,
    title: "Les dunes du matin",
    progress,
    localConsultationOrder: 5,
  };
  const older = {
    ...entry,
    key: "2",
    title: "Mer calme",
    progress: { ...progress, percent: 0 },
    localConsultationOrder: 2,
  };
  services.listBooks.mockResolvedValue([older, recent]);
  const screen = startImportScreen(controls, actions, services);
  await vi.waitFor(() => expect(controls.latestReading.hidden).toBe(false));
  expect(controls.latestReading.textContent).toContain(recent.title);
  expect(controls.latestReading.textContent).toContain("38 %");
  expect(controls.catalog.children).toHaveLength(1);
  expect(controls.catalog.textContent).not.toContain(recent.title);
  expect(controls.catalog.textContent).toContain("En cours · < 1 %");
  for (const surface of [controls.latestReading, controls.catalog])
    expect(
      surface.querySelector(
        '[data-book-action="last"], [data-book-action="progress"]',
      ),
    ).toBeNull();
  const open = controls.latestReading.querySelector<HTMLButtonElement>(
    '[data-book-action="open"]',
  )!;
  expect(open.textContent).toBe(recent.title);
  open.focus();
  open.click();
  expect(actions.open).toHaveBeenCalledExactlyOnceWith(recent);
  screen.refresh();
  await vi.waitFor(() => {
    const refreshed = controls.latestReading.querySelector(
      '[data-book-action="open"]',
    );
    expect(refreshed).not.toBe(open);
    expect(document.activeElement).toBe(refreshed);
  });
});

it("applies reading actions to the correct book and preserves focus when a book moves to the recent card", async () => {
  const { controls, services, actions } = fixture();
  const progress = { status: "partial" as const, percent: 38, hasLast: true };
  const recent = { ...entry, progress, localConsultationOrder: 5 };
  const older = { ...recent, key: "different", localConsultationOrder: 2 };
  services.listBooks.mockResolvedValue([recent, older]);
  actions.setBookMode.mockImplementation(() => {
    services.listBooks.mockResolvedValue([
      recent,
      {
        ...older,
        localConsultationOrder: 6,
        progress: { ...progress, status: "complete", percent: 100 },
      },
    ]);
    return Promise.resolve();
  });
  startImportScreen(controls, actions, services);
  const menu = await vi.waitFor(() => {
    const menu =
      controls.catalog.querySelector<HTMLDetailsElement>(".catalog-actions");
    expect(menu).not.toBeNull();
    return menu!;
  });
  menu.open = true;
  const mark = Array.from(menu.querySelectorAll("button")).find(
    (button) => button.textContent === "Marquer comme lu",
  )!;
  expect(mark).toBeDefined();
  mark.click();
  await vi.waitFor(() => {
    expect(actions.setBookMode).toHaveBeenCalledExactlyOnceWith(older, "read");
    const current = controls.latestReading.querySelector("summary");
    expect(current?.getAttribute("data-book-key")).toBe(older.key);
    expect(document.activeElement).toBe(current);
  });
  expect(
    controls.latestReading.querySelector(".recent-reading-progress")
      ?.textContent,
  ).toBe("Terminé");
  expect(controls.latestReading.textContent).toContain("Marquer comme non lu");
});

it("waits for a book correction during an update and restores menu controls on failure", async () => {
  const { controls, services, actions } = fixture();
  let failWrite!: () => void;
  actions.setBookMode.mockImplementationOnce(
    () =>
      new Promise<void>((_resolve, reject) => {
        failWrite = () => reject(new Error("Stockage indisponible"));
      }),
  );
  const recent = {
    ...entry,
    progress: { status: "complete" as const, percent: 100, hasLast: true },
  };
  services.listBooks.mockResolvedValue([recent]);
  const screen = startImportScreen(controls, actions, services);
  await vi.waitFor(() => expect(controls.latestReading.hidden).toBe(false));
  const details = controls.latestReading.querySelector("details")!;
  details.open = true;
  const mark = Array.from(details.querySelectorAll("button")).find(
    (button) => button.textContent === "Marquer comme non lu",
  )!;
  const confirm = vi
    .spyOn(window, "confirm")
    .mockReturnValueOnce(false)
    .mockReturnValueOnce(true);
  try {
    mark.click();
    expect(confirm).toHaveBeenLastCalledWith(
      expect.stringContaining(recent.title),
    );
    expect(actions.setBookMode).not.toHaveBeenCalled();
    mark.click();
  } finally {
    confirm.mockRestore();
  }
  expect(actions.setBookMode).toHaveBeenCalledExactlyOnceWith(recent, "unread");
  expect(mark.disabled).toBe(true);
  expect(controls.submit.disabled).toBe(false);
  const prepared = screen.prepareUpdate();
  const failure = expect(prepared).rejects.toThrow("Stockage indisponible");
  expect(controls.latestReading.inert).toBe(true);
  failWrite();
  await failure;
  expect(controls.status.getAttribute("data-error")).not.toBeNull();
  expect(controls.status.textContent).toContain("Impossible d’enregistrer");
  expect(
    controls.latestReading.querySelector(".recent-reading-progress")
      ?.textContent,
  ).toBe("Terminé");
  screen.resumeAfterUpdate();
  expect(controls.latestReading.inert).toBe(false);
  expect(mark.disabled).toBe(false);
});

it("only offers automatic tracking in the library when an older correction exists", async () => {
  const { controls, services, actions } = fixture();
  startImportScreen(controls, actions, services);
  const menu = await vi.waitFor(() => {
    const menu = controls.catalog.querySelector("details")!;
    expect(menu).not.toBeNull();
    return menu;
  });
  const action = menu.querySelector<HTMLButtonElement>(
    '[data-book-action="automatic-progress"]',
  )!;
  menu.open = true;
  menu.dispatchEvent(new Event("toggle"));
  await vi.waitFor(() =>
    expect(services.readProgress).toHaveBeenCalledWith(entry.key),
  );
  expect(action.hidden).toBe(true);
  services.readProgress.mockResolvedValue({
    modes: { "@book": "unread" },
    observations: {},
  });
  menu.dispatchEvent(new Event("toggle"));
  await vi.waitFor(() => expect(action.hidden).toBe(false));
  action.click();
  expect(actions.setBookMode).toHaveBeenCalledExactlyOnceWith(entry, "auto");
});

it("keeps the latest book menu and its focused action available during background refreshes", async () => {
  const { controls, services, actions } = fixture();
  const recent = {
    ...entry,
    progress: { status: "partial" as const, percent: 38, hasLast: true },
  };
  services.listBooks.mockResolvedValue([recent]);
  const screen = startImportScreen(controls, actions, services);
  await vi.waitFor(() => expect(controls.latestReading.hidden).toBe(false));
  const previous = controls.latestReading.querySelector("details")!;
  previous.open = true;
  const markRead = () =>
    controls.latestReading.querySelector<HTMLButtonElement>(
      '[data-book-action="mark-read"]',
    );
  markRead()?.focus();
  screen.refresh();
  await vi.waitFor(() => {
    const menu = controls.latestReading.querySelector("details")!;
    expect(menu).not.toBe(previous);
    expect(menu.open).toBe(true);
    expect(markRead()).not.toBeNull();
    expect(document.activeElement).toBe(markRead());
  });
  services.listBooks.mockResolvedValue([
    {
      ...recent,
      progress: { status: "complete", percent: 100, hasLast: true },
    },
  ]);
  screen.refresh();
  await vi.waitFor(() => {
    const menu = controls.latestReading.querySelector("details")!;
    expect(markRead()).toBeNull();
    expect(menu.open).toBe(true);
    expect(document.activeElement).toBe(menu.querySelector("summary"));
  });
});

it("only highlights legacy consultations when the choice is unambiguous", async () => {
  const { controls, services, actions } = fixture();
  const progress = { status: "partial" as const, percent: 38, hasLast: true };
  const recent = { ...entry, progress };
  const older = { ...entry, key: "2", title: "Mer calme", progress };
  services.listBooks.mockResolvedValue([older, recent]);
  const screen = startImportScreen(controls, actions, services);
  await vi.waitFor(() => expect(controls.catalog.children).toHaveLength(2));
  expect(controls.latestReading.hidden).toBe(true);
  services.listBooks.mockResolvedValue([recent]);
  screen.refresh();
  await vi.waitFor(() => expect(controls.latestReading.hidden).toBe(false));
  expect(controls.latestReading.textContent).toContain(recent.title);
});

it("highlights the shared consultation even when a different book led locally", async () => {
  const { controls, services, actions } = fixture();
  const progress = { status: "partial" as const, percent: 18, hasLast: true };
  const local = { ...entry, progress, localConsultationOrder: 20 };
  const remote = { ...entry, key: "2", title: "Rivage", progress };
  services.listBooks.mockResolvedValue([local, remote]);
  const screen = startImportScreen(controls, actions, services);
  await vi.waitFor(() =>
    expect(controls.latestReading.textContent).toContain(local.title),
  );
  services.listBooks.mockResolvedValue([
    { ...local, consultedAt: 100 },
    { ...remote, consultedAt: 200 },
  ]);
  screen.refresh();
  await vi.waitFor(() =>
    expect(controls.latestReading.textContent).toContain(remote.title),
  );
  expect(controls.catalog.textContent).not.toContain(remote.title);

  services.listBooks.mockResolvedValue([
    { ...local, consultedAt: 100 },
    { ...entry, key: remote.key, title: remote.title, consultedAt: 200 },
  ]);
  screen.refresh();
  await vi.waitFor(() =>
    expect(controls.latestReading.textContent).toContain("Non commencé"),
  );
  expect(controls.latestReading.textContent).toContain(remote.title);
});

it("uses the same book to break equal shared visit timestamps on every device", async () => {
  const { controls, services, actions } = fixture();
  const progress = { status: "partial" as const, percent: 18, hasLast: true };
  const first = {
    ...entry,
    progress,
    consultedAt: 100,
    localConsultationOrder: 20,
  };
  const second = {
    ...first,
    key: JSON.stringify(["z-work", "another-edition"]),
    title: "Rivage",
    localConsultationOrder: 1,
  };
  services.listBooks.mockResolvedValue([first, second]);
  const screen = startImportScreen(controls, actions, services);
  await vi.waitFor(() =>
    expect(controls.latestReading.textContent).toContain(second.title),
  );
  services.listBooks.mockResolvedValue([second, first]);
  screen.refresh();
  await vi.waitFor(() => expect(services.listBooks).toHaveBeenCalledTimes(2));
  expect(controls.latestReading.textContent).toContain(second.title);
});

async function chooseImport(
  dialog: HTMLDialogElement,
  action: string,
  key?: string,
) {
  await vi.waitFor(() => expect(dialog.open).toBe(true));
  const select = dialog.querySelector<HTMLSelectElement>(
    "#import-choice-target",
  )!;
  if (key !== undefined) {
    select.value = key;
    select.dispatchEvent(new Event("change"));
  }
  const button = dialog.querySelector<HTMLButtonElement>(
    `button[value="${action}"]`,
  )!;
  expect(button.disabled).toBe(false);
  button.form!.dispatchEvent(
    new SubmitEvent("submit", {
      bubbles: true,
      cancelable: true,
      submitter: button,
    }),
  );
  await vi.waitFor(() => expect(dialog.open).toBe(false));
}

it("opens the native picker and publishes as soon as the file is selected", async () => {
  const { controls, services, selectFile, actions } = fixture();
  const picker = vi.spyOn(controls.file, "click");
  startImportScreen(controls, actions, services);
  controls.submit.click();
  expect(picker).toHaveBeenCalledOnce();
  expect(services.runImport).not.toHaveBeenCalled();
  selectFile();
  await vi.waitFor(() => expect(services.saveEdition).toHaveBeenCalledOnce());
  expect(services.replaceEdition).not.toHaveBeenCalled();
});

it("offers only Importer and adds Markdown with a different title and content", async () => {
  const { controls, services, submit, actions, dialog } = fixture();
  startImportScreen(controls, actions, services);
  await vi.waitFor(() =>
    expect(controls.catalog.textContent).toContain(entry.title),
  );
  expect(Array.from(controls.form.querySelectorAll("button"))).toEqual([
    controls.submit,
  ]);
  submit();
  await vi.waitFor(() => expect(services.saveEdition).toHaveBeenCalledOnce());
  expect(dialog.open).toBe(false);
  expect(services.replaceEdition).not.toHaveBeenCalled();
});

it.each([false, true])(
  "clears a routine import confirmation when reading starts (%s warnings)",
  async (withWarning) => {
    const { controls, actions, services, submit } = fixture();
    if (withWarning)
      services.runImport.mockResolvedValueOnce({
        ...incoming,
        diagnostics: [
          { code: "unsupported-link", severity: "warning", count: 1 },
        ],
      } as ImportedBook);
    startImportScreen(controls, actions, services);
    submit();
    await vi.waitFor(() =>
      expect(controls.status.textContent).toBe("Import terminé."),
    );
    const title = controls.catalog.querySelector<HTMLButtonElement>(
      'button[data-book-action="open"]',
    )!;
    title.click();
    await vi.waitFor(() =>
      expect(actions.open).toHaveBeenCalledExactlyOnceWith(entry),
    );
    expect(controls.status.textContent).toBe(
      withWarning ? "Import terminé." : "",
    );
    expect(controls.diagnostics.hidden).toBe(!withWarning);
    if (withWarning)
      expect(controls.diagnostics.textContent).toContain(
        "Un lien ne fonctionne pas.",
      );
  },
);

it("keeps cosmetic diagnostics in the saved book without showing a warning", async () => {
  const { controls, services, submit, actions } = fixture();
  const book = {
    ...incoming,
    diagnostics: [
      { code: "presentation-simplified", severity: "warning", count: 32 },
      { code: "unsupported-attribute", severity: "warning", count: 2 },
      { code: "unsupported-markup", severity: "warning", count: 1 },
    ],
  } satisfies ImportedBook;
  services.runImport.mockResolvedValueOnce(book);
  startImportScreen(controls, actions, services);
  submit();

  await vi.waitFor(() => expect(controls.submit.disabled).toBe(false));
  expect(controls.status.textContent).toBe("Import terminé.");
  expect(controls.diagnostics.hidden).toBe(true);
  expect(services.saveEdition).toHaveBeenCalledWith(
    book,
    expect.any(AbortSignal),
  );
});

it("locates a reading problem without saving its source location", async () => {
  const { controls, services, submit, actions } = fixture();
  const book = {
    ...incoming,
    diagnostics: [{ code: "unsupported-link", severity: "warning", count: 2 }],
  } satisfies ImportedBook;
  services.runImport.mockResolvedValueOnce({
    ...book,
    importFeedback: {
      lines: { "unsupported-link": 8 },
      losses: { "unsupported-link": 1 },
    },
  });
  startImportScreen(controls, actions, services);
  submit();

  await vi.waitFor(() => expect(controls.submit.disabled).toBe(false));
  expect(controls.diagnostics.textContent).toMatch(
    /3 liens ne fonctionnent pas.*ligne 8/u,
  );
  expect(services.saveEdition).toHaveBeenCalledWith(
    book,
    expect.any(AbortSignal),
  );
});

it("explains loss of embedded content without publishing technical warnings", async () => {
  const { controls, services, submit, actions } = fixture();
  services.runImport.mockResolvedValueOnce({
    ...incoming,
    diagnostics: [{ code: "unsafe-markup", severity: "warning", count: 2 }],
    importFeedback: { lines: {}, losses: { "removed-embedded-content": 1 } },
  });
  startImportScreen(controls, actions, services);
  submit();

  await vi.waitFor(() => expect(controls.submit.disabled).toBe(false));
  expect(controls.diagnostics.children).toHaveLength(1);
  expect(controls.diagnostics.textContent).toContain(
    "Un contenu intégré ne peut pas être affiché.",
  );
});

it("keeps a converted book available with an explicit warning when an illustration is missing", async () => {
  const { controls, services, submit, actions } = fixture();
  const book = {
    ...incoming,
    diagnostics: [
      { code: "incomplete-content", severity: "warning", count: 1 },
      { code: "unresolved-anchor", severity: "warning", count: 1 },
    ],
  } satisfies ImportedBook;
  let conversionLabel: string | null = null;
  services.runImport.mockImplementationOnce(
    async (_source, _signal, report) => {
      report("parse");
      conversionLabel = controls.status.textContent;
      return book;
    },
  );
  startImportScreen(controls, actions, services);
  submit(new File([], "illustré.pdf"));

  await vi.waitFor(() => expect(controls.submit.disabled).toBe(false));
  expect(conversionLabel).toBe("Conversion du PDF…");
  expect(controls.status.textContent).toBe(
    "Import terminé avec avertissements.",
  );
  expect(controls.diagnostics.textContent).toContain("tout le contenu");
  expect(controls.diagnostics.textContent).toContain(
    "Vérifie le fichier d’origine",
  );
  expect(controls.diagnostics.textContent).not.toContain("Markdown");
  expect(services.saveEdition).toHaveBeenCalledWith(
    book,
    expect.any(AbortSignal),
  );
});
it.each([undefined, "library-settings"])(
  "restores the import trigger when focus was lost and respects focus on %s",
  async (destination) => {
    const { controls, services, submit, actions } = fixture();
    startImportScreen(controls, actions, services);
    controls.submit.focus();
    submit();
    expect(controls.submit.disabled).toBe(true);
    document.body.tabIndex = -1;
    document.body.focus();
    document.body.removeAttribute("tabindex");
    if (destination) document.getElementById(destination)!.focus();
    await vi.waitFor(() => expect(controls.submit.disabled).toBe(false));
    expect(document.activeElement?.id).toBe(destination ?? controls.submit.id);
  },
);

it("suggests a same-title book after analysis and leaves it untouched on cancellation", async () => {
  const { controls, services, actions, dialog, submit } = fixture();
  services.listBooks.mockResolvedValue([
    { ...entry, hasPreviousEdition: true },
    {
      ...entry,
      title: "Autre ouvrage",
      key: JSON.stringify(["unrelated-work", "unrelated-edition"]),
    },
  ]);
  services.runImport.mockResolvedValue({
    ...incoming,
    title: "   LIVRE   importé ",
  });
  startImportScreen(controls, actions, services);
  submit();
  await vi.waitFor(() => expect(dialog.open).toBe(true));
  const candidates = dialog.querySelector("select")!;
  expect(candidates.value).toBe(entry.key);
  expect(Array.from(candidates.options, ({ value }) => value)).toEqual([
    "",
    entry.key,
  ]);
  expect(
    dialog.querySelector<HTMLElement>("#import-choice-previous")?.hidden,
  ).toBe(false);
  expect(services.runImport).toHaveBeenCalledOnce();
  await chooseImport(dialog, "cancel");
  await vi.waitFor(() =>
    expect(controls.status.textContent).toBe("Import annulé."),
  );
  expect(
    controls.catalog.querySelector('[data-book-action="replace"]'),
  ).toBeNull();
  expect(document.querySelector("#backup-panel")).toBeNull();
  expect(services.replaceEdition).not.toHaveBeenCalled();
  expect(services.saveEdition).not.toHaveBeenCalled();
});

it("discards a cancelled picker before starting a fresh import", async () => {
  const { controls, services, selectFile, submit, actions } = fixture();
  startImportScreen(controls, actions, services);
  controls.submit.click();
  controls.file.dispatchEvent(new Event("cancel"));
  selectFile();
  expect(services.runImport).not.toHaveBeenCalled();
  submit();
  await vi.waitFor(() => expect(services.saveEdition).toHaveBeenCalledOnce());
  expect(services.replaceEdition).not.toHaveBeenCalled();
});

it("discards existing picker intent when preparing an application update", async () => {
  const { controls, services, selectFile, actions } = fixture();
  const screen = startImportScreen(controls, actions, services);
  controls.submit.click();
  await screen.prepareUpdate();
  screen.resumeAfterUpdate();
  selectFile();
  expect(services.runImport).not.toHaveBeenCalled();
});

it.each(["import", "replacement"] as const)(
  "shows real byte progress during %s then leaves unmeasured stages indeterminate",
  async (operation) => {
    const { controls, services, selectFile, actions, dialog } = fixture();
    const publish =
      operation === "replacement"
        ? services.replaceEdition
        : services.saveEdition;
    let report!: (stage: string, percent?: number) => void;
    let finishAnalysis!: (book: ImportedBook) => void;
    let finishSave!: () => void;
    services.runImport.mockImplementation((_source, _signal, onProgress) => {
      report = onProgress;
      return new Promise((resolve) => {
        finishAnalysis = resolve;
      });
    });
    publish.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishSave = () =>
            resolve(
              operation === "replacement"
                ? { key: "2", omitted: 0, replaced: true }
                : entry,
            );
        }),
    );
    startImportScreen(controls, actions, services);
    controls.submit.click();
    const bar =
      document.querySelector<HTMLProgressElement>("#import-progress")!;
    const display = bar.parentElement!;
    expect(display.hidden).toBe(true);
    selectFile();
    expect(display.hidden).toBe(false);
    expect(bar.hasAttribute("value")).toBe(false);
    report("read", 42);
    expect(bar.position).toBe(0.42);
    expect(bar.getAttribute("aria-labelledby")).toBe(controls.status.id);
    expect(display.textContent).toContain("42");
    report("parse");
    expect(bar.hasAttribute("value")).toBe(false);
    expect(display.textContent).not.toContain("42");
    expect(controls.status.textContent).toMatch(/Analyse du Markdown/);
    finishAnalysis(
      operation === "replacement"
        ? { ...incoming, title: entry.title }
        : incoming,
    );
    if (operation === "replacement")
      await chooseImport(dialog, "replace", entry.key);
    await vi.waitFor(() => expect(publish).toHaveBeenCalledOnce());
    expect(controls.status.textContent).toMatch(/Enregistrement local/);
    expect(display.hidden).toBe(false);
    expect(bar.hasAttribute("value")).toBe(false);
    finishSave();
    await vi.waitFor(() => expect(display.hidden).toBe(true));
    expect(controls.status.textContent).toMatch(
      /Import terminé|Ouvrage remplacé/,
    );
  },
);

it("replaces only the chosen same-title book and reports omitted reading progress", async () => {
  const { controls, services, submit, actions, dialog } = fixture();
  const other = {
    ...entry,
    key: JSON.stringify(["other", "edition"]),
  };
  services.listBooks.mockResolvedValue([other, entry]);
  services.runImport.mockResolvedValue({ ...incoming, title: entry.title });
  services.replaceEdition.mockImplementation(async () => {
    services.listBooks.mockResolvedValue([other, { ...entry, key: "2" }]);
    return { key: "2", omitted: 1, replaced: true };
  });
  startImportScreen(controls, actions, services);
  submit();
  await vi.waitFor(() => expect(dialog.open).toBe(true));
  expect(dialog.querySelector("select")?.value).toBe("");
  expect(
    dialog.querySelector<HTMLButtonElement>('[value="replace"]')?.disabled,
  ).toBe(true);
  await chooseImport(dialog, "replace", entry.key);
  await vi.waitFor(() =>
    expect(controls.status.textContent).toContain("1 élément du suivi"),
  );
  expect(services.replaceEdition).toHaveBeenCalledWith(
    entry.key,
    expect.anything(),
    expect.any(AbortSignal),
  );
  expect(services.saveEdition).not.toHaveBeenCalled();
  expect(
    controls.catalog.querySelector(
      '[data-book-action="open"][data-book-key="2"]',
    ),
  ).not.toBeNull();
});

it("renders the catalogue and refreshes it only upon a successful commit", async () => {
  const { controls, services, submit, actions } = fixture();
  services.listBooks.mockResolvedValueOnce([]);
  services.runImport.mockImplementation((_source, _signal, onProgress) => {
    onProgress("parse");
    return Promise.resolve(incoming);
  });
  startImportScreen(controls, actions, services);
  submit();
  expect(controls.submit.disabled).toBe(true);
  expect(controls.status.textContent).toMatch(/Analyse/);
  submit();
  await vi.waitFor(() =>
    expect(controls.status.textContent).toBe("Import terminé."),
  );
  expect(services.saveEdition).toHaveBeenCalledOnce();
  const button = controls.catalog.querySelector("button");
  expect(button?.textContent).toBe(entry.title);
  button?.click();
  expect(actions.open).toHaveBeenCalledWith(entry);
  expect(controls.empty.hidden).toBe(true);
});

it("shows data loss diagnostics without publishing the edition", async () => {
  const { controls, services, submit, actions } = fixture();
  services.runImport.mockResolvedValue({
    diagnostics: [
      { code: "missing-resource", severity: "error", count: 1 },
      { code: "unresolved-anchor", severity: "error", count: 2 },
      { code: "presentation-simplified", severity: "warning", count: 2 },
    ],
    importFeedback: {
      lines: { "missing-resource": 12, "unresolved-anchor": 16 },
      losses: {},
    },
  });
  startImportScreen(controls, actions, services);
  submit();
  await vi.waitFor(() => expect(controls.submit.disabled).toBe(false));
  expect(controls.diagnostics.hidden).toBe(false);
  expect(controls.status.textContent).toMatch(
    /Import arrêté\. Une image manque ou son format est incompatible.*ligne 12.*Markdown/u,
  );
  expect(controls.diagnostics.textContent).toMatch(
    /2 renvois ne fonctionnent pas.*ligne 16.*Markdown/u,
  );
  expect(controls.diagnostics.children).toHaveLength(1);
  expect(controls.status.hasAttribute("data-error")).toBe(true);
  expect(services.saveEdition).not.toHaveBeenCalled();
});

it("cancels a busy import and leaves the saved catalogue intact", async () => {
  const { controls, services, submit, actions } = fixture();
  services.runImport.mockImplementation(
    (_source, signal: AbortSignal) =>
      new Promise((_, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason));
      }),
  );
  startImportScreen(controls, actions, services);
  submit();
  controls.cancel.click();
  await vi.waitFor(() =>
    expect(controls.status.textContent).toBe("Import annulé."),
  );
  expect(controls.catalog.textContent).toContain(entry.title);
  expect(controls.cancel.hidden).toBe(true);
  expect(
    document.querySelector("#import-progress")?.parentElement?.hidden,
  ).toBe(true);
});

it("lets the current import finish before an update and blocks new imports", async () => {
  const { controls, services, submit, actions } = fixture();
  let finishSave!: (result: typeof entry) => void;
  services.saveEdition.mockReturnValueOnce(
    new Promise<typeof entry>((resolve) => {
      finishSave = resolve;
    }),
  );
  const screen = startImportScreen(controls, actions, services);
  submit();
  await vi.waitFor(() => expect(services.saveEdition).toHaveBeenCalledOnce());
  const prepared = vi.fn();
  const preparation = screen.prepareUpdate().then(prepared);
  await Promise.resolve();
  expect(prepared).not.toHaveBeenCalled();
  expect(controls.cancel.hidden).toBe(false);
  finishSave(entry);
  await preparation;
  expect(controls.status.textContent).toBe("Import terminé.");
  expect(controls.file.disabled).toBe(true);
  expect(controls.catalog.inert).toBe(true);
  submit();
  expect(services.runImport).toHaveBeenCalledOnce();
  screen.resumeAfterUpdate();
  expect(controls.file.disabled).toBe(false);
  expect(controls.catalog.inert).toBe(false);
});

it("keeps the current import error visible if its write fails during an update", async () => {
  const { controls, services, submit, actions } = fixture();
  services.saveEdition.mockRejectedValueOnce(
    new DOMException("Disque plein", "QuotaExceededError"),
  );
  const screen = startImportScreen(controls, actions, services);
  submit();
  await expect(screen.prepareUpdate()).rejects.toThrow(/import/i);
  expect(controls.status.textContent).toMatch(/Espace de stockage insuffisant/);
  screen.resumeAfterUpdate();
  expect(controls.file.disabled).toBe(false);
  expect(await screen.prepareUpdate()).toBeUndefined();
});

it("reports errors opening the catalogue and starting an import", async () => {
  const { controls, services, submit, actions } = fixture();
  services.listBooks.mockRejectedValueOnce(new Error("Stockage indisponible"));
  services.runImport.mockRejectedValueOnce(new Error("Fichier inaccessible"));
  startImportScreen(controls, actions, services);
  await vi.waitFor(() =>
    expect(controls.status.textContent).toMatch(/catalogue local/),
  );
  submit();
  await vi.waitFor(() =>
    expect(controls.status.textContent).toBe("Fichier inaccessible"),
  );
});

it("reports failure opening a local work", async () => {
  const { controls, services, actions } = fixture();
  actions.open.mockRejectedValueOnce(new Error("Fragment manquant"));
  startImportScreen(controls, actions, services);
  await vi.waitFor(() =>
    expect(controls.catalog.querySelector("button")).toBeTruthy(),
  );
  controls.catalog.querySelector("button")?.click();
  await vi.waitFor(() =>
    expect(controls.status.textContent).toMatch(/ouvrir cet ouvrage/),
  );
});

it("shows an empty catalogue after checking local storage", async () => {
  const { controls, services, actions } = fixture();
  services.listBooks.mockResolvedValue([]);
  startImportScreen(controls, actions, services);
  await vi.waitFor(() => expect(controls.empty.hidden).toBe(false));
  expect(controls.catalog.children).toHaveLength(0);
});

it("keeps the last consultation available when all reading is complete", async () => {
  const { controls, services, actions } = fixture();
  services.listBooks.mockResolvedValue([
    { ...entry, progress: { status: "complete", percent: 100, hasLast: true } },
  ]);
  startImportScreen(controls, actions, services);
  await vi.waitFor(() =>
    expect(controls.latestReading.textContent).toContain("Terminé"),
  );
  const options = Array.from(
    controls.latestReading.querySelectorAll<HTMLButtonElement>(
      'button[data-book-action="open"], button[data-book-action="last"], button[data-book-action="progress"]',
    ),
  );
  expect(options.map((button) => button.textContent)).toEqual([entry.title]);
  options[0]?.click();
  expect(actions.open).toHaveBeenCalledWith(
    expect.objectContaining({ key: entry.key }),
  );
});

it("disables personal import in the demo without disabling book actions", async () => {
  const { controls, services, actions, submit } = fixture();
  services.listBooks.mockResolvedValue([entry]);
  startImportScreen(controls, { ...actions, allowImport: false }, services);
  await vi.waitFor(() =>
    expect(controls.catalog.querySelector("button")).toBeTruthy(),
  );
  expect(controls.form.hidden).toBe(true);
  expect(controls.file.disabled).toBe(true);
  expect(controls.submit.disabled).toBe(true);
  submit();
  expect(services.runImport).not.toHaveBeenCalled();
  expect(controls.catalog.querySelector("button")?.disabled).toBe(false);
});
