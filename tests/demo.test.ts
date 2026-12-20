import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import html from "../index.html?raw";
import { importMarkdown } from "../src/import";

vi.mock("../src/import-job", () => ({
  runImport: async (file: File) =>
    importMarkdown(
      "# Première partie\n\n## I — La plage\n\nSur le sable, un coquillage.\n\n## XI — Le Nautilus\n\nLe bateau possède une bibliothèque remarquable.\n\nUn livre y repose.\n\n## XII — Fin\n\n" +
        file.name,
      { title: file.name.slice(0, -3) },
    ),
}));

function page() {
  document.body.innerHTML = new DOMParser().parseFromString(
    html,
    "text/html",
  ).body.innerHTML;
}

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.stubGlobal("IDBKeyRange", IDBKeyRange);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("# Chapitre")),
  );
  vi.stubEnv("MODE", "demo");
  page();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

it("seeds three annotated books once and respects later edits", async () => {
  const { bootstrapDemo } = await import("../src/demo");
  const { listBooks, readBookmarks, readProgress, removeLocalEdition } =
    await import("../src/storage");
  await bootstrapDemo();
  const books = await listBooks();
  expect(books).toHaveLength(3);
  const recent = books.find(
    (book) => book.title === "Vingt mille lieues sous les mers",
  )!;
  expect(recent.consultedAt).toBeGreaterThan(0);
  expect(recent.progress?.status).toBe("partial");
  const [record] = await readBookmarks(JSON.parse(recent.key)[0]);
  expect(record).toMatchObject({
    highlighted: true,
    selection: { quote: "Le bateau possède une bibliothèque remarquable." },
    note: expect.stringContaining("Nemo"),
  });
  if (!record || record.deleted) throw new Error();
  expect((await readProgress(recent.key)).last).toEqual(record.position);
  expect(document.querySelector("#demo-open-app")?.getAttribute("href")).toBe(
    "https://blacture.blavy.eu/",
  );
  expect(document.querySelector("#library-title")?.textContent).toBe("Démo");
  const drop = new Event("drop", { cancelable: true });
  document.dispatchEvent(drop);
  expect(drop.defaultPrevented).toBe(true);
  await removeLocalEdition(recent.key);
  page();
  await bootstrapDemo();
  expect(await listBooks()).toHaveLength(2);
  expect(fetch).toHaveBeenCalledTimes(3);
});

it("only resets demo storage after confirmation, keeping personal data isolated", async () => {
  vi.stubEnv("MODE", "production");
  const personal = await import("../src/storage");
  await personal.saveEdition(await importMarkdown("# Personnel"));
  vi.stubEnv("MODE", "demo");
  vi.resetModules();
  const demo = await import("../src/storage");
  const { bootstrapDemo } = await import("../src/demo");
  const reload = vi.fn();
  const confirm = vi
    .spyOn(window, "confirm")
    .mockReturnValueOnce(false)
    .mockReturnValueOnce(true);
  await bootstrapDemo(reload);
  const reset = document.querySelector<HTMLButtonElement>("#demo-reset")!;
  reset.click();
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(reload).not.toHaveBeenCalled();
  expect(await demo.listBooks()).toHaveLength(3);
  reset.click();
  await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
  expect(await demo.listBooks()).toHaveLength(0);
  expect(await personal.listBooks()).toMatchObject([{ title: "Personnel" }]);
  page();
  await bootstrapDemo();
  expect(await demo.listBooks()).toHaveLength(3);
});

it("waits for other demo tabs to release storage and resumes reset automatically", async () => {
  const { bootstrapDemo } = await import("../src/demo");
  const reload = vi.fn();
  vi.spyOn(window, "confirm").mockReturnValue(true);
  await bootstrapDemo(reload);
  const otherTab = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("blacture-demo-library");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
  const reset = document.querySelector<HTMLButtonElement>("#demo-reset")!;
  try {
    reset.click();
    await vi.waitFor(() =>
      expect(
        document.querySelector(".demo-actions [role=status]")?.textContent,
      ).toContain("Fermez les autres onglets de démo"),
    );
    expect(reset.disabled).toBe(true);
    expect(reload).not.toHaveBeenCalled();
  } finally {
    otherTab.close();
  }
  await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
});

it("offers retry after unavailable assets", async () => {
  vi.mocked(fetch).mockResolvedValueOnce(new Response("", { status: 404 }));
  const { bootstrapDemo } = await import("../src/demo");
  const ready = bootstrapDemo();
  await vi.waitFor(() =>
    expect(document.querySelector("#demo-retry")).toBeTruthy(),
  );
  document.querySelector<HTMLButtonElement>("#demo-retry")!.click();
  await ready;
  expect(document.querySelector("#demo-retry")).toBeNull();
  const { listBooks } = await import("../src/storage");
  expect(await listBooks()).toHaveLength(3);
});

it("keeps personal import and backup controls out of the tour and honours the chosen style", async () => {
  const { bootstrapDemo } = await import("../src/demo");
  await bootstrapDemo();
  expect(
    document.querySelector("#library-backup-export")?.closest("details")
      ?.hidden,
  ).toBe(true);
  expect(localStorage.getItem("blacture-appearance-style")).toBe("mediblation");
  localStorage.setItem("blacture-appearance-style", "classic");
  page();
  await bootstrapDemo();
  expect(localStorage.getItem("blacture-appearance-style")).toBe("classic");
});

it("refuses bootstrap in the personal app", async () => {
  vi.stubEnv("MODE", "production");
  const { bootstrapDemo } = await import("../src/demo");
  await expect(bootstrapDemo()).rejects.toThrow("Démo désactivée");
  expect(fetch).not.toHaveBeenCalled();
});
