import { afterEach, expect, it, vi } from "vitest";
import page from "../index.html?raw";
import {
  mountDrivePanel,
  type DrivePanelActions,
  type DrivePanelNotice,
  type DrivePanelResult,
} from "../src/sync/drive-panel";

const connected: DrivePanelResult = { state: "connected" };

function fixture(overrides: Partial<DrivePanelActions> = {}) {
  document.body.innerHTML = new DOMParser().parseFromString(
    page,
    "text/html",
  ).body.innerHTML;
  const panel = document.querySelector<HTMLDetailsElement>("#drive-panel")!;
  const actions = {
    prepare: vi.fn<DrivePanelActions["prepare"]>().mockResolvedValue(true),
    authorize: vi
      .fn<DrivePanelActions["authorize"]>()
      .mockResolvedValue(connected),
    disconnect: vi.fn<DrivePanelActions["disconnect"]>().mockResolvedValue(),
    review: vi.fn<DrivePanelActions["review"]>(),
    synchronizeNow: vi.fn(),
    organize: vi
      .fn<DrivePanelActions["organize"]>()
      .mockResolvedValue(connected),
    ...overrides,
  };
  const notice = vi.fn<(notice?: DrivePanelNotice) => void>();
  const mounted = mountDrivePanel(panel, actions, notice);
  const button = (id: string) =>
    document.querySelector<HTMLButtonElement>(`#drive-${id}`)!;
  const status = panel.querySelector<HTMLElement>("#drive-status")!;
  function open() {
    panel.open = true;
    panel.dispatchEvent(new Event("toggle"));
  }
  async function connect() {
    open();
    await vi.waitFor(() => expect(button("connect").disabled).toBe(false));
    button("connect").click();
    await mounted.settled();
  }
  return { panel, actions, mounted, button, status, notice, open, connect };
}

afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("demande confirmation pour ranger les fichiers et permet d’interrompre l’opération", async () => {
  const confirm = vi
    .spyOn(window, "confirm")
    .mockReturnValueOnce(false)
    .mockReturnValueOnce(true);
  const organize = vi
    .fn<DrivePanelActions["organize"]>()
    .mockImplementation(
      (signal) =>
        new Promise((resolve) =>
          signal.addEventListener("abort", () => resolve(connected)),
        ),
    );
  const { button, connect, mounted, status } = fixture({ organize });
  expect(button("organize")?.hidden).toBe(true);
  await connect();
  expect(button("organize").hidden).toBe(true);
  mounted.setOrganizationPending(true);
  button("organize").click();
  expect(confirm).toHaveBeenCalledOnce();
  expect(organize).not.toHaveBeenCalled();
  button("organize").click();
  expect(organize).toHaveBeenCalledOnce();
  expect(button("sync-now").disabled).toBe(true);
  expect(status.textContent).toContain("Rangement");
  button("cancel").click();
  await mounted.settled();
  expect(organize.mock.calls[0]?.[0].aborted).toBe(true);
  expect(status.textContent).toContain("annulée");
  expect(button("organize").disabled).toBe(false);
  mounted.dispose();
});

it("prépare la connexion seulement à l’ouverture et attend un geste pour autoriser", async () => {
  const { actions, open, panel, button, mounted } = fixture();
  expect(panel.hidden).toBe(false);
  expect(actions.prepare).not.toHaveBeenCalled();
  expect(actions.authorize).not.toHaveBeenCalled();
  open();
  expect(actions.prepare).toHaveBeenCalledOnce();
  expect(button("connect").disabled).toBe(true);
  await vi.waitFor(() => expect(button("connect").disabled).toBe(false));
  expect(actions.authorize).not.toHaveBeenCalled();
  button("connect").click();
  expect(actions.authorize).toHaveBeenCalledWith(expect.any(AbortSignal));
  await mounted.settled();
  expect(button("connect").hidden).toBe(true);
  expect(button("disconnect").hidden).toBe(false);
  expect(
    panel.querySelector("#drive-local-book, #drive-sync, #drive-remote-books"),
  ).toBeNull();
});

