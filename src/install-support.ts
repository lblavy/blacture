interface InstallControls {
  installButton: HTMLButtonElement;
  installStatus: HTMLElement;
}

interface InstallPromptEvent extends Event {
  prompt(): Promise<unknown>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

function connectInstallPrompt(
  installButton: HTMLButtonElement,
  status: HTMLElement,
  signal: AbortSignal,
) {
  const displayMode = window.matchMedia?.("(display-mode: standalone)");
  let offered: InstallPromptEvent | undefined;
  let prompting = false;
  let accepted = false;

  function updateButton() {
    installButton.hidden =
      !offered || prompting || accepted || displayMode?.matches === true;
  }

  function markAccepted() {
    accepted = true;
    offered = undefined;
    status.textContent = "Installation acceptée par le navigateur.";
    status.removeAttribute("data-error");
    updateButton();
  }

  async function promptInstall() {
    if (!offered || installButton.hidden) return;
    const invitation = offered;
    offered = undefined;
    prompting = true;
    status.removeAttribute("data-error");
    updateButton();
    try {
      await invitation.prompt();
      const { outcome } = await invitation.userChoice;
      if (signal.aborted || accepted) return;
      if (outcome === "accepted") markAccepted();
      else status.textContent = "Installation annulée.";
    } catch {
      if (!signal.aborted && !accepted) {
        status.textContent = "La demande d’installation a échoué.";
        status.setAttribute("data-error", "");
      }
    } finally {
      prompting = false;
      if (!signal.aborted) updateButton();
    }
  }

  window.addEventListener(
    "beforeinstallprompt",
    (event) => {
      if (accepted || displayMode?.matches) return;
      event.preventDefault();
      offered = event as InstallPromptEvent;
      updateButton();
    },
    { signal },
  );
  window.addEventListener("appinstalled", markAccepted, { signal });
  displayMode?.addEventListener("change", updateButton, { signal });
  installButton.addEventListener("click", () => void promptInstall(), {
    signal,
  });
  updateButton();
}

export function startInstallSupport({
  installButton,
  installStatus,
}: InstallControls): () => void {
  const listeners = new AbortController();
  connectInstallPrompt(installButton, installStatus, listeners.signal);
  return () => listeners.abort();
}
