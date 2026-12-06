export interface DrivePanelResult {
  state: "connected" | "disconnected" | "reconnect";
  message?: string;
  notice?: string;
  canReview?: boolean;
}

export interface DrivePanelActions {
  prepare(): Promise<boolean>;
  authorize(signal: AbortSignal): Promise<DrivePanelResult>;
  disconnect(): Promise<void>;
  review(): void;
  synchronizeNow(): void;
  organize(signal: AbortSignal): Promise<DrivePanelResult>;
}

export type DriveSyncActivity = "synchronizing" | "downloading" | "organizing";

export const driveSyncActivityLabels: Record<DriveSyncActivity, string> = {
  synchronizing: "Synchronisation en cours",
  downloading: "Récupération de l’ouvrage",
  organizing: "Rangement des fichiers Blacture…",
};

export interface DrivePanelNotice {
  message: string;
  resume?: () => void;
  busy?: boolean;
  progressPending?: boolean;
  waiting?: boolean;
}

const messages: Record<DrivePanelResult["state"], string> = {
  connected: "Connecté à Google Drive.",
  disconnected: "Google Drive déconnecté.",
  reconnect: "Reprenez la connexion à Google Drive.",
};
const unavailable = "Connexion Google indisponible. Vous pouvez réessayer.";
const pendingProgressMessage =
  "Modifications enregistrées sur cet appareil. Synchronisation en attente.";
export const resumeProgressLabel = "Reprendre Google Drive et synchroniser";
const automaticTimeoutMs = 12_000;

