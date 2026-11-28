import { afterEach, expect, it, vi } from "vitest";
import { startImportScreen } from "../src/import-screen";
import type { ImportedBook } from "../src/import";
import page from "../index.html?raw";

const entry = {
  key: "1",
  title: "Livre importé",
  firstFragmentId: "first",
  resourceBytes: 0,
};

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
    get: () => ({ item: () => new File(["# Article"], "article.md") }),
  });
  const actions = {
    open: vi.fn().mockResolvedValue(undefined),
    resume: vi.fn().mockResolvedValue(undefined),
    setBookMode: vi.fn().mockResolvedValue(undefined),
  };
  const services = {
    runImport: vi
      .fn()
      .mockResolvedValue({ diagnostics: [] } as unknown as ImportedBook),
    saveEdition: vi.fn().mockResolvedValue(entry),
    replaceEdition: vi
      .fn()
      .mockResolvedValue({ key: "2", omitted: 1, replaced: true }),
    listBooks: vi.fn().mockResolvedValue([entry]),
  };
  const selectFile = () => controls.file.dispatchEvent(new Event("change"));
  const submit = () => {
    controls.submit.click();
    selectFile();
  };
  return { controls, services, submit, selectFile, actions };
}

afterEach(() => vi.restoreAllMocks());

it("offers both ways to resume on the only card for the newest consulted book", async () => {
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
    progress,
    localConsultationOrder: 2,
  };
  services.listBooks.mockResolvedValue([older, recent]);
  const screen = startImportScreen(controls, actions, services);
  await vi.waitFor(() => expect(controls.latestReading.hidden).toBe(false));
  expect(controls.latestReading.textContent).toContain(recent.title);
  expect(controls.latestReading.textContent).toContain("38 %");
  const resume = controls.latestReading.querySelector<HTMLButtonElement>(
    '[data-book-action="last"]',
  )!;
  expect(resume.textContent).toBe("Reprendre");
  expect(resume.getAttribute("aria-label")).toBe(
    "Reprendre la dernière consultation",
  );
  resume.focus();
  resume.click();
  expect(actions.resume).toHaveBeenCalledExactlyOnceWith(recent, "last");
  expect(controls.catalog.children).toHaveLength(1);
  expect(controls.catalog.textContent).not.toContain(recent.title);
  expect(controls.catalog.textContent).toContain("Continuer ma progression");
  const open = controls.latestReading.querySelector<HTMLButtonElement>(
    '[data-book-action="open"]',
  )!;
  expect(open.textContent).toBe(recent.title);
  open.click();
  expect(actions.open).toHaveBeenCalledExactlyOnceWith(recent);
  const continueReading =
    controls.latestReading.querySelector<HTMLButtonElement>(
      '[data-book-action="progress"]',
    )!;
  continueReading.click();
  expect(actions.resume).toHaveBeenLastCalledWith(recent, "progress");
  screen.refresh();
  await vi.waitFor(() => {
    const refreshed = controls.latestReading.querySelector(
      '[data-book-action="last"]',
    );
    expect(refreshed).not.toBe(resume);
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
  mark.click();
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

async function chooseReplacement(catalog: HTMLElement) {
  const menu = await vi.waitFor(() => {
    const actions =
      catalog.querySelector<HTMLDetailsElement>(".catalog-actions");
    expect(actions).not.toBeNull();
    return actions!;
  });
  const summary = menu.querySelector<HTMLElement>("summary")!;
  summary.click();
  menu.querySelector<HTMLButtonElement>("button")!.click();
  return { menu, summary };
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

it.each([false, true])(
  "clears a routine import confirmation when reading starts (%s warnings)",
  async (withWarning) => {
    const { controls, actions, services, submit } = fixture();
    if (withWarning)
      services.runImport.mockResolvedValueOnce({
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
  },
);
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

it("requests confirmation for the specific edition and leaves it untouched on refusal", async () => {
  const { controls, services, selectFile, actions } = fixture();
  services.listBooks.mockResolvedValue([
    { ...entry, hasPreviousEdition: true },
  ]);
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  const picker = vi.spyOn(controls.file, "click");
  startImportScreen(controls, actions, services);
  const { menu, summary } = await chooseReplacement(controls.catalog);
  expect(picker).toHaveBeenCalledOnce();
  expect(menu.open).toBe(false);
  expect(document.activeElement).toBe(summary);
  expect(confirm).not.toHaveBeenCalled();
  selectFile();
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining(entry.title));
  expect(confirm).toHaveBeenCalledWith(
    expect.stringContaining("sauvegarde précédente"),
  );
  expect(services.runImport).not.toHaveBeenCalled();
  expect(services.replaceEdition).not.toHaveBeenCalled();
  expect(services.saveEdition).not.toHaveBeenCalled();
});

it("forgets the replacement when the picker is cancelled and starts a fresh import", async () => {
  const { controls, services, selectFile, submit, actions } = fixture();
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  startImportScreen(controls, actions, services);
  await chooseReplacement(controls.catalog);
  controls.file.dispatchEvent(new Event("cancel"));
  selectFile();
  expect(services.runImport).not.toHaveBeenCalled();
  submit();
  await vi.waitFor(() => expect(services.saveEdition).toHaveBeenCalledOnce());
  expect(confirm).not.toHaveBeenCalled();
  expect(services.replaceEdition).not.toHaveBeenCalled();
});

it("discards existing picker intent when preparing an application update", async () => {
  const { controls, services, selectFile, actions } = fixture();
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  const screen = startImportScreen(controls, actions, services);
  await chooseReplacement(controls.catalog);
  await screen.prepareUpdate();
  screen.resumeAfterUpdate();
  selectFile();
  expect(confirm).not.toHaveBeenCalled();
  expect(services.runImport).not.toHaveBeenCalled();
});

it.each(["import", "replacement"] as const)(
  "shows real byte progress during %s then leaves unmeasured stages indeterminate",
  async (operation) => {
    const { controls, services, selectFile, actions } = fixture();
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
    if (operation === "replacement") {
      vi.spyOn(window, "confirm").mockReturnValue(true);
      await chooseReplacement(controls.catalog);
    } else controls.submit.click();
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
    finishAnalysis({ diagnostics: [] } as unknown as ImportedBook);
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

it("replaces only the chosen book and reports omitted reading progress", async () => {
  const { controls, services, selectFile, actions } = fixture();
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  services.listBooks.mockResolvedValue([
    { ...entry, key: "other", title: "Autre ouvrage" },
    { ...entry, key: "2" },
  ]);
  services.listBooks.mockResolvedValueOnce([
    { ...entry, key: "other", title: "Autre ouvrage" },
    entry,
  ]);
  startImportScreen(controls, actions, services);
  const chosenBook = await vi.waitFor(() => {
    const title = controls.catalog.querySelector('[data-book-key="1"]');
    expect(title).not.toBeNull();
    return title!.closest("li")!;
  });
  await chooseReplacement(chosenBook);
  selectFile();
  await vi.waitFor(() =>
    expect(controls.status.textContent).toContain("1 élément du suivi"),
  );
  expect(services.replaceEdition).toHaveBeenCalledWith(
    entry.key,
    expect.anything(),
    expect.any(AbortSignal),
  );
  expect(services.saveEdition).not.toHaveBeenCalled();
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining(entry.title));
  await vi.waitFor(() =>
    expect(document.activeElement).toBe(
      controls.catalog.querySelector(
        '[data-book-action="actions"][data-book-key="2"]',
      ),
    ),
  );
});

it("renders the catalogue and refreshes it only upon a successful commit", async () => {
  const { controls, services, submit, actions } = fixture();
  services.listBooks.mockResolvedValueOnce([]);
  services.runImport.mockImplementation((_source, _signal, onProgress) => {
    onProgress("parse");
    return Promise.resolve({ diagnostics: [] } as unknown as ImportedBook);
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
      { code: "duplicate-anchor", severity: "error", count: 1 },
      { code: "test-warning", severity: "warning", count: 2 },
    ],
  });
  startImportScreen(controls, actions, services);
  submit();
  await vi.waitFor(() => expect(controls.submit.disabled).toBe(false));
  expect(controls.diagnostics.hidden).toBe(false);
  expect(controls.diagnostics.textContent).toContain(
    "Identifiant d’ancre en double",
  );
  expect(controls.diagnostics.textContent).toContain(
    "Avertissement · test-warning (2)",
  );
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
  expect(options.map((button) => button.textContent)).toEqual([
    entry.title,
    "Reprendre",
  ]);
  options.at(-1)?.click();
  expect(actions.resume).toHaveBeenCalledWith(
    expect.objectContaining({ key: entry.key }),
    "last",
  );
});
