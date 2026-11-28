interface NotificationAction {
  id: string;
  label: string;
  run: () => void;
  disabled?: boolean;
}

interface AppNotification {
  title: string;
  message: string;
  action?: NotificationAction;
}

interface NotificationEntry {
  notice: AppNotification;
  element: HTMLLIElement;
}

function sameAction(previous?: NotificationAction, next?: NotificationAction) {
  if (!previous || !next) return previous === next;
  return (
    previous.id === next.id &&
    previous.label === next.label &&
    previous.run === next.run &&
    previous.disabled === next.disabled
  );
}

function sameNotice(
  previous: AppNotification | undefined,
  next: AppNotification,
) {
  if (!previous) return false;
  return (
    previous.title === next.title &&
    previous.message === next.message &&
    sameAction(previous.action, next.action)
  );
}

function renderNotice(
  { title, message, action }: AppNotification,
  invoke: (run: () => void) => void,
) {
  const item = document.createElement("li");
  item.className = "notification-item";
  const heading = document.createElement("h3");
  heading.textContent = title;
  const body = document.createElement("p");
  body.textContent = message;
  item.append(heading, body);
  if (action) {
    const button = document.createElement("button");
    button.type = "button";
    button.id = action.id;
    button.textContent = action.label;
    button.disabled = action.disabled === true;
    button.addEventListener("click", () => invoke(action.run));
    item.append(button);
  }
  return item;
}

export function mountNotifications(
  details: HTMLDetailsElement,
  toggle: HTMLElement,
  count: HTMLElement,
  list: HTMLElement,
  announcement: HTMLElement,
  focusAfterRemoval: () => void,
) {
  const entries = new Map<string, NotificationEntry>();
  const header = details.closest<HTMLElement>(".site-header");
  if (header && typeof ResizeObserver === "function") {
    const measureHeader = new ResizeObserver(() => {
      const height = header.getBoundingClientRect().height;
      document.body.style.setProperty("--site-header-height", `${height}px`);
    });
    measureHeader.observe(header);
  }

  function updateCount() {
    const size = entries.size;
    const label = size === 1 ? "1 notification" : `${size} notifications`;
    const name = size ? `Notifications (${size})` : "Notifications";
    details.hidden = size === 0;
    if (details.hidden) details.open = false;
    toggle.setAttribute("aria-label", name);
    count.textContent = size ? String(size) : "";
    if (announcement.textContent !== label) announcement.textContent = label;
  }

  function set(id: string, notice?: AppNotification) {
    const current = entries.get(id);
    const active = document.activeElement;
    const focusWasInNotice = current?.element.contains(active);
    if (!notice) {
      if (!current) return;
      current.element.remove();
      entries.delete(id);
    } else {
      if (sameNotice(current?.notice, notice)) return;
      const element = renderNotice(notice, invoke);
      if (current) current.element.replaceWith(element);
      else list.append(element);
      entries.set(id, { notice, element });
    }
    updateCount();
    if (focusWasInNotice || active === toggle) {
      if (details.hidden) focusAfterRemoval();
      else toggle.focus({ preventScroll: true });
    }
  }

  function watchErrors(sources: ReadonlyArray<readonly [HTMLElement, string]>) {
    function refresh() {
      for (const [source, title] of sources) {
        const message = source.textContent?.trim();
        set(
          source.id,
          source.hasAttribute("data-error") && message
            ? { title, message }
            : undefined,
        );
      }
    }
    const observer = new MutationObserver(refresh);
    for (const [source] of sources)
      observer.observe(source, {
        attributes: true,
        attributeFilter: ["data-error"],
        childList: true,
        characterData: true,
        subtree: true,
      });
    refresh();
  }

  function closeWithFocus() {
    details.open = false;
    toggle.focus({ preventScroll: true });
  }

  function invoke(run: () => void) {
    closeWithFocus();
    // OAuth authorization must remain inside the original click gesture.
    run();
  }

  details.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !details.open) return;
    closeWithFocus();
    event.stopPropagation();
  });
  document.addEventListener("click", ({ target }) => {
    if (details.open && target instanceof Node && !details.contains(target)) {
      details.open = false;
    }
  });
  return { set, watchErrors };
}
