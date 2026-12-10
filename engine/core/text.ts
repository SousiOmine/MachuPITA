/**
 * Unicode の数学用英数字(U+1D400–U+1D7FF)を通常の ASCII・ギリシャ文字へ変換する。
 *
 * PDF の数式フォントはこの領域の文字を使うが、MachuPITA が埋め込む
 * Noto Sans / Noto Sans JP にはこの領域のグリフが無い。抽出時と描画時に
 * 通常文字へ寄せて、訳文から変数名が消えるのを防ぐ。
 */
export function normalizeMathAlphanumerics(text: string): string {
  let out = "";
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp !== undefined && cp >= 0x1d400 && cp <= 0x1d7ff) {
      out += ch.normalize("NFKC");
    } else {
      out += ch;
    }
  }
  return out;
}
