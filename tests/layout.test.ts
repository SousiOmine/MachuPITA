import { assertEquals, test } from "./assert.ts";
import {
  analyzePage,
  buildLines,
  detectColumns,
  groupParagraphs,
} from "../engine/core/layout.ts";
import type {
  ExtractedPage,
  LineBox,
  TextItemBox,
} from "../engine/core/types.ts";

function item(
  str: string,
  x: number,
  y: number,
  fontSize = 11,
): TextItemBox {
  return {
    str,
    x,
    y,
    width: str.length * fontSize * 0.5,
    fontSize,
    fontName: "Helvetica",
    rotation: 0,
  };
}

test("buildLines groups items on the same baseline", () => {
  const lines = buildLines([
    item("Hello", 72, 700),
    item("world", 110, 700),
    item("second line", 72, 685),
  ]);
  assertEquals(lines.length, 2);
  assertEquals(lines[0].text, "Hello world");
  assertEquals(lines[1].text, "second line");
});

test("buildLines sorts top to bottom", () => {
  const lines = buildLines([
    item("lower", 72, 600),
    item("upper", 72, 640),
  ]);
  assertEquals(lines[0].text, "upper");
});

function line(
  text: string,
  x0: number,
  baselineY: number,
  fontSize = 11,
  widthFactor = 0.5,
): LineBox {
  const width = text.length * fontSize * widthFactor;
  return {
    x0,
    y0: baselineY - fontSize * 0.25,
    x1: x0 + width,
    y1: baselineY + fontSize * 0.75,
    baselineY,
    text,
    fontSize,
    bold: false,
  };
}

test("groupParagraphs merges consecutive lines into one paragraph", () => {
  const groups = groupParagraphs([
    line("first line of paragraph text here", 72, 700),
    line("second line continues the thought", 72, 685),
    line("third line ends it all now ok", 72, 670),
  ], 0);
  assertEquals(groups.length, 1);
});

test("groupParagraphs splits on large vertical gaps", () => {
  const groups = groupParagraphs([
    line("end of first paragraph block here", 72, 700),
    line("start of second paragraph block", 72, 650),
  ], 0);
  assertEquals(groups.length, 2);
});

test("groupParagraphs は図の目盛り文字が混ざっても本文を段落にまとめる", () => {
  // 図の目盛りは行数が多く行間も狭い。全行の中央値で行間を決めると本文の
  // 行間より小さくなり、本文が1行ずつに分割される。
  const body = Array.from(
    { length: 3 },
    (_, i) =>
      line("body text line of the column", 72, 700 - i * 13.5, 10.5, 0.4),
  );
  const ticks = Array.from(
    { length: 10 },
    (_, i) => line("7", 329, 660 - i * 9, 8.2, 0.6),
  );
  const groups = groupParagraphs([...body, ...ticks], 1);
  const bodyGroup = groups.find((g) => g[0].fontSize === 10.5);
  assertEquals(bodyGroup?.length, 3);
});

test("detectColumns finds two columns when a wide gap exists", () => {
  const left = [1, 2, 3, 4].map((i) =>
    line(`left col line number ${i}`, 60, 700 - i * 15, 10)
  );
  const right = [1, 2, 3, 4].map((i) =>
    line(`right col line number ${i}`, 330, 700 - i * 15, 10)
  );
  const columns = detectColumns([...left, ...right], 612);
  assertEquals(columns.length, 2);
});

test("detectColumns ignores full-width title and running header", () => {
  const left = Array.from(
    { length: 12 },
    (_, i) => line(`left column body line ${i}`, 42, 600 - i * 12, 10, 0.9),
  );
  const right = Array.from(
    { length: 12 },
    (_, i) => line(`right column body line ${i}`, 305, 600 - i * 12, 10, 0.9),
  );
  const title = line(
    "A Full Width Academic Paper Title Across Both Columns",
    72,
    720,
    20,
    0.42,
  );
  const header = line(
    "JOURNAL RUNNING HEADER VOLUME 55 APRIL 2025",
    290,
    760,
    7,
    0.82,
  );
  const columns = detectColumns([title, header, ...left, ...right], 594);
  assertEquals(columns.length, 2);
  assertEquals(columns[0].x1 > 249 && columns[0].x1 < 305, true);
});

