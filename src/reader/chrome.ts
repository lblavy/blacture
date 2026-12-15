interface ReaderChromeControls {
  toolbar: HTMLElement;
  layout: HTMLElement;
  outline: HTMLDetailsElement;
  outlineToggle?: HTMLButtonElement;
  settings: HTMLDetailsElement;
  bookmarks?: HTMLDetailsElement;
  search?: HTMLDetailsElement;
  comparisonLayout?: HTMLDetailsElement;
  splitter?: HTMLElement;
  notifications?: HTMLDetailsElement;
  tabs?: HTMLElement;
}

type ReaderWidth = Pick<MediaQueryList, "matches" | "addEventListener">;

export function mountReaderChrome(
  {
    toolbar,
    layout,
    outline,
    outlineToggle,
    settings,
    bookmarks,
    search,
    comparisonLayout,
    splitter,
    notifications,
    tabs,
  }: ReaderChromeControls,
  width: ReaderWidth | undefined = window.matchMedia?.("(min-width: 52rem)"),
) {
  const menus = [outline, settings, bookmarks, search, comparisonLayout].filter(
    (menu): menu is HTMLDetailsElement => menu !== undefined,
  );

  function reflectOutline() {
    outlineToggle?.setAttribute("aria-expanded", String(outline.open));
    const summary = outline.querySelector("summary");
    if (outlineToggle)
      summary?.setAttribute(
        "aria-label",
        width?.matches
          ? outline.open
            ? "Replier le sommaire"
            : "Déplier le sommaire"
          : "Sommaire",
      );
  }

  function focusWasOnOutline() {
    const focused = document.activeElement;
    return (
      outline.contains(focused) ||
      focused === splitter ||
      focused === outlineToggle
    );
  }

  function placeOutline() {
    const shouldRestoreFocus = focusWasOnOutline();
    const wide = width?.matches === true;
    if (wide) layout.prepend(outline);
    else
      toolbar.insertBefore(
        outline,
        outlineToggle?.nextElementSibling ?? settings,
      );
    outline.open = wide;
    if (outlineToggle) outlineToggle.hidden = !wide;
    reflectOutline();
    const button = (wide && outlineToggle) || outline.querySelector("summary");
    if (shouldRestoreFocus) button?.focus({ preventScroll: true });
  }

  function openMenus() {
    return menus.filter((menu) => menu.open && menu.parentElement === toolbar);
  }

  function closeAndFocus(panel: HTMLDetailsElement) {
    panel.open = false;
    panel.querySelector("summary")?.focus({ preventScroll: true });
  }

  width?.addEventListener("change", placeOutline);
  placeOutline();
  outlineToggle?.addEventListener("click", () => {
    outline.open = !outline.open;
    reflectOutline();
  });
  outline.addEventListener("toggle", reflectOutline);

  for (const menu of menus) {
    menu.addEventListener("toggle", () => {
      if (!menu.open || menu.parentElement !== toolbar) return;
      for (const other of openMenus()) {
        if (other !== menu) other.open = false;
      }
    });
  }
  notifications?.addEventListener("toggle", () => {
    if (notifications.open) for (const menu of openMenus()) menu.open = false;
  });
  outline.addEventListener("click", ({ target }) => {
    if (
      !width?.matches &&
      target instanceof Element &&
      target.closest(".outline-navigation:not(:disabled)")
    )
      closeAndFocus(outline);
  });
  layout.addEventListener("focusin", () => {
    if (toolbar.inert) return;
    if (outline.parentElement === toolbar) outline.open = false;
  });
  tabs?.addEventListener("click", ({ target }) => {
    if (!(target instanceof Element) || !target.closest(".reading-tab-select"))
      return;
    for (const menu of openMenus()) menu.open = false;
  });
  toolbar.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || event.isComposing) return;
    const [menu] = openMenus();
    if (!menu) return;
    event.preventDefault();
    closeAndFocus(menu);
  });
  layout.addEventListener("click", () => {
    if (toolbar.inert) return;
    for (const menu of openMenus()) {
      if (menu.contains(document.activeElement)) closeAndFocus(menu);
      else menu.open = false;
    }
  });
}
