export function setStatusMessage(
  status: HTMLElement,
  message: string,
  failed = false,
) {
  if (status.textContent !== message) status.textContent = message;
  status.toggleAttribute("data-error", failed);
}
