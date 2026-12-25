import { extractJsonArray } from "./json.ts";
import type { Block } from "./types.ts";

/** 用語集の1エントリ。target === source は「英語のまま保持」を意味する。 */
export interface GlossaryEntry {
  source: string;
  target: string;
}

/** 用語抽出1リクエストに渡す原文の文字数予算。 */
export const GLOSSARY_CHUNK_CHARS = 12000;
/** 用語抽出に使う原文の合計上限。超過時は文書全体から間引いて採す。 */
export const GLOSSARY_TOTAL_CHARS = 48000;

/**
 * システムプロンプトは用語集作成者の役割定義だけに留める。
 * 抽出条件・出力形式は user ロール (buildGlossaryUserPrompt) 側で与える。
 */
export function buildGlossarySystemPrompt(): string {
  return "You are a terminology specialist who builds translation glossaries for academic papers.";
}

/**
 * 用語抽出を依頼する user プロンプトを組み立てる。
 * 原文セグメント(JSON 配列)は <target> タグに格納する。
 */
export function buildGlossaryUserPrompt(
  texts: string[],
  targetLanguage: string,
): string {
  return [
    `Read the text segments sampled from a PDF academic paper, stored as a JSON array inside the <target> tags below, and build a glossary for a translation into ${targetLanguage}.`,
    "",
    "Output rules (MANDATORY):",
    '1. Reply with ONLY a JSON array of objects shaped {"source": string, "target": string}. No markdown fences, no commentary.',
    "2. Extract domain-specific technical terms, method names, coined terms, and named entities that appear in the text and need a consistent rendering.",
    "3. Common words, general vocabulary, and citations must not appear in the list.",
    `4. "target" is the canonical rendering in ${targetLanguage}. If no established translation exists (coined term, product name, proper noun), set "target" to the exact original English string to keep it untranslated.`,
    "5. Do not invent translations. Prefer keeping the English string over guessing.",
    "6. Merge duplicate terms into one entry. Maximum 120 entries.",
    "",
    "The text segments to analyze are stored inside the <target> tags below.",
    "",
    "<target>",
    JSON.stringify(texts),
    "</target>",
  ].join("\n");
}

export function parseGlossaryResponse(raw: string): GlossaryEntry[] {
  const parsed = extractJsonArray(raw);
  const entries: GlossaryEntry[] = [];
  for (const entry of parsed) {
    if (!entry || typeof entry !== "object") continue;
    const source = String((entry as Record<string, unknown>).source ?? "")
      .trim();
    const target = String((entry as Record<string, unknown>).target ?? "")
      .trim();
    if (source.length < 2 || target.length < 1) continue;
    entries.push({ source, target });
  }
  return entries;
}

/** エントリを source の大文字小文字を無視して統合する(後勝ち)。 */
export function mergeGlossary(parts: GlossaryEntry[][]): GlossaryEntry[] {
  const byKey = new Map<string, GlossaryEntry>();
  for (const part of parts) {
    for (const entry of part) {
      byKey.set(entry.source.toLowerCase(), entry);
    }
  }
  return [...byKey.values()];
}

/** 用語集を `- source => target` の箇条書きにする(翻訳プロンプトへの埋め込み用)。 */
export function formatGlossary(entries: GlossaryEntry[]): string {
  return entries.map((e) => `- ${e.source} => ${e.target}`).join("\n");
}

export interface GlossaryCall {
  (system: string, user: string, signal: AbortSignal): Promise<string>;
}

/** 原文群をチャンク化してLLMに用語抽出を依頼し、結果を統合する。 */
export async function extractGlossary(
  call: GlossaryCall,
  texts: string[],
  targetLanguage: string,
  signal: AbortSignal,
): Promise<GlossaryEntry[]> {
  const sampled = sampleTexts(texts, GLOSSARY_TOTAL_CHARS);
  const chunks: string[][] = [];
  let current: string[] = [];
  let currentChars = 0;
  for (const text of sampled) {
    if (
      current.length > 0 &&
      currentChars + text.length > GLOSSARY_CHUNK_CHARS
    ) {
      chunks.push(current);
      current = [];
      currentChars = 0;
    }
    current.push(text);
    currentChars += text.length;
  }
  if (current.length) chunks.push(current);

  const systemPrompt = buildGlossarySystemPrompt();
  const parts: GlossaryEntry[][] = [];
  for (const chunk of chunks) {
    const raw = await call(
      systemPrompt,
      buildGlossaryUserPrompt(chunk, targetLanguage),
      signal,
    );
    parts.push(parseGlossaryResponse(raw));
  }
  return mergeGlossary(parts);
}

