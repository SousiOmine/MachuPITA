import { assert, assertEquals, assertExists, assertFalse, test } from "./assert.ts";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { ArgParseError, parseArgs } from "../cli/run.ts";
import { matchesNameOrId } from "../cli/filter.ts";
import { buildSummary } from "../cli/translate.ts";
import { PROJECT_ROOT } from "../engine/settings.ts";
import { createFixturePdf } from "./helpers.ts";

test("filter: 名前とIDの部分一致で絞り込む", () => {
  const p = { id: "anthropic", name: "Anthropic" };
  assert(matchesNameOrId(p, "ant"));
  assert(matchesNameOrId(p, "ANTH"));
  assert(matchesNameOrId(p, "throp"));
  assert(matchesNameOrId(p, "  ant  "), "前後空白は無視する");
  assert(
    matchesNameOrId({ id: "custom-endpoint", name: "Custom" }, "endpoint"),
    "IDでも引ける",
  );
  assert(matchesNameOrId({ id: "gpt-4o", name: "GPT-4o" }, "gpt-4o"));
  assert(!matchesNameOrId(p, "openai"));
  assert(matchesNameOrId(p, ""), "空クエリは全件一致");
});

test("parseArgs: PDFパスとフラグを解釈する", () => {
  const args = parseArgs([
    "paper.pdf",
    "--lang",
    "en",
    "--format",
    "dual",
    "--out-dir",
    "out",
    "--concurrency",
    "2",
    "--faux",
    "--sidecar",
    "--original",
  ]);
  assertEquals(args.command, "menu");
  assertEquals(args.flags.file, "paper.pdf");
  assertEquals(args.flags.lang, "en");
  assertEquals(args.flags.format, "dual");
  assertEquals(args.flags.outDir, "out");
  assertEquals(args.flags.concurrency, 2);
  assertEquals(args.flags.faux, true);
  assertEquals(args.flags.sidecar, true);
  assertEquals(args.flags.original, true);
});

test("parseArgs: 引数なしはメニュー、help/auth/model/settings を振り分ける", () => {
  assertEquals(parseArgs([]).command, "menu");
  assertEquals(parseArgs(["--help"]).command, "help");
  assertEquals(parseArgs(["auth"]).command, "auth");
  assertEquals(parseArgs(["model"]).command, "model");
  assertEquals(parseArgs(["settings"]).command, "settings");
});

test("parseArgs: 不正な数値・形式・不明オプションは ArgParseError", () => {
  const cases: string[][] = [
    ["paper.pdf", "--concurrency", "abc"],
    ["paper.pdf", "--concurrency", "0"],
    ["paper.pdf", "--concurrency", "2.5"],
    ["paper.pdf", "--min-font-scale", "2"],
    ["paper.pdf", "--min-font-scale", "0"],
    ["paper.pdf", "--mask-color", "ffffff"],
    ["paper.pdf", "--format", "triple"],
    ["paper.pdf", "--unknown"],
    ["paper.pdf", "--lang"],
  ];
  for (const argv of cases) {
    let threw = false;
    try {
      parseArgs(argv);
    } catch (err) {
      threw = err instanceof ArgParseError;
    }
    assert(threw, `should throw ArgParseError for: ${argv.join(" ")}`);
  }
});

test("parseArgs: 正当なマスク色・フォント縮小は受け付ける", () => {
  const args = parseArgs([
    "paper.pdf",
    "--mask-color",
    "#abcdef",
    "--min-font-scale",
    "0.55",
  ]);
  assertEquals(args.flags.maskColor, "#abcdef");
  assertEquals(args.flags.minFontScale, 0.55);
});

