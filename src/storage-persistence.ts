import { claimStoragePersistenceAttempt } from "./storage";

interface PersistenceNotice {
  message: string;
  retry: () => void;
  busy?: boolean;
}

const enabled = "Stockage persistant activé.";
const inactive = "Stockage persistant non activé.";
const unsupported = "Ce navigateur ne propose pas le stockage persistant.";
const denied = "Le navigateur n’a pas accordé le stockage persistant.";
const unconfirmed = "Stockage persistant non confirmé par le navigateur.";
const verificationFailed = "Vérification du stockage persistant impossible.";
const requestFailed = "Demande de stockage persistant impossible.";

export function startStoragePersistence(
  status: HTMLElement,
  notify: (notice?: PersistenceNotice) => void,
) {
  const storage = navigator.storage;
  const lifetime = new AbortController();
  const { signal } = lifetime;
  const canCheck = typeof storage?.persisted === "function";
  const canRequest = typeof storage?.persist === "function";
  let running = false;
  let hasBooks = false;

  function report(message: string, offerRetry = false, busy = false) {
    if (signal.aborted) return;
    status.textContent = message;
    if (offerRetry) notify({ message, retry, busy });
    else notify();
  }

  async function requestPermission() {
    let granted: boolean | undefined;
    try {
      granted = await storage.persist();
    } catch {
      // The authoritative state is still worth checking after a rejected request.
    }
    if (await storage.persisted()) report(enabled);
    else report(requestOutcome(granted), true);
  }

  async function request(manual: boolean) {
    if (!manual && !(await claimStoragePersistenceAttempt(signal))) {
      if (await storage.persisted()) report(enabled);
      else report(inactive, true);
      return;
    }
    if (!signal.aborted) await requestPermission();
  }

  async function refresh(manual: boolean) {
    if (running || signal.aborted) return;
    running = true;
    if (manual) report("Demande de stockage persistant en cours…", true, true);
    try {
      if (await storage.persisted()) report(enabled);
      else if (!canRequest) report(unsupported);
      else if (manual || hasBooks) await request(manual);
      else report(inactive);
    } catch {
      report(verificationFailed, canRequest);
    } finally {
      running = false;
    }
  }

  function retry() {
    void refresh(true);
  }

  async function verifyOnFocus() {
    if (running) return;
    try {
      const persisted = await storage.persisted();
      if (running) return;
      if (persisted) report(enabled);
      else if (status.textContent === enabled)
        report(canRequest ? inactive : unsupported, canRequest && hasBooks);
    } catch {
      // A transient check on focus leaves the last confirmed state visible.
    }
  }

  if (canCheck) {
    void refresh(false);
    window.addEventListener("focus", () => void verifyOnFocus(), { signal });
  } else report(unsupported);

  return {
    libraryChanged(populated: boolean) {
      if (!populated || hasBooks || !canCheck) return;
      hasBooks = true;
      void refresh(false);
    },
    dispose: () => lifetime.abort(),
  };
}

function requestOutcome(granted: boolean | undefined) {
  if (granted === undefined) return requestFailed;
  return granted ? unconfirmed : denied;
}