/** 合計文字数が上限を超える場合、文書全体から均等に間引いて採す。 */
export function sampleTexts(texts: string[], maxTotalChars: number): string[] {
  const total = texts.reduce((a, t) => a + t.length, 0);
  if (total <= maxTotalChars) return texts;
  const stride = Math.ceil(total / maxTotalChars);
  const out: string[] = [];
  let kept = 0;
  for (let i = 0; i < texts.length; i++) {
    if (i % stride !== 0) continue;
    if (kept + texts[i].length > maxTotalChars) break;
    out.push(texts[i]);
    kept += texts[i].length;
  }
  return out.length > 0 ? out : [texts[0].slice(0, maxTotalChars)];
}

/** 参考文献セクションの見出しに使われる語。 */
const BIBLIOGRAPHY_HEADINGS = new Set([
  "reference",
  "references",
  "references cited",
  "bibliography",
  "works cited",
  "literature cited",
  "cited works",
  "参考文献",
  "引用文献",
  "參考文獻",
  "참고문헌",
  "références",
  "bibliografía",
  "referencias",
  "riferimenti bibliografici",
  "literaturverzeichnis",
  "литература",
]);

/** 見出しの文字列が参考文献セクションの題かどうか。 */
export function isBibliographyHeading(text: string): boolean {
  const t = text.trim()
    .replace(/^[\s\d.)]+/, "")
    .replace(/[\s:：.]+$/, "")
    .toLowerCase();
  return BIBLIOGRAPHY_HEADINGS.has(t);
}

/** 番号付きの文献項目らしい行か(見出しが取れないPDFの保険)。 */
const NUMBERED_ENTRY_RE = /^\s*(?:\[\d+\]|\(\d+\))\s*\S/;

export function looksLikeBibliographyEntry(text: string): boolean {
  const t = text.trim();
  return NUMBERED_ENTRY_RE.test(t) && t.length >= 12;
}

/**
 * 用語抽出に渡す原文を翻訳対象ブロックから集める。
 * 参考文献の項目は論文タイトルを丸ごと用語として拾ってしまうため除外する。
 * タイトルを用語集に入れると「原文のまま保持」の指示が翻訳の指示と矛盾する。
 * 番号の振り方や著者表記は論文ごとに違うので、まずセクション見出しで範囲を
 * 判定し、見出しが取れない場合は番号付き項目の形で判定する。
 */
export function collectGlossaryTexts(blocks: Block[]): string[] {
  const texts: string[] = [];
  let inBibliography = false;
  for (const block of blocks) {
    const text = block.originalText;
    const trimmed = text.trim();
    if (isBibliographyHeading(trimmed)) {
      inBibliography = true;
      continue;
    }
    if (block.kind === "heading") {
      // 参考文献の後に続く付録などは再び用語抽出の対象にする
      inBibliography = false;
      continue;
    }
    if (inBibliography || looksLikeBibliographyEntry(trimmed)) continue;
    if (trimmed.length >= 8) texts.push(text);
  }
  return texts;
}

const CJK_RE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** 用語がテキストの中に語として現れるかどうか。ハイフン・空白の差は無視する。 */
export function glossaryTermAppearsIn(source: string, text: string): boolean {
  const src = source.trim();
  if (src === "") return false;
  if (CJK_RE.test(src)) {
    return text.includes(src) ||
      text.toLowerCase().includes(src.toLowerCase());
  }
  const parts = src.toLowerCase().split(/[\s\-‐‑‒–—_/]+/).filter(
    (p) => p !== "",
  );
  if (parts.length === 0) return false;
  const last = parts[parts.length - 1];
  const tail = /[a-z]$/.test(last) ? "s?" : "";
  const pattern = parts.map(escapeRegExp).join("[\\s\\-‐‑‒–—_]*") + tail;
  const re = new RegExp(`(?<![a-z0-9])${pattern}(?![a-z0-9])`, "i");
  return re.test(text);
}

/**
 * その段落に現れる用語だけを用語集から取り出す。
 * 用語集全体を毎回のプロンプトへ埋め込むと、無関係な用語まで適用されて
 * 訳語が壊れる(表の見出しのような短い語に、それを含む長い複合語の訳語が
 * 当たる場合など)。
 */
export function filterGlossaryForText(
  entries: GlossaryEntry[],
  text: string,
): GlossaryEntry[] {
  if (entries.length === 0) return entries;
  return entries.filter((e) => glossaryTermAppearsIn(e.source, text));
}