it("propose de réessayer après un chargement indisponible", async () => {
  const prepare = vi
    .fn<DrivePanelActions["prepare"]>()
    .mockRejectedValueOnce(new Error("erreur de préparation simulée"))
    .mockResolvedValueOnce(false)
    .mockResolvedValue(true);
  const { button, mounted, status } = fixture({ prepare });
  await mounted.prepare();
  await vi.waitFor(() => expect(button("load").hidden).toBe(false));
  expect(status.textContent).toMatch(/indisponible/u);
  expect(button("connect").disabled).toBe(true);
  button("load").click();
  await vi.waitFor(() => expect(button("load").hidden).toBe(false));
  button("load").click();
  await vi.waitFor(() => expect(button("connect").disabled).toBe(false));
  expect(prepare).toHaveBeenCalledTimes(3);
});

it("autorise la synchronisation manuelle seulement quand la connexion est disponible", async () => {
  const { actions, button, connect, mounted, panel } = fixture();
  const synchronize = button("sync-now");
  expect(synchronize.hidden).toBe(true);
  await connect();
  expect(synchronize.hidden).toBe(false);
  expect(synchronize.disabled).toBe(false);

  const online = vi.spyOn(navigator, "onLine", "get");
  try {
    online.mockReturnValue(false);
    window.dispatchEvent(new Event("offline"));
    expect(synchronize.disabled).toBe(true);
    synchronize.click();
    online.mockReturnValue(true);
    window.dispatchEvent(new Event("online"));
    expect(synchronize.disabled).toBe(false);
    panel.inert = true;
    synchronize.click();
    expect(actions.synchronizeNow).not.toHaveBeenCalled();
    panel.inert = false;
    synchronize.click();
    expect(actions.synchronizeNow).toHaveBeenCalledOnce();

    mounted.report({ state: "reconnect" });
    expect(synchronize.hidden).toBe(true);
    expect(button("connect").hidden).toBe(false);
  } finally {
    mounted.dispose();
    online.mockRestore();
  }
});

it("affiche l’activité et bloque un nouveau clic pendant un échange Drive", async () => {
  const { actions, button, connect, mounted, notice, status } = fixture();
  await connect();
  const synchronize = button("sync-now");

  mounted.setSyncActivity("synchronizing");
  expect(status.textContent).toBe("Synchronisation en cours");
  expect(synchronize.getAttribute("aria-disabled")).toBe("true");
  synchronize.click();
  expect(actions.synchronizeNow).not.toHaveBeenCalled();
  expect(notice).toHaveBeenLastCalledWith();

  mounted.setSyncActivity("downloading");
  expect(status.textContent).toBe("Récupération de l’ouvrage");
  const failure = "Une image manque dans Google Drive.";
  mounted.report({ state: "connected", message: failure, notice: failure });
  expect(notice).toHaveBeenLastCalledWith({ message: failure });
  mounted.setSyncActivity();
  expect(status.textContent).toBe(failure);
  expect(synchronize.disabled).toBe(false);
  expect(synchronize.hasAttribute("aria-disabled")).toBe(false);
  mounted.dispose();
});

it("annule le consentement et ignore un résultat OAuth tardif", async () => {
  let authorizeFinished: ((value: DrivePanelResult) => void) | undefined;
  const authorize = vi.fn<DrivePanelActions["authorize"]>().mockImplementation(
    () =>
      new Promise((resolve) => {
        authorizeFinished = resolve;
      }),
  );
  const { button, mounted, open, status } = fixture({ authorize });
  open();
  await vi.waitFor(() => expect(button("connect").disabled).toBe(false));
  button("connect").click();
  const operationSignal = authorize.mock.calls[0]![0];
  expect(button("cancel").hidden).toBe(false);
  mounted.report({ state: "disconnected", message: "État automatique." });
  expect(status.textContent).toContain("Autorisation Google en cours");
  button("cancel").click();
  expect(operationSignal.aborted).toBe(true);
  authorizeFinished?.(connected);
  await mounted.settled();
  expect(status.textContent).toMatch(/annulée/u);
  expect(button("disconnect").hidden).toBe(true);
});

