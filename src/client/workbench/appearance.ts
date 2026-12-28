import { el } from "./dom.ts";
import { createButton } from "./ui/primitives.ts";

export type WorkbenchTheme = "auto" | "paper" | "night";
export type EditorFontChoice = "editorial" | "sans" | "classic";

export interface AppearancePrefs {
  readonly theme: WorkbenchTheme;
  readonly font: EditorFontChoice;
  readonly fontSize: number;
  readonly measure: number;
}

const STORAGE_KEY = "zhizhang.appearance.v2";
const LEGACY_STORAGE_KEY = "zhizhang.appearance.v1";

const DEFAULT_PREFS: AppearancePrefs = {
  theme: "auto",
  font: "editorial",
  fontSize: 17,
  measure: 680,
};

const FONT_STACKS: Readonly<Record<EditorFontChoice, string>> = {
  editorial: '"Source Han Serif SC", "Noto Serif CJK SC", "Songti SC", "STSong", Georgia, serif',
  sans: '"PingFang SC", "Hiragino Sans GB", "HarmonyOS Sans SC", "Microsoft YaHei", system-ui, sans-serif',
  classic: '"Kaiti SC", "STKaiti", "BiauKai", "FangSong", "STFangsong", serif',
};

const VALID_FONT_SIZES = [15, 16, 17, 18, 20] as const;
const VALID_MEASURES = [
  { value: 680, label: "窄（约 38 字）" },
  { value: 780, label: "适中" },
  { value: 900, label: "宽" },
] as const;

function normalizeTheme(value: unknown): WorkbenchTheme {
  if (value === "night" || value === "dark") return "night";
  if (value === "paper" || value === "light" || value === "ink-paper" || value === "bamboo") return "paper";
  return "auto";
}

function normalizeMeasure(value: unknown): number {
  if (typeof value !== "number") return DEFAULT_PREFS.measure;
  if (value <= 730) return 680;
  if (value <= 860) return 780;
  return 900;
}

function readStoredPrefs(): AppearancePrefs {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY) ?? window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<AppearancePrefs & { theme?: string }>;
    const theme = normalizeTheme(parsed.theme);
    const font: EditorFontChoice =
      parsed.font === "editorial" || parsed.font === "sans" || parsed.font === "classic"
        ? parsed.font
        : DEFAULT_PREFS.font;
    const fontSize =
      typeof parsed.fontSize === "number" && (VALID_FONT_SIZES as readonly number[]).includes(parsed.fontSize)
        ? parsed.fontSize
        : DEFAULT_PREFS.fontSize;
    const measure = normalizeMeasure(parsed.measure);
    return { theme, font, fontSize, measure };
  } catch {
    return DEFAULT_PREFS;
  }
}

function savePrefs(prefs: AppearancePrefs): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota / privacy mode failures.
  }
}

function resolveColorScheme(raw: unknown): "light" | "dark" | null {
  if (raw === "dark" || raw === "night") return "dark";
  if (raw === "light" || raw === "paper" || raw === "ink-paper" || raw === "bamboo") return "light";
  return null;
}

