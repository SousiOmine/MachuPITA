import { assert, assertEquals, test } from "./assert.ts";
import {
  buildGlossarySystemPrompt,
  buildGlossaryUserPrompt,
  collectGlossaryTexts,
  extractGlossary,
  filterGlossaryForText,
  glossaryTermAppearsIn,
  isBibliographyHeading,
  mergeGlossary,
  parseGlossaryResponse,
  sampleTexts,
} from "../engine/core/glossary.ts";
import type { Block } from "../engine/core/types.ts";

test("parseGlossaryResponse extracts entries from noisy output", () => {
  const raw =
    'Glossary:\n[{"source":"attention mechanism","target":"注意機構"},{"source":"MachuPITA","target":"MachuPITA"}]\nDone.';
  const entries = parseGlossaryResponse(raw);
  assertEquals(entries.length, 2);
  assertEquals(entries[0], {
    source: "attention mechanism",
    target: "注意機構",
  });
  assertEquals(entries[1], { source: "MachuPITA", target: "MachuPITA" });
});

test("parseGlossaryResponse drops malformed entries and throws without array", () => {
  assertEquals(
    parseGlossaryResponse('[{"source":"ab"},{"source":"xy","target":"y"}]')
      .length,
    1,
  );
  let threw = false;
  try {
    parseGlossaryResponse("no json");
  } catch {
    threw = true;
  }
  assertEquals(threw, true);
});

test("mergeGlossary dedupes case-insensitively with last wins", () => {
  const merged = mergeGlossary([
    [{ source: "Attention", target: "注意" }],
    [{ source: "attention", target: "注意機構" }],
  ]);
  assertEquals(merged.length, 1);
  assertEquals(merged[0].target, "注意機構");
});

test("buildGlossarySystemPrompt: 用語集作成者の役割のみを定義する", () => {
  const system = buildGlossarySystemPrompt();
  assertEquals(
    system,
    "You are a terminology specialist who builds translation glossaries for academic papers.",
  );
  // 抽出条件・出力形式は user ロール側に置く
  assertEquals(system.includes("<target>"), false);
  assertEquals(system.includes("JSON"), false);
});

test("buildGlossaryUserPrompt: 対象言語と <target> ブロックを埋め込む", () => {
  const user = buildGlossaryUserPrompt(["alpha text", "beta text"], "日本語");
  assert(
    user.startsWith(
      "Read the text segments sampled from a PDF academic paper, stored as a JSON array inside the <target> tags below, and build a glossary for a translation into 日本語.",
    ),
    user,
  );
  assert(user.includes('{"source": string, "target": string}'));
  assert(user.includes('<target>\n["alpha text","beta text"]\n</target>'));
});

/** user プロンプトの <target> ブロック(セグメントの JSON 配列)を取り出す。 */
function targetBlock(user: string): string[] {
  const match = /<target>\n([\s\S]*?)\n<\/target>/.exec(user);
  if (!match) throw new Error("no <target> block in user prompt");
  return JSON.parse(match[1]) as string[];
}

test("extractGlossary chunks texts, calls LLM per chunk and merges", async () => {
  const systemCalls: string[] = [];
  const userCalls: string[] = [];
  const call = (system: string, user: string, _signal: AbortSignal) => {
    systemCalls.push(system);
    userCalls.push(user);
    return Promise.resolve(JSON.stringify(
      targetBlock(user).map((t) => ({
        source: `term ${t.slice(0, 3)}`,
        target: "訳",
      })),
    ));
  };
  const texts = ["alpha text", "beta text", "gamma text"];
  const entries = await extractGlossary(
    call,
    texts,
    "日本語",
    new AbortController().signal,
  );
  assertEquals(systemCalls[0], buildGlossarySystemPrompt());
  assertEquals(userCalls.length, 1);
  assertEquals(userCalls[0], buildGlossaryUserPrompt(texts, "日本語"));
  assertEquals(entries.length, 3);
});

