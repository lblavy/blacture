import {
  bindDriveAccount,
  clearDisconnectedDriveSessions,
  hasPendingDriveProgress,
  readDriveEnablement,
  readDriveBinding,
  setDriveAutomaticReconnect,
  setDriveEnabled,
} from "../storage";
import {
  createDriveLibrary,
  DriveEditionRenderConflict,
  type ConnectedDrive,
  type DriveReplacementReview,
} from "./drive-library";
import {
  mountDrivePanel,
  type DrivePanelNotice,
  type DrivePanelResult,
  type DriveSyncActivity,
} from "./drive-panel";
import { createDriveSession } from "./drive-session";
import {
  createDriveTransport,
  DriveHttpError,
  DriveSharedFolderError,
} from "./drive-transport";

const lockName = "blacture-drive";
const backgroundInterval = 60_000;
const progressInterval = 5_000;
const offline =
  "Hors ligne. Les modifications locales seront synchronisées à la reconnexion.";
const needsAuthorization =
  "Reprenez la connexion Google Drive pour synchroniser.";
const needsActivation =
  "Activez la synchronisation de toute la bibliothèque dans les paramètres Google Drive.";
const retryManually =
  "La reconnexion automatique n’a pas abouti. Reprenez la connexion Google Drive.";
const conflictMessage =
  "Des éditions concurrentes demandent une vérification. Les copies sont conservées.";

const knownErrors = new Map([
  [
    "Ce profil Blacture est associé à un autre compte Google Drive.",
    "Ce profil est associé à un autre compte Drive. Choisissez le compte associé.",
  ],
  [
    "Compte Google Drive différent du compte associé à cette installation.",
    "Ce profil est associé à un autre compte Drive. Choisissez le compte associé.",
  ],
  [
    "Une autre édition de cet ouvrage est déjà présente dans la bibliothèque.",
    conflictMessage,
  ],
  [
    "L’ouvrage associé manque dans Google Drive.",
    "Un ouvrage synchronisé manque dans Google Drive. La copie locale est conservée.",
  ],
  [
    "Le lot de progression utilise un index de lecture différent.",
    "Les passages de cette édition diffèrent entre appareils. La progression locale est conservée.",
  ],
]);

function failure(error: unknown): string {
  if (error instanceof DriveSharedFolderError) return error.message;
  if (error instanceof DriveEditionRenderConflict)
    return `Conflit de rendu pour « ${error.title} ». Drive est connecté et les copies sont conservées.`;
  if (error instanceof DriveHttpError) {
    if (error.status === 403)
      return "Google Drive refuse l’accès ou le quota est atteint. Les données locales sont conservées.";
    if (error.status === 429)
      return "Google Drive limite les requêtes. Une nouvelle tentative est prévue.";
  }
  return (
    (error instanceof Error ? knownErrors.get(error.message) : undefined) ??
    "Synchronisation impossible. Les données locales sont conservées."
  );
}

