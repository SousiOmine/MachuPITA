import type { Block } from "./types.ts";

/**
 * ページ末で文が途切れ、次ページの先頭で続く段落を1つの翻訳単位にまとめる。
 *
 * ページをまたぐ段落を分割したまま翻訳すると、前半が「(not」のような
 * 途中で切れた文になり、後半も文脈を失う。まとめて翻訳してから、
 * 原文の長さの比で訳文を2つに分ける。
 */

/** 文末とみなす記号。これで終わる段落は次ページへ続かない。 */
const SENTENCE_END = /[.!?:;。！？：；…]["'”’)\]]?\s*$/;

/** 前の段落の続きとして自然な、次ページ先頭の文字。 */
const CONTINUATION_START = /^[a-z,;:)\]”’"']/;
/** 連結を検討する最小の文字数。表のセルや短い断片を段落と誤認しない。 */
const MIN_HEAD_CHARS = 60;
const MIN_TAIL_CHARS = 30;

/** 原文の文字面だけを見て、a の文が b へ続くかを判定する。 */
function textContinues(a: Block, b: Block): boolean {
  if (a.kind !== "body" || b.kind !== "body") return false;
  const at = a.originalText.trimEnd();
  const bt = b.originalText.trimStart();
  if (at.length < MIN_HEAD_CHARS || bt.length < MIN_TAIL_CHARS) return false;
  if (SENTENCE_END.test(at)) return false;
  // 「Fig.」「et al.」など略語の直後は文末記号に見えるが、続きの可能性を残す
  if (/[A-Z]$/.test(at) || /\d$/.test(at)) {
    // 大文字・数字で終わる断片の次が大文字始まりなら別段落とみなす
    if (/^[A-Z0-9]/.test(bt)) return false;
  }
  if (CONTINUATION_START.test(bt)) return true;
  // 文献の著者名で終わり、次ページが西暦で始まる場合(… and Yong / 1991; …)
  return /^\d/.test(bt) && /[A-Za-z]$/.test(at);
}

/**
 * ブロック a の直後(次ページ先頭)にブロック b が続く段落かどうかを判定する。
 */
export function continuesParagraph(a: Block, b: Block): boolean {
  if (b.page !== a.page + 1) return false;
  const size = Math.max(a.fontSize, b.fontSize);
  if (Math.abs(a.fontSize - b.fontSize) > Math.max(0.8, size * 0.2)) {
    return false;
  }
  // 段(カラム)が違うブロックは続きではない
  const overlap = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const narrower = Math.min(a.x1 - a.x0, b.x1 - b.x0);
  if (narrower <= 0 || overlap < narrower * 0.5) return false;
  return textContinues(a, b);
}

/**
 * 未翻訳ブロックを、ページや段をまたいで続く段落ごとの鎖に分ける。
 * 鎖は文書順を保つ。1ブロックだけの鎖はそのまま1要素になる。
 */
export function buildTranslationChains(blocks: Block[]): Block[][] {
  const pending = blocks.filter((b) => b.status === "pending");
  const firstOnPage = new Map<number, Block>();
  const lastOnPage = new Map<number, Block>();
  for (const block of pending) {
    if (!firstOnPage.has(block.page)) firstOnPage.set(block.page, block);
    lastOnPage.set(block.page, block);
  }
  const indexOf = new Map(pending.map((b, i) => [b.id, i]));
  const sameSize = (a: Block, b: Block) =>
    Math.abs(a.fontSize - b.fontSize) <= 0.5;

  /** 同じ段の後ろに本文サイズの段落が残っていれば、そのブロックは段末ではない。 */
  const isColumnTail = (tail: Block): boolean => {
    for (let i = (indexOf.get(tail.id) ?? 0) + 1; i < pending.length; i++) {
      const c = pending[i];
      if (c.page !== tail.page || c.columnIndex !== tail.columnIndex) continue;
      if (
        c.kind === "body" && sameSize(tail, c) &&
        c.originalText.trim().length >= MIN_TAIL_CHARS
      ) return false;
    }
    return true;
  };

  /** 同じページの次の段の先頭に、文の続きの本文があれば返す。 */
  const nextInColumn = (tail: Block): Block | undefined => {
    if (!isColumnTail(tail)) return undefined;
    for (let i = (indexOf.get(tail.id) ?? 0) + 1; i < pending.length; i++) {
      const c = pending[i];
      if (c.page !== tail.page) return undefined;
      if (c.columnIndex <= tail.columnIndex) continue;
      if (
        c.kind !== "body" || !sameSize(tail, c) ||
        c.originalText.trim().length < MIN_TAIL_CHARS
      ) continue;
      return textContinues(tail, c) ? c : undefined;
    }
    return undefined;
  };

  const used = new Set<string>();
  const chains: Block[][] = [];
  for (const head of pending) {
    if (used.has(head.id)) continue;
    const chain = [head];
    used.add(head.id);
    let tail = head;
    while (true) {
      let next: Block | undefined;
      // ページ末のブロックからだけ次ページへつなぐ
      if (lastOnPage.get(tail.page)?.id === tail.id) {
        const candidate = firstOnPage.get(tail.page + 1);
        if (candidate && continuesParagraph(tail, candidate)) {
          next = candidate;
        }
      }
      // 同じページでは、段末から次の段の先頭へ続く段落をつなぐ
      if (!next) next = nextInColumn(tail);
      if (!next || used.has(next.id)) break;
      chain.push(next);
      used.add(next.id);
      tail = next;
    }
    chains.push(chain);
  }
  return chains;
}

/** 鎖の原文を1つの翻訳対象テキストにまとめる。 */
export function mergeChainText(chain: Block[]): string {
  return chain.map((b) => b.originalText.trim()).join(" ");
}

/** 訳文を分ける位置の候補。句点・読点・空白の順に優先する。 */
const SPLIT_TIERS: RegExp[] = [/[。．！？]/g, /[、，,；;]/g, /\s/g];

/**
 * 訳文を原文の長さの比 firstRatio で2つに分ける。
 * 文の切れ目(句点→読点→空白)のうち、比に最も近い位置で切る。
 */
export function splitChainTranslation(
  translation: string,
  firstRatio: number,
): [string, string] {
  const text = translation.trim();
  if (text === "") return ["", ""];
  const ratio = Math.min(0.9, Math.max(0.1, firstRatio));
  const target = Math.floor(text.length * ratio);
  for (const re of SPLIT_TIERS) {
    let best = -1;
    let bestDelta = Infinity;
    for (const match of text.matchAll(re)) {
      const pos = (match.index ?? 0) + match[0].length;
      const delta = Math.abs(pos - target);
      if (delta < bestDelta) {
        bestDelta = delta;
        best = pos;
      }
    }
    // 近くに区切りが無ければ優先度の低い候補へ進む。句点が遠いときに
    // 無理に句点で切ると、配分が原文の位置から大きくずれる。
    if (
      best > 0 && best < text.length &&
      bestDelta <= Math.max(8, text.length * 0.07)
    ) {
      const head = text.slice(0, best).trim();
      const tail = text.slice(best).trim();
      if (head !== "" && tail !== "") return [head, tail];
    }
  }
  const head = text.slice(0, target).trim();
  const tail = text.slice(target).trim();
  return [head, tail];
}
