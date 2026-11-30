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
}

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
  const cancelButton = element<HTMLButtonElement>("cancel");
  const review = panel.querySelector<HTMLButtonElement>("#drive-adopt");
  const status = element("status");
  let result: DrivePanelResult = { state: "disconnected" };
  let ready = false;
  let preparing = false;
  let prepareFailed = false;
  let progressPending = false;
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
    renderNotices(busy);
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
    if (!progressPending) return detail ? { message: detail } : undefined;
    const message = [pendingProgressMessage, detail].filter(Boolean).join(" ");
    const waiting =
      !navigator.onLine || (result.state === "connected" && !detail);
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
    status.textContent = next.message ?? messages[next.state];
    renderControls();
  }

  async function prepare() {
    if (ready || preparing || result.state === "connected") return;
    preparing = true;
    status.textContent = "Chargement de la connexion Google…";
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
    status.textContent = ready
      ? (result.message ?? messages[result.state])
      : unavailable;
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
    status.textContent = message;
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
    status.textContent = "Annulation en cours…";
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
    reportActivity(message: string) {
      if (!operation && !signal.aborted) status.textContent = message;
    },
    dispose() {
      listeners.abort();
      operation?.abort();
      panel.hidden = true;
      notify?.();
    },
  };
}