test("analyzePage keeps paragraphs inside their detected columns", () => {
  const items: TextItemBox[] = [];
  for (let i = 0; i < 8; i++) {
    items.push(item(`Left paragraph line ${i}`, 42, 600 - i * 12, 10));
    items.push(item(`Right paragraph line ${i}`, 305, 600 - i * 12, 10));
  }
  // 段をまたぐタイトルがあっても、本文は左右それぞれ1ブロックになる。
  items.push(item("Wide academic title across the page", 72, 720, 20));
  const layout = analyzePage({
    pageNumber: 1,
    width: 594,
    height: 792,
    items,
  });
  const leftBlock = layout.blocks.find((block) =>
    block.originalText.startsWith("Left paragraph line 0")
  );
  const rightBlock = layout.blocks.find((block) =>
    block.originalText.startsWith("Right paragraph line 0")
  );
  assertEquals(leftBlock?.originalText.includes("Left paragraph line 7"), true);
  assertEquals(
    rightBlock?.originalText.includes("Right paragraph line 7"),
    true,
  );
  assertEquals(leftBlock?.originalText.includes("Right paragraph"), false);
});

test("analyzePage は左右の段の行が同じベースラインでも段を分ける", () => {
  // 2段組の本文で左右の行が同じ y に載り、段間の空きが語間より広いだけの
  // ページ。1行に融合すると本文が全幅に流れて重なる。
  const items: TextItemBox[] = [];
  const left = "evaluation of nonverbal emotional vocalization";
  const right = "associated with traditional human emotion labeling";
  for (let i = 0; i < 12; i++) {
    items.push(item(`${left} ${i}`, 42, 700 - i * 12, 10));
    items.push(item(`${right} ${i}`, 306, 700 - i * 12, 10));
  }
  const layout = analyzePage({
    pageNumber: 1,
    width: 594,
    height: 792,
    items,
  });
  const leftBlocks = layout.blocks.filter((b) =>
    b.originalText.includes("nonverbal emotional vocalization")
  );
  const rightBlocks = layout.blocks.filter((b) =>
    b.originalText.includes("traditional human emotion")
  );
  assertEquals(leftBlocks.length > 0, true);
  assertEquals(rightBlocks.length > 0, true);
  // 左右が1ブロックに混ざっていない
  for (const block of leftBlocks) {
    assertEquals(block.originalText.includes("traditional human"), false);
  }
  for (const block of rightBlocks) {
    assertEquals(block.originalText.includes("nonverbal emotional"), false);
  }
});

test("buildLines attaches superscript items to the main line", () => {
  // 上付きの ∗ (小フォント・ベースラインより上) は名前と同じ行に取り込まれる
  const lines = buildLines([
    item("Ashish Vaswani", 132, 700, 10),
    item("\u2217", 202, 703.6, 7),
  ]);
  assertEquals(lines.length, 1);
  assertEquals(lines[0].text, "Ashish Vaswani\u2217");
});

test("buildLines は上付き片を前の行ではなく本来の行へ付ける", () => {
  // p21 の ANOVA 段落。上付きの -16 と η の 2 が、直前行の corpus の後ろに
  // 吸着していた。上付きは本来の行と同じベースラインの少し上にある。
  const withWidth = (
    str: string,
    x: number,
    y: number,
    fontSize: number,
    width: number,
  ): TextItemBox => ({ ...item(str, x, y, fontSize), width });
  const lines = buildLines([
    withWidth(
      "and 2.42 for RISC. A two-way ANOVA revealed a significant main effect of corpus",
      84.96,
      626.64,
      12,
      424.89,
    ),
    withWidth("(", 84.96, 612.48, 12, 4),
    withWidth("F(1,342) = 838.7, p < 2 × 10", 88.96, 612.48, 12, 152.27),
    withWidth('"#$', 241.22, 616.8, 8.4, 15.97),
    withWidth(", partial η", 257.74, 612.48, 12, 47.4),
    withWidth("%", 305.49, 616.8, 8.4, 4.86),
    withWidth(
      "= 0.71), whereas neither the main effect of",
      314.24,
      612.48,
      12,
      208.27,
    ),
  ]);
  assertEquals(lines.length, 2);
  assertEquals(
    lines[0].text,
    "and 2.42 for RISC. A two-way ANOVA revealed a significant main effect of corpus",
  );
  assertEquals(
    lines[1].text,
    '(F(1,342) = 838.7, p < 2 × 10"#$, partial η% = 0.71), whereas neither the main effect of',
  );
});