export function createAppearanceController(options: {
  readonly toggleButton: HTMLButtonElement;
  readonly popover: HTMLElement;
}) {
  let prefs = readStoredPrefs();
  let hostColorScheme: "light" | "dark" | null = resolveColorScheme(
    new URLSearchParams(window.location.search).get("theme"),
  );
  const mediaQuery =
    typeof window.matchMedia === "function" ? window.matchMedia("(prefers-color-scheme: dark)") : null;

  function effectiveTheme(): "paper" | "night" {
    if (prefs.theme === "paper" || prefs.theme === "night") return prefs.theme;
    if (hostColorScheme) return hostColorScheme === "dark" ? "night" : "paper";
    return mediaQuery?.matches ? "night" : "paper";
  }

  function apply(): void {
    const root = document.documentElement;
    const resolved = effectiveTheme();
    root.dataset.theme = resolved === "night" ? "night" : "paper";
    root.dataset.themeMode = prefs.theme;
    root.style.setProperty("--editor-font-family", FONT_STACKS[prefs.font]);
    root.style.setProperty("--editor-font-size", `${prefs.fontSize}px`);
    root.style.setProperty("--editor-measure", `${prefs.measure}px`);
    paintPopover();
  }

  function update(patch: Partial<AppearancePrefs>): void {
    prefs = { ...prefs, ...patch };
    savePrefs(prefs);
    apply();
  }

  function paintPopover(): void {
    const pop = options.popover;
    pop.replaceChildren();

    const makeGroup = (title: string, buttons: readonly HTMLButtonElement[]): HTMLElement => {
      const section = el("div", { className: "appearance-group" });
      section.append(el("span", { className: "field-label", text: title }));
      const row = el("div", { className: "actions" });
      row.append(...buttons);
      section.append(row);
      return section;
    };

    const themeChoices: readonly { id: WorkbenchTheme; label: string }[] = [
      { id: "paper", label: "浅纸" },
      { id: "night", label: "夜炭" },
      { id: "auto", label: "跟随宿主" },
    ];
    const themeButtons = themeChoices.map((item) =>
      createButton({
        label: item.label,
        variant: "ghost",
        size: "sm",
        active: prefs.theme === item.id,
        pressed: prefs.theme === item.id,
        className: "appearance-choice",
        dataset: { swatch: item.id },
        onClick: () => update({ theme: item.id }),
      }),
    );

    const fontChoices: readonly { id: EditorFontChoice; label: string }[] = [
      { id: "editorial", label: "宋体" },
      { id: "sans", label: "黑体" },
      { id: "classic", label: "楷体" },
    ];
    const fontButtons = fontChoices.map((item) =>
      createButton({
        label: item.label,
        variant: "ghost",
        size: "sm",
        active: prefs.font === item.id,
        pressed: prefs.font === item.id,
        className: "appearance-choice",
        onClick: () => update({ font: item.id }),
      }),
    );

    const sizeButtons = VALID_FONT_SIZES.map((size) =>
      createButton({
        label: `${size}px`,
        variant: "ghost",
        size: "sm",
        active: prefs.fontSize === size,
        pressed: prefs.fontSize === size,
        className: "appearance-choice tabular",
        onClick: () => update({ fontSize: size }),
      }),
    );

    const measureButtons = VALID_MEASURES.map((item) =>
      createButton({
        label: item.label,
        variant: "ghost",
        size: "sm",
        active: prefs.measure === item.value,
        pressed: prefs.measure === item.value,
        className: "appearance-choice",
        onClick: () => update({ measure: item.value }),
      }),
    );

    pop.append(
      makeGroup("纸面明暗", themeButtons),
      makeGroup("正文字体", fontButtons),
      makeGroup("正文字号", sizeButtons),
      makeGroup("正文行宽", measureButtons),
    );
  }

  function close(): void {
    options.popover.hidden = true;
    options.toggleButton.setAttribute("aria-expanded", "false");
  }

  function open(): void {
    paintPopover();
    options.popover.hidden = false;
    options.toggleButton.setAttribute("aria-expanded", "true");
  }

  options.toggleButton.addEventListener("click", (event) => {
    event.stopPropagation();
    if (options.popover.hidden) open();
    else close();
  });

  document.addEventListener("click", (event) => {
    if (options.popover.hidden) return;
    const target = event.target as Node | null;
    if (target && !options.popover.contains(target) && !options.toggleButton.contains(target)) {
      close();
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !options.popover.hidden) {
      close();
      options.toggleButton.focus();
    }
  });

  mediaQuery?.addEventListener?.("change", () => {
    if (prefs.theme === "auto") apply();
  });

  window.addEventListener("message", (event) => {
    const data = event.data as
      | {
          type?: string;
          theme?: unknown;
          colorScheme?: unknown;
          tokens?: Record<string, string>;
        }
      | null
      | undefined;
    if (!data || typeof data !== "object") return;
    if (
      data.type === "dsh:theme" ||
      data.type === "zhizhang:host-theme" ||
      data.type === "theme-change"
    ) {
      const nextScheme = resolveColorScheme(data.colorScheme ?? data.theme);
      if (nextScheme) {
        hostColorScheme = nextScheme;
        if (prefs.theme === "auto") apply();
      }
      if (data.tokens && typeof data.tokens === "object") {
        const hostSize = data.tokens["--dsh-content-font-size"];
        if (hostSize && /^\d+(?:\.\d+)?px$/u.test(hostSize)) {
          const parsed = Math.round(Number.parseFloat(hostSize));
          if (parsed >= 14 && parsed <= 22 && prefs.theme === "auto") {
            document.documentElement.style.setProperty("--editor-font-size", `${parsed}px`);
          }
        }
      }
    }
  });

  apply();
  return {
    apply,
    close,
    getPrefs: () => prefs,
  };
}