export function startDriveController(
  panelElement: HTMLDetailsElement,
  clientId: string,
  refreshCatalog: () => void,
  notify?: (notice?: DrivePanelNotice) => void,
  onSyncActivity?: (activity?: DriveSyncActivity) => void,
) {
  const session = createDriveSession(clientId);
  const transport = createDriveTransport();
  const library = createDriveLibrary(transport);
  let accountId: string | undefined;
  let bindingId: string | undefined;
  let everBound = false;
  let syncEnabled = false;
  let preferenceGeneration = 0;
  let automaticAtStartup = false;
  let automaticAttempted = false;
  let automaticPreparing = false;
  let preferenceWrite: Promise<void> | undefined;
  let selectAccount = false;
  let frozen = false;
  let organizing = false;
  let organizationCheck: AbortController | undefined;
  let queued = false;
  let timer: number | undefined;
  let progressTimer: number | undefined;
  let pendingCheck: Promise<void> | undefined;
  let repeatPendingCheck = false;
  let background:
    { controller: AbortController; task: Promise<void> } | undefined;
  let syncActivity: DriveSyncActivity | undefined;
  let replacementReview: DriveReplacementReview | undefined;
  let approvedReview: DriveReplacementReview | undefined;
  const preferences =
    typeof BroadcastChannel === "function"
      ? new BroadcastChannel("blacture-drive-preferences")
      : undefined;
  const automaticSetting = panelElement.querySelector<HTMLElement>(
    "#drive-auto-reconnect-setting",
  )!;
  const automaticToggle = panelElement.querySelector<HTMLInputElement>(
    "#drive-auto-reconnect",
  )!;

  function clearTimer() {
    window.clearTimeout(timer);
    timer = undefined;
    window.clearTimeout(progressTimer);
    progressTimer = undefined;
  }

  function forget() {
    session.forget();
    cancelOrganizationCheck();
    panel.setOrganizationPending(false);
    accountId = undefined;
    replacementReview = undefined;
    approvedReview = undefined;
    queued = false;
    clearTimer();
    abortExchange();
  }

  function disableSync() {
    forget();
    syncEnabled = false;
    automaticAtStartup = false;
    showAutomaticPreference(false);
    panel.setProgressPending(false);
  }

  async function disconnect() {
    disableSync();
    const disabled = await setDriveEnabled(false);
    preferenceGeneration = disabled.generation;
    preferences?.postMessage("disabled");
    await purgeDisconnectedSessions(disabled.generation);
  }

  async function purgeDisconnectedSessions(generation: number) {
    await navigator.locks.request(lockName, {}, () =>
      clearDisconnectedDriveSessions(generation),
    );
  }

  function reconnect(message = needsAuthorization): DrivePanelResult {
    forget();
    return {
      state: syncEnabled ? "reconnect" : "disconnected",
      message,
      notice: message,
    };
  }

  function interruptedAuthorization(
    popupUnavailable: boolean,
  ): DrivePanelResult {
    const state = syncEnabled ? "reconnect" : "disconnected";
    if (popupUnavailable) {
      const message =
        "Impossible d’ouvrir la fenêtre Google. Vérifiez que le navigateur autorise les fenêtres pour Blacture.";
      return { state, message, notice: message };
    }
    return {
      state,
      message:
        "Autorisation Google Drive interrompue. La lecture locale reste disponible.",
      ...(!syncEnabled && everBound && preferenceGeneration === 0
        ? { notice: needsActivation }
        : {}),
    };
  }

  function connection(signal: AbortSignal): ConnectedDrive | undefined {
    const credential = session.active();
    if (!credential || !accountId) return undefined;
    return { auth: { token: credential.token, signal }, accountId };
  }

  async function acceptAuthorization(
    verified: string,
    signal: AbortSignal,
    generation: number,
    automatic: boolean,
  ) {
    if (automatic) {
      const valid = await automaticPreferenceStillEnabled(generation);
      signal.throwIfAborted();
      if (!valid) return false;
      if (!bindingId || verified !== bindingId)
        throw new Error(
          "Compte Google Drive différent du compte associé à cette installation.",
        );
    } else {
      await bindDriveAccount(verified);
      signal.throwIfAborted();
      const state = await setDriveEnabled(true, signal, generation);
      automaticToggle.checked = state.automaticReconnect === true;
    }
    return true;
  }

  function authorizationPrompt(automatic: boolean) {
    if (automatic) return "none" as const;
    return everBound && !selectAccount ? "" : "select_account";
  }

  async function authorize(
    signal: AbortSignal,
    automatic = false,
  ): Promise<DrivePanelResult> {
    const generation = preferenceGeneration;
    const cancel = () => session.forget();
    signal.addEventListener("abort", cancel, { once: true });
    try {
      const result = await session.authorize(authorizationPrompt(automatic));
      if (result.kind !== "authorized") {
        return automatic
          ? reconnect(retryManually)
          : interruptedAuthorization(result.kind === "popup-unavailable");
      }
      signal.throwIfAborted();
      const credential = session.active();
      if (!credential) return reconnect();
      const verified = await library.connect({
        token: credential.token,
        signal,
      });
      const accepted = await acceptAuthorization(
        verified.accountId,
        signal,
        generation,
        automatic,
      );
      if (!accepted) return reconnect(retryManually);
      signal.throwIfAborted();
      accountId = verified.accountId;
      bindingId = verified.accountId;
      syncEnabled = true;
      everBound = true;
      selectAccount = false;
      automaticSetting.hidden = false;
      refreshOrganization();
      schedule();
      return { state: "connected" };
    } catch (error) {
      const current = await readDriveEnablement().catch(() => undefined);
      if (current && current.generation !== generation) {
        preferenceGeneration = current.generation;
        disableSync();
        return { state: "disconnected" };
      }
      selectAccount = true;
      return reconnect(failure(error));
    } finally {
      signal.removeEventListener("abort", cancel);
    }
  }

  function automaticPreferenceStillEnabled(generation: number) {
    return readDriveEnablement().then(
      (state) =>
        state.enabled &&
        state.automaticReconnect === true &&
        state.generation === generation,
    );
  }

  function showAutomaticPreference(enabled: boolean) {
    automaticSetting.hidden = !syncEnabled;
    automaticToggle.checked = enabled;
    if (!enabled) {
      automaticAtStartup = false;
      panel.cancelAutomatic();
    }
  }

  async function saveAutomaticPreference() {
    const previous = !automaticToggle.checked;
    const chosen = automaticToggle.checked;
    automaticToggle.disabled = true;
    if (!chosen) {
      automaticAtStartup = false;
      panel.cancelAutomatic();
    }
    try {
      const state = await setDriveAutomaticReconnect(
        chosen,
        preferenceGeneration,
      );
      showAutomaticPreference(state.automaticReconnect === true);
      preferences?.postMessage("auto-reconnect");
    } catch {
      showAutomaticPreference(previous);
      panel.reportActivity("Impossible d’enregistrer ce choix de reconnexion.");
    } finally {
      automaticToggle.disabled = false;
    }
  }

  function canAttemptAutomatic() {
    return (
      automaticAtStartup &&
      !automaticAttempted &&
      !!bindingId &&
      syncEnabled &&
      !accountId &&
      !frozen &&
      navigator.onLine &&
      !document.hidden
    );
  }

  async function attemptAutomatic() {
    if (automaticPreparing || !canAttemptAutomatic()) return;
    automaticPreparing = true;
    try {
      const prepared = await session.prepare();
      if (!canAttemptAutomatic()) return;
      const enabled =
        await automaticPreferenceStillEnabled(preferenceGeneration);
      if (!canAttemptAutomatic()) return;
      automaticAttempted = true;
      if (prepared && enabled)
        panel.attemptAutomatic((signal) => authorize(signal, true));
    } catch {
      automaticAttempted = true;
    } finally {
      automaticPreparing = false;
    }
  }

  function review() {
    const pending = replacementReview;
    if (!pending || !accountId) return;
    if (
      !window.confirm(
        `Mettre à jour « ${pending.title} » ? La sauvegarde précédente sera remplacée par l’édition présente sur cet appareil. Exportez la sauvegarde précédente depuis le menu de l’ouvrage pour la conserver avant de confirmer.`,
      )
    )
      return;
    approvedReview = pending;
    schedule();
  }

  const startup = initialize();
  const panel = mountDrivePanel(
    panelElement,
    {
      async prepare() {
        await startup;
        return session.prepare();
      },
      authorize,
      disconnect,
      review,
      synchronizeNow: () => run(true),
      organize,
    },
    notify,
  );
  automaticToggle.addEventListener("change", () => {
    if (!syncEnabled || frozen || preferenceWrite) return;
    preferenceWrite = saveAutomaticPreference().finally(() => {
      preferenceWrite = undefined;
    });
  });

  function reportProblem(message: string, canReview = false) {
    panel.report({ state: "connected", message, notice: message, canReview });
  }

  function showResult(
    result: Awaited<ReturnType<typeof library.synchronizeAll>>,
  ) {
    replacementReview = result.review;
    if (result.failure) reportProblem(failure(result.failure), !!result.review);
    else if (result.review)
      reportProblem(
        `Une mise à jour de « ${result.review.title} » attend votre confirmation pour préserver la sauvegarde locale.`,
        true,
      );
    else if (result.conflicts) reportProblem(conflictMessage);
    else
      panel.report({
        state: "connected",
        message: "Bibliothèque et progression synchronisées.",
      });
  }

  function setSyncActivity(activity?: DriveSyncActivity) {
    if (activity === syncActivity) return;
    syncActivity = activity;
    panel.setSyncActivity(activity);
    onSyncActivity?.(activity);
  }

  function abortExchange() {
    background?.controller.abort();
    setSyncActivity();
  }

  function cancelOrganizationCheck() {
    organizationCheck?.abort();
    organizationCheck = undefined;
  }

  function refreshOrganization() {
    if (frozen || organizing || organizationCheck || !navigator.onLine) return;
    const controller = new AbortController();
    const current = connection(controller.signal);
    if (!current) return;
    organizationCheck = controller;
    void transport
      .hasRootFiles(current.auth)
      .then((pending) => {
        if (!controller.signal.aborted) panel.setOrganizationPending(pending);
      })
      .catch(() => {})
      .finally(() => {
        if (organizationCheck === controller) organizationCheck = undefined;
      });
  }

  async function organize(signal: AbortSignal): Promise<DrivePanelResult> {
    organizing = true;
    cancelOrganizationCheck();
    try {
      return await navigator.locks.request(lockName, { signal }, async () => {
        signal.throwIfAborted();
        if (!(await readDriveEnablement()).enabled)
          return { state: "disconnected" };
        const current = connection(signal);
        if (!current) return reconnect();
        setSyncActivity("organizing");
        const moved = await transport.organizeFiles(current.auth);
        signal.throwIfAborted();
        panel.setOrganizationPending(false);
        return {
          state: "connected",
          message:
            moved === 0
              ? "Aucun fichier Blacture à ranger à la racine."
              : moved === 1
                ? "1 fichier Blacture déplacé."
                : `${moved} fichiers Blacture déplacés.`,
        };
      });
    } catch (error) {
      if (signal.aborted) throw error;
      if (error instanceof DriveHttpError && error.status === 401)
        return reconnect();
      const notice =
        error instanceof DriveSharedFolderError
          ? error.message
          : "Rangement interrompu. Relancez le rangement pour continuer.";
      return { state: "connected", message: notice, notice };
    } finally {
      organizing = false;
      setSyncActivity();
      if (queued) schedule();
    }
  }

  async function synchronize(signal: AbortSignal, manual: boolean) {
    await navigator.locks.request(
      lockName,
      manual ? { signal } : { ifAvailable: true },
      async (lock) => {
        if (!lock || signal.aborted) return;
        if (!(await readDriveEnablement()).enabled) {
          disableSync();
          panel.report({ state: "disconnected" });
          return;
        }
        const current = connection(signal);
        if (!current) {
          panel.report(reconnect());
          refreshPendingProgress();
          return;
        }
        const reviewed = approvedReview;
        approvedReview = undefined;
        setSyncActivity("synchronizing");
        let changed = false;
        try {
          const result = await library.synchronizeAll(current, {
            ...(reviewed ? { reviewed } : {}),
            canReplace: () =>
              document.getElementById("reader")?.hidden !== false,
            localChanged() {
              changed = true;
            },
            progressApplied: refreshCatalog,
            downloadActivity(active) {
              if (!signal.aborted)
                setSyncActivity(active ? "downloading" : "synchronizing");
            },
            editionInstalled: refreshCatalog,
          });
          if (!signal.aborted) showResult(result);
        } finally {
          if (changed) refreshCatalog();
          if (panel.progressPending) refreshPendingProgress();
        }
      },
    );
  }

  function canRun() {
    return (
      !frozen &&
      accountId !== undefined &&
      !background &&
      !organizing &&
      navigator.onLine &&
      !document.hidden
    );
  }

  function run(manual = false) {
    if (!manual) timer = undefined;
    if (!canRun()) return;
    if (manual) clearTimer();
    if (!session.active()) {
      panel.report(reconnect());
      refreshPendingProgress();
      return;
    }
    queued = false;
    const controller = new AbortController();
    const { signal } = controller;
    const task = synchronize(signal, manual)
      .catch((error: unknown) => {
        if (signal.aborted) return;
        if (error instanceof DriveHttpError && error.status === 401) {
          panel.report(reconnect());
          refreshPendingProgress();
        } else reportProblem(failure(error));
      })
      .finally(() => {
        background = undefined;
        setSyncActivity();
        if (queued) schedule();
      });
    background = { controller, task };
    if (manual) setSyncActivity("synchronizing");
  }

  function schedule() {
    if (frozen || !accountId || !navigator.onLine || document.hidden) return;
    if (!session.active()) {
      panel.report(reconnect());
      refreshPendingProgress();
      return;
    }
    queued = true;
    if (!background && !organizing && timer === undefined)
      timer = window.setTimeout(run, 60);
  }

  function progressChanged() {
    if (!session.active() || !navigator.onLine) {
      if (!panel.progressPending) refreshPendingProgress();
      schedule();
      return;
    }
    if (!accountId || progressTimer !== undefined) return;
    progressTimer = window.setTimeout(() => {
      progressTimer = undefined;
      schedule();
    }, progressInterval);
  }

  function onOffline() {
    clearTimer();
    cancelOrganizationCheck();
    abortExchange();
    panel.cancelAutomatic();
    if (organizing) panel.cancel();
    if (accountId) reportProblem(offline);
    else if (syncEnabled) panel.report({ state: "reconnect", notice: offline });
    refreshPendingProgress();
  }

  async function initialize() {
    const [binding, enabled] = await Promise.all([
      readDriveBinding(),
      readDriveEnablement(),
    ]);
    bindingId = binding;
    everBound = Boolean(binding);
    preferenceGeneration = enabled.generation;
    syncEnabled = everBound && enabled.enabled;
    automaticAtStartup = syncEnabled && enabled.automaticReconnect === true;
    showAutomaticPreference(automaticAtStartup);
  }

  function refreshPendingProgress() {
    if (!syncEnabled || !bindingId || frozen) return;
    if (pendingCheck) {
      repeatPendingCheck = true;
      return;
    }
    const generation = preferenceGeneration;
    pendingCheck = hasPendingDriveProgress(bindingId)
      .catch(() => undefined)
      .then((pending) => {
        if (
          pending !== undefined &&
          syncEnabled &&
          generation === preferenceGeneration &&
          !frozen
        )
          panel.setProgressPending(pending);
      })
      .finally(() => {
        pendingCheck = undefined;
        if (!repeatPendingCheck) return;
        repeatPendingCheck = false;
        refreshPendingProgress();
      });
  }

  function onReturn() {
    if (document.hidden || frozen) return;
    void attemptAutomatic();
    if (panel.progressPending || !session.active() || !navigator.onLine)
      refreshPendingProgress();
    schedule();
  }

  window.addEventListener("online", () => {
    if (syncEnabled && !accountId) {
      panel.report({ state: "reconnect" });
      void panel.prepare();
    }
    if (panelElement.closest("dialog")?.open) refreshOrganization();
    onReturn();
  });
  window.addEventListener("offline", onOffline);
  preferences?.addEventListener("message", ({ data }) => {
    if (data === "auto-reconnect") {
      void readDriveEnablement()
        .then((state) =>
          showAutomaticPreference(state.automaticReconnect === true),
        )
        .catch(() => {});
      return;
    }
    if (data !== "disabled") return;
    panel.cancel();
    disableSync();
    void Promise.all([panel.settled(), readDriveEnablement()])
      .then(([, available]) => {
        preferenceGeneration = available.generation;
        panel.report({ state: "disconnected" });
      })
      .catch(() => panel.report({ state: "disconnected" }));
  });
  window.addEventListener("focus", onReturn);
  document.addEventListener("visibilitychange", onReturn);
  window.setInterval(onReturn, backgroundInterval);
  void startup
    .then(() => {
      if (!syncEnabled) {
        // A previous tab may have closed before its disconnect cleanup took the lock.
        if (everBound && navigator.locks)
          void purgeDisconnectedSessions(preferenceGeneration).catch(() => {});
        if (everBound && preferenceGeneration === 0)
          panel.report({
            state: "disconnected",
            message: needsActivation,
            notice: needsActivation,
          });
        return;
      }
      if (accountId) return;
      panel.report({
        state: "reconnect",
        message: navigator.onLine ? needsAuthorization : offline,
        ...(!navigator.onLine ? { notice: offline } : {}),
      });
      if (navigator.onLine) void panel.prepare();
      void attemptAutomatic();
      refreshPendingProgress();
    })
    .catch(() => {
      const message = "Impossible de lire l’état local de Google Drive.";
      panel.report({
        state: "disconnected",
        message,
        notice: message,
      });
    });

  return {
    refreshLocal: onReturn,
    refreshOrganization,
    progressChanged,
    async settleForUpdate() {
      frozen = true;
      panelElement.inert = true;
      clearTimer();
      cancelOrganizationCheck();
      abortExchange();
      panel.cancel();
      await Promise.all([background?.task, panel.settled(), preferenceWrite]);
      return () => {
        frozen = false;
        panelElement.inert = false;
        onReturn();
      };
    },
  };
}
