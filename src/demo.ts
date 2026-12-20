import "./demo.css";
import {
  FULL_COVERAGE,
  observeReadings,
  READING_TIME_MS,
  setLastConsultation,
  summarizeProgress,
} from "./domain/progress";
import type { ImportedBook, ImportedFragment } from "./import";
import { runImport } from "./import-job";
import {
  catalogProgressSummary,
  indexFromBook,
  isDemoReady,
  markDemoReady,
  saveBookmarkAnnotation,
  saveEdition,
  updateProgress,
} from "./storage";

const examples = [
  { file: "tour", title: "Le Tour du monde en quatre-vingts jours" },
  {
    file: "ile",
    title: "L’Île mystérieuse",
    chapter: "Chapitre XVI",
    note: "Comparer ce portrait de Nemo à celui d’Aronnax dans Vingt mille lieues sous les mers.",
  },
  {
    file: "mer",
    title: "Vingt mille lieues sous les mers",
    chapter: "XI — Le Nautilus",
    note: "Retrouver Nemo dans L’Île mystérieuse, troisième partie.",
  },
];

function findPassage(book: ImportedBook, fragment: ImportedFragment) {
  const template = document.createElement("template");
  template.innerHTML = fragment.html;
  const paragraphs = [
    ...template.content.querySelectorAll<HTMLElement>("p[data-block-id]"),
  ];
  const paragraph =
    paragraphs.find((p) => /bibliothèque/iu.test(p.textContent)) ??
    paragraphs.find((p) => p.textContent.trim().length > 20);
  if (!paragraph) return;
  const quote =
    paragraph.textContent.match(/^[^.!?]{8,180}[.!?]/u)?.[0] ??
    paragraph.textContent.slice(0, 150).trimEnd();
  const position = {
    fragmentId: fragment.id,
    blockId: paragraph.dataset.blockId!,
  };
  return {
    editionId: book.editionId,
    sectionId: fragment.sectionId,
    position,
    title: book.sections.find((section) => section.id === fragment.sectionId)!
      .title,
    excerpt: quote,
    selection: {
      start: { ...position, offset: 0 },
      end: { ...position, offset: quote.length },
      quote,
    },
  };
}

async function annotate(
  book: ImportedBook,
  key: string,
  title: string,
  note: string,
) {
  const chapter = book.sections.find((section) => section.title === title);
  const fragment =
    book.fragments.find((part) => part.sectionId === chapter?.id) ??
    book.fragments[Math.floor(book.fragments.length / 3)]!;
  const target = findPassage(book, fragment);
  const position = target?.position ?? { fragmentId: fragment.id };
  const index = indexFromBook(book);
  const prior = book.fragments.slice(0, book.fragments.indexOf(fragment));
  const samples = prior.flatMap((part) =>
    index.fragments[part.id]!.map((unit) => ({
      unitId: unit.id,
      coverage: FULL_COVERAGE,
      elapsedMs: READING_TIME_MS,
    })),
  );
  await updateProgress(
    key,
    (current) => {
      const state = setLastConsultation(
        index,
        observeReadings(index, current, samples, true),
        position,
      );
      return {
        state,
        summary: catalogProgressSummary(
          summarizeProgress(index, state).book,
          state,
        ),
      };
    },
    { markConsulted: true },
  );
  if (target)
    await saveBookmarkAnnotation(key, target, { note, highlighted: true });
}

async function seed(status: HTMLElement) {
  if (await isDemoReady()) return;
  for (const { file, title, chapter, note } of examples) {
    status.textContent = "Préparation de la démo · " + title;
    const response = await fetch("./demo/" + file + ".md", {
      mode: "same-origin",
      redirect: "error",
      credentials: "omit",
    });
    if (
      !response.ok ||
      response.headers.get("content-type")?.includes("text/html")
    )
      throw new Error("Exemple indisponible");
    const book = await runImport(
      new File([await response.blob()], title + ".md"),
      new AbortController().signal,
      () => {},
    );
    const { key } = await saveEdition(book);
    if (note && chapter) await annotate(book, key, chapter, note);
  }
  await markDemoReady();
}

function removeDemoStore(name: string, status: HTMLElement) {
  return new Promise<void>((resolve, reject) => {
    const deletion = indexedDB.deleteDatabase(name);
    deletion.onblocked = () => {
      status.textContent =
        "Fermez les autres onglets de démo. La réinitialisation reprendra automatiquement.";
    };
    deletion.onerror = () => reject(deletion.error);
    deletion.onsuccess = () => resolve();
  });
}

function exclusive(action: () => Promise<void>) {
  return navigator.locks
    ? navigator.locks.request("blacture-demo-init", action)
    : action();
}

function mountControls(reload: () => void) {
  document.getElementById("library-backup-export")!.closest("details")!.hidden =
    true;
  const options = document.createElement("section");
  options.className = "demo-actions";
  const link = document.createElement("a");
  link.id = "demo-open-app";
  link.href = "https://blacture.blavy.eu/";
  link.textContent = "Ouvrir Blacture avec mes livres";
  const reset = document.createElement("button");
  reset.id = "demo-reset";
  reset.textContent = "Réinitialiser la démo";
  const status = document.createElement("span");
  status.setAttribute("role", "status");
  reset.addEventListener("click", async () => {
    if (
      !window.confirm(
        "Rétablir les trois ouvrages de démonstration ? La progression, les dossiers et les notes de cette démo seront perdus.",
      )
    )
      return;
    reset.disabled = true;
    status.textContent = "Réinitialisation…";
    try {
      await exclusive(async () => {
        await removeDemoStore("blacture-demo-semantic-index", status);
        await removeDemoStore("blacture-demo-library", status);
      });
      reload();
    } catch {
      status.textContent =
        "Réinitialisation impossible. Fermez les autres fenêtres de démo puis réessayez.";
      reset.disabled = false;
    }
  });
  options.append(link, reset, status);
  document.querySelector(".library-tools")!.prepend(options);
}

function showRetry(panel: HTMLElement, status: HTMLElement) {
  status.textContent =
    "Impossible de préparer la démo. Vérifiez votre connexion et l’espace disponible.";
  const retry = document.createElement("button");
  retry.id = "demo-retry";
  retry.textContent = "Réessayer";
  panel.append(retry);
  return new Promise<void>((resolve) =>
    retry.addEventListener(
      "click",
      () => {
        retry.remove();
        resolve();
      },
      { once: true },
    ),
  );
}

export async function bootstrapDemo(
  reload = () => window.location.replace("./"),
) {
  if (import.meta.env.MODE !== "demo") throw new Error("Démo désactivée");
  try {
    if (localStorage.getItem("blacture-appearance-style") === null)
      localStorage.setItem("blacture-appearance-style", "mediblation");
  } catch {
    // The default reader style is still available without local preferences.
  }
  document.title = "Blacture · Démo";
  document.getElementById("library-title")!.textContent = "Démo";
  document.addEventListener("drop", (event) => event.preventDefault());
  document.addEventListener("dragover", (event) => event.preventDefault());
  const panel = document.createElement("div");
  panel.className = "demo-loading";
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  status.textContent = "Ouverture de la démo…";
  panel.append(status);
  document.body.append(panel);
  for (;;) {
    try {
      await exclusive(() => seed(status));
      break;
    } catch {
      await showRetry(panel, status);
    }
  }
  panel.remove();
  mountControls(reload);
}
