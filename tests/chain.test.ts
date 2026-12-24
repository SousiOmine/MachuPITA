import { assert, assertEquals, assertFalse } from "@std/assert";
import {
  buildTranslationChains,
  continuesParagraph,
  mergeChainText,
  splitChainTranslation,
} from "../engine/core/chain.ts";
import type { Block } from "../engine/core/types.ts";

function makeBlock(
  id: string,
  text: string,
  page: number,
  extra: Partial<Block> = {},
): Block {
  return {
    id,
    page,
    columnIndex: 0,
    x0: 72,
    y0: 700,
    x1: 500,
    y1: 715,
    text,
    originalText: text,
    status: "pending",
    fontSize: 11,
    bold: false,
    centered: false,
    kind: "body",
    ...extra,
  };
}

Deno.test("continuesParagraph: 文末で切れず小文字で続く段落を連結対象にする", () => {
  const a = makeBlock(
    "a",
    "Mori and Kikuchi (2020) defined screams as vocal affect bursts that occur spontaneously (not",
    4,
  );
  const b = makeBlock(
    "b",
    "deliberately), and not fully conventionalized like dictionary words.",
    5,
  );
  assert(continuesParagraph(a, b));
});

Deno.test("continuesParagraph: 文末記号で終わる段落は連結しない", () => {
  const a = makeBlock(
    "a",
    "This paragraph ends with a full stop, so it continues nowhere.",
    4,
  );
  const b = makeBlock(
    "b",
    "another paragraph starts on the next page with a lowercase word.",
    5,
  );
  assertFalse(continuesParagraph(a, b));
});

Deno.test("continuesParagraph: 次ページが大文字始まりなら別段落とみなす", () => {
  const a = makeBlock(
    "a",
    "the paragraph continues to the bottom of the page and stops",
    4,
  );
  const b = makeBlock("b", "A New Section begins here with a capital.", 5);
  assertFalse(continuesParagraph(a, b));
});

Deno.test("buildTranslationChains: ページ末と次ページ先頭だけをつなぐ", () => {
  const p1a = makeBlock("p1a", "First paragraph ends here.", 1);
  const p1b = makeBlock(
    "p1b",
    "the second paragraph runs to the bottom of the page and continues",
    1,
  );
  const p2a = makeBlock(
    "p2a",
    "into the next page where the sentence finally ends.",
    2,
  );
  const p2b = makeBlock("p2b", "Another paragraph.", 2);
  const chains = buildTranslationChains([p1a, p1b, p2a, p2b]);
  assertEquals(chains.length, 3);
  assertEquals(chains[1].map((b) => b.id), ["p1b", "p2a"]);
});

Deno.test("splitChainTranslation: 比率に近い句点で分ける", () => {
  const text = "前半の文である。後半の文であり、続きがある。";
  const [a, b] = splitChainTranslation(text, 0.4);
  assertEquals(a, "前半の文である。");
  assert(b.startsWith("後半の文"));
});

Deno.test("splitChainTranslation: 句点がなければ読点で分ける", () => {
  const text = "前半の長い節があり、後半の節がここに続いている";
  const [a, b] = splitChainTranslation(text, 0.5);
  assert(a.endsWith("、"));
  assert(b.startsWith("後半"));
});

Deno.test("mergeChainText: 原文を空白で連結する", () => {
  const chain = [
    makeBlock("a", "first part (not", 1),
    makeBlock("b", "deliberately).", 2),
  ];
  assertEquals(mergeChainText(chain), "first part (not deliberately).");
});

Deno.test("buildTranslationChains: 同じページの段末と次段先頭をつなぐ", () => {
  const a = makeBlock(
    "a",
    "We performed our experiments on the standard split of the LJ Speech dataset (a female US English native speaker reading public-domain",
    3,
    { columnIndex: 0 },
  );
  const b = makeBlock(
    "b",
    "texts), training a version of the Matcha-TTS architecture on this data.",
    3,
    { columnIndex: 1, x0: 315, x1: 559 },
  );
  const chains = buildTranslationChains([a, b]);
  assertEquals(chains.length, 1);
  assertEquals(chains[0].map((x) => x.id), ["a", "b"]);
});

Deno.test("buildTranslationChains: 同じ段に次の本文があれば次段とつながない", () => {
  const a = makeBlock(
    "a",
    "We performed our experiments on the standard split of the LJ Speech dataset (a female US English native speaker reading public-domain",
    3,
    { columnIndex: 0 },
  );
  const c = makeBlock(
    "c",
    "Another paragraph in the same column that is long enough to count as prose.",
    3,
    { columnIndex: 0 },
  );
  const b = makeBlock(
    "b",
    "texts), training a version of the Matcha-TTS architecture on this data.",
    3,
    { columnIndex: 1, x0: 315, x1: 559 },
  );
  const chains = buildTranslationChains([a, c, b]);
  assertEquals(chains.length, 3);
});