test("buildSummary: 成果物パスとエラー・中止を整形する", () => {
  const done = buildSummary({
    status: "done",
    artifacts: {
      mono: "/tmp/out/a_translated.pdf",
      dual: "/tmp/out/a_bilingual.pdf",
      sidecar: "/tmp/out/a_sidecar.json",
      original: "/tmp/out/a_original.pdf",
    },
  });
  assert(done.includes("/tmp/out/a_translated.pdf"));
  assert(done.includes("/tmp/out/a_bilingual.pdf"));
  assert(done.includes("/tmp/out/a_sidecar.json"));
  assert(done.includes("/tmp/out/a_original.pdf"));

  assertEquals(
    buildSummary({ status: "error", error: "boom" }),
    "エラー: boom",
  );
  assertEquals(buildSummary({ status: "cancelled" }), "中止されました。");

  // 一部の段落が失敗したときは、成功サマリでも注意書きを出す
  const partial = buildSummary({
    status: "done",
    artifacts: { mono: "/tmp/out/a_translated.pdf" },
    blocksTranslated: 2,
    blocksFailed: 3,
    blocksTotal: 5,
  });
  assert(partial.includes("完了しました"));
  assert(partial.includes("3 段落は翻訳に失敗し、原文のまま出力しました"));
  assert(partial.includes("全 5 段落"));
});

/** faux モードで main.ts をサブプロセス実行し、成果物ディレクトリを返す。 */
async function runCliTranslate(
  pdfPath: string,
  outDir: string,
  extraArgs: string[],
): Promise<void> {
  const proc = Bun.spawn([
    process.execPath,
    "run",
    join(PROJECT_ROOT, "main.ts"),
    pdfPath,
    "--faux",
    "--format",
    "dual",
    "--out-dir",
    outDir,
    ...extraArgs,
  ], {
    cwd: PROJECT_ROOT,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env, MACHUPITA_FAUX: "1" },
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  assertEquals(code, 0, stderr);
  assert(stdout.includes("完了しました"), stdout);
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function makeFixture(): Promise<{ pdfPath: string; outDir: string }> {
  const pdfBytes = await createFixturePdf([
    [
      { x: 72, y: 740, text: "CLI Smoke Test Paper", size: 16 },
      {
        x: 72,
        y: 700,
        text: "First paragraph of the fixture document.",
        size: 11,
      },
      {
        x: 72,
        y: 685,
        text: "It contains a couple of sentences here.",
        size: 11,
      },
      {
        x: 72,
        y: 640,
        text: "Second paragraph with more content.",
        size: 11,
      },
    ],
  ]);
  const dir = await mkdtemp(join(tmpdir(), "machupita-cli-test-"));
  const pdfPath = join(dir, "fixture.pdf");
  await writeFile(pdfPath, pdfBytes);
  return { pdfPath, outDir: join(dir, "out") };
}

test(
  "CLI translate: デフォルトでは翻訳PDFのみ出力される",
  {
    sanitizeResources: false,
    sanitizeOps: false,
  },
  async () => {
    const { pdfPath, outDir } = await makeFixture();
    await runCliTranslate(pdfPath, outDir, []);

    const monoPath = join(outDir, "fixture_translated.pdf");
    const dualPath = join(outDir, "fixture_bilingual.pdf");
    const sidecarPath = join(outDir, "fixture_sidecar.json");
    const originalPath = join(outDir, "fixture_original.pdf");
    assertExists(monoPath);
    assertExists(dualPath);
    assertFalse(
      await exists(sidecarPath),
      "sidecar はデフォルトでは出力しない",
    );
    assertFalse(
      await exists(originalPath),
      "元PDFはデフォルトでは出力しない",
    );
  },
);

test(
  "CLI translate: --sidecar / --original で追加成果物も出力される",
  {
    sanitizeResources: false,
    sanitizeOps: false,
  },
  async () => {
    const { pdfPath, outDir } = await makeFixture();
    await runCliTranslate(pdfPath, outDir, ["--sidecar", "--original"]);

    const monoPath = join(outDir, "fixture_translated.pdf");
    const dualPath = join(outDir, "fixture_bilingual.pdf");
    const sidecarPath = join(outDir, "fixture_sidecar.json");
    const originalPath = join(outDir, "fixture_original.pdf");
    assertExists(monoPath);
    assertExists(dualPath);
    assertExists(sidecarPath);
    assertExists(originalPath);

    const sidecar = JSON.parse(await readFile(sidecarPath, "utf8"));
    const blocks = sidecar.pages[0].blocks;
    assert(
      blocks.some(
        (b: { translation?: string }) => b.translation?.startsWith("FAUX:"),
      ),
      "sidecar に FAUX 翻訳が含まれること",
    );
  },
);