export function mountDrivePanel(
  panel: HTMLDetailsElement,
  actions: DrivePanelActions,
  notify?: (notice?: DrivePanelNotice) => void,
) {
  const listeners = new AbortController();
  const { signal } = listeners;

  function element<T extends HTMLElement>(id: string): T {
    const element = panel.querySelector<T>(`#drive-${id}`);
    if (!element) throw new Error(`Élément Drive absent : ${id}`);
    return element;
  }

  const load = element<HTMLButtonElement>("load");
  const connect = element<HTMLButtonElement>("connect");
  const disconnect = element<HTMLButtonElement>("disconnect");
  const synchronize = element<HTMLButtonElement>("sync-now");
  const organize = element<HTMLButtonElement>("organize");
  const cancelButton = element<HTMLButtonElement>("cancel");
  const review = panel.querySelector<HTMLButtonElement>("#drive-adopt");
  const status = element("status");
  let result: DrivePanelResult = { state: "disconnected" };
  let statusMessage = messages.disconnected;
  let syncActivity: DriveSyncActivity | undefined;
  let ready = false;
  let preparing = false;
  let prepareFailed = false;
  let progressPending = false;
  let organizationPending = false;
  let operation: AbortController | undefined;
  let automaticOperation = false;
  let pending = Promise.resolve();

  function renderControls() {
    const { state } = result;
    const connected = state === "connected";
    const busy = Boolean(operation);
    load.hidden = ready || preparing || connected || !prepareFailed;
    connect.hidden = connected || !load.hidden;
    connect.disabled = !ready || busy || !navigator.onLine;
    connect.textContent =
      state === "reconnect" ? resumeLabel() : "Connecter Google Drive";
    disconnect.hidden = state === "disconnected";
    disconnect.disabled = busy;
    cancelButton.hidden = !busy;
    cancelButton.disabled = operation?.signal.aborted === true;
    renderSynchronizeButton();
    renderNotices(busy);
  }

  function renderSynchronizeButton() {
    synchronize.hidden = result.state !== "connected";
    synchronize.disabled =
      synchronize.hidden || !!operation || !navigator.onLine;
    organize.hidden = synchronize.hidden || !organizationPending;
    organize.disabled =
      organize.hidden || synchronize.disabled || syncActivity !== undefined;
    // Keep keyboard focus while the exchange temporarily blocks a second click.
    if (syncActivity) synchronize.setAttribute("aria-disabled", "true");
    else synchronize.removeAttribute("aria-disabled");
  }

  function renderStatus() {
    const message =
      syncActivity && !operation && result.state === "connected"
        ? driveSyncActivityLabels[syncActivity]
        : statusMessage;
    if (status.textContent !== message) status.textContent = message;
  }

  function setStatus(message: string) {
    statusMessage = message;
    renderStatus();
  }

  function renderNotices(busy: boolean) {
    if (review) review.hidden = !result.canReview || busy;
    const notice = currentNotice(busy);
    if (notice) notify?.(notice);
    else notify?.();
  }

  function resumeLabel() {
    return progressPending
      ? resumeProgressLabel
      : "Reprendre la connexion Google Drive";
  }

  function currentNotice(busy: boolean): DrivePanelNotice | undefined {
    const notice = describeNotice();
    if (notice && result.state === "reconnect" && ready && navigator.onLine)
      return { ...notice, resume: authorize, busy };
    return notice;
  }

  function describeNotice(): DrivePanelNotice | undefined {
    const detail = notificationMessage();
    const waiting = !navigator.onLine;
    if (
      !progressPending ||
      (result.state === "connected" && !waiting && !detail)
    )
      return detail ? { message: detail } : undefined;
    const message = [pendingProgressMessage, detail].filter(Boolean).join(" ");
    return { message, progressPending, ...(waiting ? { waiting: true } : {}) };
  }

  function notificationMessage() {
    if (prepareFailed) return unavailable;
    if (result.notice) return result.notice;
    return result.state === "reconnect"
      ? (result.message ?? messages.reconnect)
      : undefined;
  }

  function report(next: DrivePanelResult) {
    if (operation || signal.aborted) return;
    result = next;
    if (next.state === "connected") prepareFailed = false;
    setStatus(next.message ?? messages[next.state]);
    renderControls();
  }

  async function prepare() {
    if (ready || preparing || result.state === "connected") return;
    preparing = true;
    setStatus("Chargement de la connexion Google…");
    renderControls();
    try {
      ready = await actions.prepare();
    } catch {
      ready = false;
    } finally {
      preparing = false;
    }
    if (signal.aborted) return;
    prepareFailed = !ready;
    setStatus(ready ? (result.message ?? messages[result.state]) : unavailable);
    renderControls();
  }

  async function run(
    controller: AbortController,
    task: (signal: AbortSignal) => Promise<DrivePanelResult>,
  ) {
    let next: DrivePanelResult | undefined;
    try {
      next = await task(controller.signal);
    } catch {
      const message =
        "Opération Google Drive impossible. Vous pouvez réessayer.";
      next = {
        ...result,
        message,
        notice: message,
      };
    } finally {
      operation = undefined;
      automaticOperation = false;
      report(
        controller.signal.aborted
          ? { ...result, message: "Opération annulée." }
          : (next ?? result),
      );
    }
  }

  function start(
    message: string,
    task: (signal: AbortSignal) => Promise<DrivePanelResult>,
    automatic = false,
  ) {
    if (operation || signal.aborted) return false;
    const controller = new AbortController();
    operation = controller;
    automaticOperation = automatic;
    setStatus(message);
    renderControls();
    // run invokes the actual GIS call in the original click gesture.
    pending = run(controller, task);
    return true;
  }

  function authorize() {
    if (
      !panel.inert &&
      navigator.onLine &&
      ready &&
      result.state !== "connected"
    )
      start("Autorisation Google en cours…", actions.authorize);
  }

  function cancel() {
    if (!operation || operation.signal.aborted) return;
    operation.abort();
    setStatus("Annulation en cours…");
    renderControls();
  }

  panel.addEventListener(
    "toggle",
    () => {
      if (panel.open) void prepare();
    },
    { signal },
  );
  load.addEventListener("click", () => void prepare(), { signal });
  connect.addEventListener("click", authorize, { signal });
  synchronize.addEventListener(
    "click",
    () => {
      if (
        !panel.inert &&
        !synchronize.disabled &&
        !syncActivity &&
        navigator.onLine
      )
        actions.synchronizeNow();
    },
    { signal },
  );
  organize.addEventListener(
    "click",
    () => {
      if (panel.inert || organize.disabled) return;
      if (
        window.confirm(
          "Déplacer les fichiers Blacture de la racine vers le dossier Blacture ? L’opération peut prendre quelques minutes. Vous pouvez reprendre le rangement après une interruption.",
        )
      )
        start(driveSyncActivityLabels.organizing, actions.organize);
    },
    { signal },
  );
  window.addEventListener("online", renderSynchronizeButton, { signal });
  window.addEventListener("offline", renderSynchronizeButton, { signal });
  review?.addEventListener("click", actions.review, { signal });
  disconnect.addEventListener(
    "click",
    () => {
      if (result.state === "disconnected") return;
      start("Déconnexion…", async () => {
        await actions.disconnect();
        prepareFailed = false;
        return { state: "disconnected" };
      });
    },
    { signal },
  );
  cancelButton.addEventListener("click", cancel, { signal });

  panel.hidden = false;
  report(result);
  if (panel.open) void prepare();
  return {
    prepare,
    cancel,
    cancelAutomatic() {
      if (automaticOperation) cancel();
    },
    attemptAutomatic(task: (signal: AbortSignal) => Promise<DrivePanelResult>) {
      if (panel.inert || result.state !== "reconnect") return false;
      return start(
        "Tentative de reconnexion Google Drive…",
        async (signal) => {
          const timer = window.setTimeout(cancel, automaticTimeoutMs);
          try {
            return await task(signal);
          } finally {
            window.clearTimeout(timer);
          }
        },
        true,
      );
    },
    settled: () => pending,
    report,
    get progressPending() {
      return progressPending;
    },
    setProgressPending(pending: boolean) {
      if (progressPending === pending) return;
      progressPending = pending;
      renderControls();
    },
    setOrganizationPending(pending: boolean) {
      organizationPending = pending;
      renderSynchronizeButton();
    },
    reportActivity(message: string) {
      if (!operation && !signal.aborted) setStatus(message);
    },
    setSyncActivity(activity?: DriveSyncActivity) {
      if (signal.aborted || syncActivity === activity) return;
      syncActivity = activity;
      renderStatus();
      renderSynchronizeButton();
    },
    dispose() {
      listeners.abort();
      operation?.abort();
      panel.hidden = true;
      notify?.();
    },
  };
}
