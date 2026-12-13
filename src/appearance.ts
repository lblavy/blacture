const choices = {
  style: ["classic", "mediblation"],
  mode: ["auto", "day", "night"],
  decor: ["garden", "library", "plain"],
  background: ["wash", "edges", "paper"],
  "text-veil": ["transparent", "opaque"],
} as const;
type Preference = keyof typeof choices;
type Choice<Name extends Preference> = (typeof choices)[Name][number];

const dayStarts = 8;
const nightStarts = 19;
const paletteColors = {
  classic: { day: "#f6f1e6", night: "#24231f" },
  mediblation: { day: "#f6eedd", night: "#26251f" },
};

function readChoice(key: string) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function saveChoice(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // The selection still applies to the current session.
  }
}

function automaticPalette(hour: number) {
  return hour >= dayStarts && hour < nightStarts ? "day" : "night";
}

function timeUntilPaletteChange(now: Date) {
  const hour = now.getHours();
  const next = new Date(now);
  if (hour >= nightStarts) next.setDate(next.getDate() + 1);
  const nextHour = automaticPalette(hour) === "day" ? nightStarts : dayStarts;
  next.setHours(nextHour, 0, 0, 0);
  return next.getTime() - now.getTime();
}

export function mountAppearance(
  controls: Record<Preference, HTMLSelectElement> & {
    backgroundOption: HTMLElement;
    textVeilOption: HTMLElement;
  },
) {
  const root = document.documentElement;
  const themeColor = document.querySelector<HTMLMetaElement>(
    'meta[name="theme-color"]',
  );
  const controller = new AbortController();
  const listeners = { signal: controller.signal };
  let style: Choice<"style"> = "classic";
  let mode: Choice<"mode"> = "auto";
  let background: Choice<"background"> = "wash";
  let textVeil: Choice<"text-veil"> = "transparent";
  let timer: number | undefined;

  function applyPalette() {
    window.clearTimeout(timer);
    const now = new Date();
    const palette = mode === "auto" ? automaticPalette(now.getHours()) : mode;
    root.dataset.appearance = palette;
    if (themeColor) themeColor.content = paletteColors[style][palette];
    if (mode === "auto")
      timer = window.setTimeout(applyPalette, timeUntilPaletteChange(now));
  }

  function applyReadingBackground() {
    const showBackground = style === "mediblation";
    controls.backgroundOption.hidden = !showBackground;
    if (showBackground) root.dataset.readingBackground = background;
    else delete root.dataset.readingBackground;

    const showTextVeil = showBackground && background === "wash";
    controls.textVeilOption.hidden = !showTextVeil;
    if (showTextVeil) root.dataset.readingTextVeil = textVeil;
    else delete root.dataset.readingTextVeil;
  }

  function bind<Name extends Preference>(
    name: Name,
    fallback: Choice<Name>,
    apply: (value: Choice<Name>) => void,
  ) {
    const key = `blacture-appearance-${name}`;
    const control = controls[name];
    const validChoices: readonly Choice<Name>[] = choices[name];
    let current = fallback;

    function render(value: Choice<Name>) {
      current = value;
      control.value = value;
      apply(value);
    }

    function reload() {
      const saved = readChoice(key);
      render(validChoices.find((value) => value === saved) ?? fallback);
    }

    control.addEventListener(
      "change",
      () => {
        const value = validChoices.find((option) => option === control.value);
        if (value === undefined) {
          control.value = current;
          return;
        }
        render(value);
        saveChoice(key, value);
      },
      listeners,
    );
    window.addEventListener(
      "storage",
      (event) => {
        if (event.key === key || event.key === null) reload();
      },
      listeners,
    );
    reload();
  }

  bind("mode", "auto", (value) => {
    mode = value;
    applyPalette();
  });
  bind("decor", "garden", (value) => {
    root.dataset.libraryDecor = value;
  });
  bind("background", "wash", (value) => {
    background = value;
    applyReadingBackground();
  });
  bind("text-veil", "transparent", (value) => {
    textVeil = value;
    applyReadingBackground();
  });
  bind("style", "classic", (value) => {
    style = value;
    root.dataset.appearanceStyle = value;
    applyReadingBackground();
    applyPalette();
  });
  window.addEventListener("focus", applyPalette, listeners);
  window.addEventListener("pageshow", applyPalette, listeners);
  document.addEventListener("visibilitychange", applyPalette, listeners);

  return () => {
    controller.abort();
    window.clearTimeout(timer);
  };
}