it("propose une reconnexion unique depuis le bandeau, sans transfert manuel", async () => {
  const { actions, notice, mounted, status, panel } = fixture();
  mounted.report({ state: "reconnect", message: "Session expirée." });
  expect(notice).toHaveBeenLastCalledWith({ message: "Session expirée." });
  await mounted.prepare();
  expect(notice).toHaveBeenLastCalledWith({
    message: "Session expirée.",
    resume: expect.any(Function),
    busy: false,
  });
  expect(status.textContent).toBe("Session expirée.");
  panel.inert = true;
  notice.mock.lastCall?.[0]?.resume?.();
  expect(actions.authorize).not.toHaveBeenCalled();
  panel.inert = false;
  notice.mock.lastCall?.[0]?.resume?.();
  expect(actions.authorize).toHaveBeenCalledOnce();
  await mounted.settled();
  expect(notice).toHaveBeenLastCalledWith();
  expect(status.textContent).toBe("Connecté à Google Drive.");
});

it("libère la reprise manuelle après le délai d’une tentative automatique", async () => {
  vi.useFakeTimers();
  const { button, mounted, notice } = fixture();
  mounted.report({ state: "reconnect" });
  await mounted.prepare();
  let attemptedSignal: AbortSignal | undefined;
  const started = mounted.attemptAutomatic((signal) => {
    attemptedSignal = signal;
    return new Promise((resolve) => {
      signal.addEventListener("abort", () => resolve(connected), {
        once: true,
      });
    });
  });
  expect(started).toBe(true);
  expect(button("connect").disabled).toBe(true);
  await vi.advanceTimersByTimeAsync(12_000);
  await mounted.settled();
  expect(attemptedSignal?.aborted).toBe(true);
  expect(button("connect").disabled).toBe(false);
  expect(notice.mock.lastCall?.[0]?.resume).toBeTypeOf("function");
  mounted.dispose();
});

it("efface l’échec de préparation après une reconnexion automatique réussie", async () => {
  const { mounted, notice, status } = fixture({
    prepare: vi.fn().mockResolvedValue(false),
  });
  mounted.report({ state: "reconnect" });
  await mounted.prepare();
  expect(notice).toHaveBeenLastCalledWith({
    message: "Connexion Google indisponible. Vous pouvez réessayer.",
  });
  expect(mounted.attemptAutomatic(async () => connected)).toBe(true);
  await mounted.settled();
  expect(status.textContent).toBe("Connecté à Google Drive.");
  expect(notice).toHaveBeenLastCalledWith();
});

it("présente l’état hors ligne et les exceptions en texte, sans injonction de transfert", async () => {
  const { actions, button, connect, mounted, notice, status } = fixture();
  await connect();
  const message = "Des modifications sont en attente. <img src=tracker>";
  expect(notice).toHaveBeenLastCalledWith();
  expect(button("adopt").hidden).toBe(true);
  mounted.report({
    state: "connected",
    message,
    notice: message,
    canReview: true,
  });
  expect(status.textContent).toBe(message);
  expect(notice).toHaveBeenLastCalledWith({ message });
  mounted.setProgressPending(true);
  mounted.reportActivity("Synchronisation de la bibliothèque…");
  expect(notice).toHaveBeenLastCalledWith({
    message: expect.stringContaining(message),
    progressPending: true,
  });
  expect(button("adopt").hidden).toBe(false);
  button("adopt").click();
  expect(actions.review).toHaveBeenCalledOnce();
  mounted.report(connected);
  expect(button("adopt").hidden).toBe(true);
  expect(notice).toHaveBeenLastCalledWith();
});

it("préserve une erreur OAuth générique, puis enregistre la déconnexion", async () => {
  const authorize = vi
    .fn<DrivePanelActions["authorize"]>()
    .mockRejectedValueOnce(new Error("TLS request diagnostic not shown"))
    .mockResolvedValue({ state: "reconnect", message: "Session expirée." });
  const { actions, button, connect, mounted, notice, status } = fixture({
    authorize,
  });
  await connect();
  expect(status.textContent).toMatch(/impossible/u);
  expect(status.textContent).not.toContain("TLS");
  button("connect").click();
  await mounted.settled();
  expect(status.textContent).toBe("Session expirée.");
  expect(button("connect").textContent).toContain("Reprendre");
  button("disconnect").click();
  await mounted.settled();
  expect(actions.disconnect).toHaveBeenCalledOnce();
  expect(status.textContent).toBe("Google Drive déconnecté.");
  expect(notice).toHaveBeenLastCalledWith();
});