test("extractGlossary splits chunks at char budget", async () => {
  const chunkSizes: number[] = [];
  const call = (_system: string, user: string, _signal: AbortSignal) => {
    chunkSizes.push(targetBlock(user).reduce((a, t) => a + t.length, 0));
    return Promise.resolve("[]");
  };
  const long = "x".repeat(8000);
  await extractGlossary(
    call,
    [long, long, long],
    "ja",
    new AbortController().signal,
  );
  assertEquals(chunkSizes.length, 3);
  assertEquals(chunkSizes[0], 8000);
});

test("sampleTexts strides evenly when over budget", () => {
  const texts = Array.from({ length: 10 }, (_, i) => String(i).repeat(100));
  const sampled = sampleTexts(texts, 300);
  assertEquals(sampled.length, 3);
  assertEquals(sampled[0], "0".repeat(100));
  assertEquals(sampled[2], "8".repeat(100));
  assertEquals(sampleTexts(["abc"], 300), ["abc"]);
});

function makeBlock(id: string, text: string, kind: Block["kind"] = "body"): Block {
  return {
    id,
    page: 1,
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
    kind,
  };
}

test("collectGlossaryTexts skips reference-list entries", () => {
  const texts = collectGlossaryTexts([
    makeBlock("b1", "We propose a method for multilingual speech synthesis."),
    makeBlock(
      "b2",
      '[1] C. Wang, S. Chen, and F. Wei, "Neural codec language models are zero-shot text to speech synthesizers," CoRR, 2023.',
    ),
  ]);
  assertEquals(texts.length, 1);
  assertEquals(texts[0].startsWith("We propose"), true);
});

test("collectGlossaryTexts skips everything under a bibliography heading", () => {
  const texts = collectGlossaryTexts([
    makeBlock("b1", "We propose a method for multilingual speech synthesis."),
    makeBlock("h", "7. References", "heading"),
    makeBlock(
      "b2",
      "Smith, J. A transformer approach to speech synthesis. In Proc. ICASSP, 2021.",
    ),
    makeBlock("b3", "[12] A numbered entry that does not start a new section."),
    makeBlock("h2", "Appendix", "heading"),
    makeBlock("b4", "The appendix describes the hyperparameters used in training."),
  ]);
  assertEquals(texts.length, 2);
  assertEquals(texts[0].startsWith("We propose"), true);
  assertEquals(texts[1].startsWith("The appendix"), true);
});

test("isBibliographyHeading matches headings in several languages", () => {
  assertEquals(isBibliographyHeading("References"), true);
  assertEquals(isBibliographyHeading("REFERENCES:"), true);
  assertEquals(isBibliographyHeading("参考文献"), true);
  assertEquals(isBibliographyHeading("Referenced datasets"), false);
});

test("glossaryTermAppearsIn matches whole words and hyphen variants", () => {
  assertEquals(glossaryTermAppearsIn("flow matching", "Flow-matching models."), true);
  assertEquals(glossaryTermAppearsIn("flow matching", "Flow matching works."), true);
  assertEquals(glossaryTermAppearsIn("ES", "test-en"), false);
  assertEquals(glossaryTermAppearsIn("diffusion model", "diffusion models"), true);
  assertEquals(glossaryTermAppearsIn("セマンティック", "セマンティックトークン"), true);
});

test("filterGlossaryForText keeps only terms present in the text", () => {
  const glossary = [
    { source: "SeedTTS test-en", target: "SeedTTS test-en" },
    { source: "text-to-speech", target: "音声合成" },
    { source: "Zipformer", target: "Zipformer" },
  ];
  const kept = filterGlossaryForText(glossary, "test-en");
  assertEquals(kept.length, 0);
  const kept2 = filterGlossaryForText(glossary, "Fast text-to-speech with Zipformer.");
  assertEquals(kept2.map((e) => e.source), ["text-to-speech", "Zipformer"]);
});

test("collectGlossaryTexts filters short fragments", () => {
  const texts = collectGlossaryTexts([
    makeBlock("b1", "A recurrent neural network (RNN) processes sequences."),
    makeBlock("b2", "Fig. 1"),
    makeBlock("b3", "  ok  "),
  ]);
  assertEquals(texts.length, 1);
  assertEquals(texts[0].startsWith("A recurrent"), true);
});
