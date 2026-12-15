import { setStatusMessage } from "../status-message";

export interface ComparisonBookCandidate {
  editionKey: string;
  title: string;
  isOpen: boolean;
  section?: string;
}

interface ComparisonBookPickerControls {
  trigger: HTMLButtonElement;
  menu: HTMLDetailsElement;
  dialog: HTMLDialogElement;
  openTabs: HTMLElement;
  library: HTMLElement;
  showLibrary: HTMLButtonElement;
  status: HTMLElement;
  close: HTMLButtonElement;
}

interface ComparisonBookPickerActions {
  listCandidates(): Promise<readonly ComparisonBookCandidate[]>;
  choose(
    candidate: ComparisonBookCandidate,
    signal: AbortSignal,
  ): Promise<void>;
}

interface PickerSession {
  cancellation: AbortController;
  choosing: boolean;
}

export function mountComparisonBookPicker(
  controls: ComparisonBookPickerControls,
  actions: ComparisonBookPickerActions,
) {
  const { dialog, openTabs, library, showLibrary, status, menu } = controls;
  const tabsList = openTabs.querySelector("ul")!;
  const libraryList = library.querySelector("ul")!;
  let session: PickerSession | undefined;

  function isCurrent(current: PickerSession) {
    return session === current && dialog.open;
  }

  function finish(restoreFocus: boolean) {
    session = undefined;
    if (dialog.open) dialog.close();
    if (restoreFocus)
      menu.querySelector("summary")?.focus({ preventScroll: true });
  }

  function close(restoreFocus = true) {
    if (!session) return;
    session.cancellation.abort();
    finish(restoreFocus);
  }

  async function choose(
    current: PickerSession,
    candidate: ComparisonBookCandidate,
  ) {
    if (!isCurrent(current) || current.choosing) return;
    current.choosing = true;
    setStatusMessage(status, "Ouverture de la comparaison…");
    try {
      await actions.choose(candidate, current.cancellation.signal);
      if (isCurrent(current)) finish(true);
    } catch {
      if (isCurrent(current))
        setStatusMessage(
          status,
          "Impossible d’ouvrir cet ouvrage pour le comparer.",
          true,
        );
    } finally {
      current.choosing = false;
    }
  }

  function addCandidate(
    current: PickerSession,
    candidate: ComparisonBookCandidate,
  ) {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = candidate.title;
    if (candidate.section) {
      const section = document.createElement("small");
      section.textContent = candidate.section;
      button.append(" ", section);
    }
    button.addEventListener("click", () => void choose(current, candidate));
    item.append(button);
    (candidate.isOpen ? tabsList : libraryList).append(item);
  }

  async function loadCandidates(current: PickerSession) {
    try {
      const candidates = await actions.listCandidates();
      if (!isCurrent(current)) return;
      for (const candidate of candidates) addCandidate(current, candidate);
      openTabs.hidden = !tabsList.childElementCount;
      library.hidden = !libraryList.childElementCount || !openTabs.hidden;
      showLibrary.hidden = openTabs.hidden || !libraryList.childElementCount;
      setStatusMessage(
        status,
        candidates.length
          ? ""
          : "Aucun autre ouvrage disponible sur cet appareil.",
      );
    } catch {
      if (isCurrent(current))
        setStatusMessage(
          status,
          "Impossible de charger les ouvrages disponibles.",
          true,
        );
    }
  }

  controls.trigger.addEventListener("click", () => {
    if (dialog.open) return;
    close(false);
    const current = { cancellation: new AbortController(), choosing: false };
    session = current;
    menu.open = false;
    openTabs.hidden = library.hidden = showLibrary.hidden = true;
    tabsList.replaceChildren();
    libraryList.replaceChildren();
    setStatusMessage(status, "Chargement des ouvrages…");
    dialog.showModal();
    void loadCandidates(current);
  });
  controls.close.addEventListener("click", () => close());
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    close();
  });
  dialog.addEventListener("close", () => {
    if (!dialog.open) close();
  });
  showLibrary.addEventListener("click", () => {
    library.hidden = false;
    showLibrary.hidden = true;
    libraryList.querySelector("button")?.focus();
  });

  return { close };
}
