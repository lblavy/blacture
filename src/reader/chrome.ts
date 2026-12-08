interface ReaderChromeControls {
  toolbar: HTMLElement;
  layout: HTMLElement;
  outline: HTMLDetailsElement;
  settings: HTMLDetailsElement;
  bookmarks?: HTMLDetailsElement;
  search?: HTMLDetailsElement;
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
    settings,
    bookmarks,
    search,
    splitter,
    notifications,
    tabs,
  }: ReaderChromeControls,
  width: ReaderWidth | undefined = window.matchMedia?.("(min-width: 52rem)"),
) {
  const menus = [outline, settings];
  if (bookmarks) menus.push(bookmarks);
  if (search) menus.push(search);

  function placeOutline() {
    const focused = document.activeElement;
    const shouldRestoreFocus =
      outline.contains(focused) || focused === splitter;
    if (width?.matches) layout.prepend(outline);
    else toolbar.insertBefore(outline, settings);
    outline.open = width?.matches === true;
    if (shouldRestoreFocus)
      outline.querySelector("summary")?.focus({ preventScroll: true });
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
    for (const menu of openMenus()) {
      if (menu.contains(document.activeElement)) closeAndFocus(menu);
      else menu.open = false;
    }
  });
}