test("assembleLine splits grid rows into cells at large gaps", () => {
  // 著者グリッドの1行: 名前と名前の間に大きい余白がある
  const lines = buildLines([
    item("Ashish Vaswani", 132, 700, 10),
    item("Noam Shazeer", 239, 700, 10),
    item("Niki Parmar", 338, 700, 10),
  ]);
  assertEquals(lines.length, 1);
  const cells = lines[0].cells ?? [];
  assertEquals(cells.length, 3);
  assertEquals(cells[0].text, "Ashish Vaswani");
  assertEquals(cells[1].text, "Noam Shazeer");
  assertEquals(cells[2].text, "Niki Parmar");
});

test("analyzePage merges a prose line split at a wide sentence gap", () => {
  const page: ExtractedPage = {
    pageNumber: 1,
    width: 612,
    height: 792,
    items: [
      item(
        "First sentence of the paragraph ends with a period and continues on the next line",
        54,
        700,
        10,
      ),
      item("expression compared to label-based approaches.", 54, 685, 10),
      item("But the", 294, 685, 10),
      item(
        "widely used utterance level style embedding fail to capture the multi-scale features",
        54,
        670,
        10,
      ),
    ],
  };
  const layout = analyzePage(page);
  const texts = layout.blocks.map((b) => b.originalText);
  assertEquals(texts.includes("But the"), false);
  const para = texts.find((t) => t.startsWith("First sentence"));
  assertEquals(Boolean(para?.includes("But the widely used")), true);
});

test("analyzePage keeps grid cells as separate blocks", () => {
  const page: ExtractedPage = {
    pageNumber: 1,
    width: 612,
    height: 792,
    items: [
      item("Ashish Vaswani", 132, 700, 10),
      item("Noam Shazeer", 239, 700, 10),
      item("Google Brain", 139, 685, 10),
      item("Google Brain", 242, 685, 10),
      item(
        "Body text line one of a normal paragraph flows here",
        72,
        650,
        10,
      ),
      item(
        "Body text line two continues the same paragraph ok",
        72,
        635,
        10,
      ),
    ],
  };
  const layout = analyzePage(page);
  const texts = layout.blocks.map((b) => b.originalText);
  // セルは単独ブロック(名前+所属が1文に連結されない)
  assertEquals(texts.includes("Ashish Vaswani"), true);
  assertEquals(texts.includes("Noam Shazeer"), true);
  assertEquals(texts.includes("Google Brain"), true);
  // 本文は段落として統合される
  const body = texts.find((t) => t.startsWith("Body text line one"));
  assertEquals(body?.includes("line two"), true);
});

test("buildLines は LaTeX 系の太字書体名を太字として扱う", () => {
  const mk = (fontName: string, y: number) => ({
    ...item("Heading", 72, y, 12),
    fontName,
  });
  const lines = buildLines([
    mk("ABCDEF+NimbusRomNo9L-Medi", 700),
    mk("QWERTY+CMBX10", 680),
    mk("ABCDEF+NimbusRomNo9L-Regu", 660),
  ]);
  assertEquals(lines.map((l) => l.bold), [true, true, false]);
});

test("buildLines は PDF 由来の太字フラグをフォント名より優先する", () => {
  const lines = buildLines([
    { ...item("Flagged bold", 72, 700, 12), fontName: "Helvetica", bold: true },
    {
      ...item("Flagged regular", 72, 680, 12),
      fontName: "Helvetica-Bold",
      bold: false,
    },
  ]);
  assertEquals(lines.map((l) => l.bold), [true, false]);
});

