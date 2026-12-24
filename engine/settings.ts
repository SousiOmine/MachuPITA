import { dirname, join } from "node:path";
import { mkdir, readFile, writeFile } from "node:fs/promises";

export const PROJECT_ROOT = join(import.meta.dir, "..");

export interface AppPaths {
  dataDir: string;
  fontsDir: string;
}

export function resolveAppPaths(dataDirOverride?: string): AppPaths {
  const home = process.env.USERPROFILE ?? process.env.HOME ?? ".";
  const base = process.env.APPDATA ??
    process.env.XDG_CONFIG_HOME ??
    join(home, ".config");
  return {
    dataDir: dataDirOverride ?? join(base, "machupita"),
    fontsDir: join(PROJECT_ROOT, "assets", "fonts"),
  };
}

export const LANGUAGE_PRESETS = [
  { code: "ja", label: "日本語" },
  { code: "en", label: "English" },
  { code: "zh-CN", label: "簡体字中国語" },
  { code: "zh-TW", label: "繁体字中国語" },
  { code: "ko", label: "한국어" },
  { code: "de", label: "Deutsch" },
  { code: "fr", label: "Français" },
  { code: "es", label: "Español" },
  { code: "pt", label: "Português" },
  { code: "it", label: "Italiano" },
  { code: "ru", label: "Русский" },
] as const;

export type OutputFormat = "mono" | "dual";

export interface Settings {
  provider: string;
  model: string;
  customBaseUrl?: string;
  targetLanguage: string;
  targetLanguageFree?: string;
  outputFormat: OutputFormat;
  concurrency: number;
  maskColor: string;
  minFontScale: number;
}

export const DEFAULT_SETTINGS: Settings = {
  provider: "",
  model: "",
  targetLanguage: "ja",
  outputFormat: "mono",
  concurrency: 3,
  maskColor: "#ffffff",
  minFontScale: 0.55,
};

export class SettingsStore {
  #path: string;
  #cache: Settings | null = null;

  constructor(paths: AppPaths) {
    this.#path = join(paths.dataDir, "settings.json");
  }

  async get(): Promise<Settings> {
    if (this.#cache) return this.#cache;
    try {
      const raw = await readFile(this.#path, "utf8");
      const stored = JSON.parse(raw) as Record<string, unknown>;
      // 1段落1リクエスト化で廃止した batchSizeChars の残骸を読み捨てる。
      delete stored.batchSizeChars;
      this.#cache = { ...DEFAULT_SETTINGS, ...stored } as Settings;
    } catch {
      this.#cache = { ...DEFAULT_SETTINGS };
    }
    return this.#cache;
  }

  async update(patch: Partial<Settings>): Promise<Settings> {
    const current = await this.get();
    const next = { ...current, ...patch };
    await mkdir(dirname(this.#path), { recursive: true });
    await writeFile(this.#path, JSON.stringify(next, null, 2));
    this.#cache = next;
    return next;
  }
}