test("groupParagraphs は箇条書きの行で段落を分ける", () => {
  const lines = groupParagraphs([
    line("• First item", 72, 700),
    line("• Second item", 72, 685),
    line("• Third item", 72, 670),
  ], 0);
  assertEquals(lines.length, 3);
  assertEquals(lines[0][0].text, "• First item");
});

test("groupParagraphs は箇条書きの折り返し行を記号の字下げで分割しない", () => {
  const bullet = line("• A long item", 72, 700);
  const cont = line("continued on the next line", 90, 685);
  const lines = groupParagraphs([bullet, cont], 0);
  assertEquals(lines.length, 1);
});

test("analyzePage は日本語の折り返し行を空白なしで連結する", () => {
  const page: ExtractedPage = {
    pageNumber: 1,
    width: 595,
    height: 842,
    items: [
      item("これは日本語の", 72, 700),
      item("文章です。", 72, 685),
    ],
  };
  const layout = analyzePage(page);
  assertEquals(layout.blocks.length, 1);
  assertEquals(layout.blocks[0].originalText, "これは日本語の文章です。");
});

test("buildLines は分離したアクセント記号を合成文字に直す", () => {
  const lines = buildLines([
    item("Alku, P., B¨", 72, 700),
    item("ackstr¨", 72 + 57, 700),
    item("om, T.", 72 + 79, 700),
  ]);
  assertEquals(lines.length, 1);
  assertEquals(lines[0].text, "Alku, P., Bäckström, T.");
});

test("buildLines はアクセント記号を後続する母音に付ける", () => {
  const lines = buildLines([
    item("Schr¨", 72, 700),
    item("oder", 72 + 24, 700),
    item("Calzada and Socor´", 72, 685),
    item("ıa", 72 + 84, 685),
  ]);
  assertEquals(lines[0].text, "Schröder");
  assertEquals(lines[1].text, "Calzada and Socoría");
});

test("buildLines は句読点の前に空白を入れない", () => {
  const lines = buildLines([
    item("Calzada and Socor´", 72, 700),
    item("o", 72 + 84, 700),
    item(", J.", 72 + 93, 700),
  ]);
  assertEquals(lines[0].text, "Calzada and Socoró, J.");
});

function justifiedLine(
  text: string,
  x0: number,
  baselineY: number,
  x1: number,
): LineBox {
  const fs = 10;
  return {
    x0,
    y0: baselineY - fs * 0.25,
    x1,
    y1: baselineY + fs * 0.75,
    baselineY,
    text,
    fontSize: fs,
    bold: false,
  };
}

test("groupParagraphs は本文の字下げを段落の開始として分ける", () => {
  // 両端揃えの本文。字下げ行も右端はそろうため、中央揃えと誤判定しない。
  const lines = groupParagraphs([
    justifiedLine("previous paragraph last line ends here.", 72, 700, 222),
    justifiedLine("new paragraph first line ends mid-sentence", 86, 687, 222),
    justifiedLine("and continues at the left margin to its end.", 72, 674, 222),
  ], 0);
  assertEquals(lines.length, 2);
  assertEquals(lines[1].map((l) => l.text), [
    "new paragraph first line ends mid-sentence",
    "and continues at the left margin to its end.",
  ]);
});

test("groupParagraphs は参考文献のぶら下げインデントの折り返しを分けない", () => {
  const lines = groupParagraphs([
    justifiedLine("[3] A. Author, “Title of the work", 58, 700, 218),
    justifiedLine("and more,” in Proc. 2023.", 73, 687, 218),
    justifiedLine("[4] B. Author, “Another work,” in Proc", 58, 674, 218),
    justifiedLine("of the conference, 2022, pp. 1-10.", 73, 661, 218),
  ], 0);
  assertEquals(lines.length, 2);
  assertEquals(lines[0].length, 2);
  assertEquals(lines[1][0].text.startsWith("[4]"), true);
});

test("groupParagraphs はイニシャルで終わる文献行の折り返しを分けない", () => {
  const lines = groupParagraphs([
    justifiedLine("[17] Y. Ren, Y. Ruan, X. Tan, and T.-Y.", 58, 700, 218),
    justifiedLine("Liu, “FastSpeech,” in Proc. NeurIPS.", 73, 687, 218),
  ], 0);
  assertEquals(lines.length, 1);
});
