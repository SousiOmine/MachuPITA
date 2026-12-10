import { assertEquals } from "@std/assert";
import { normalizeMathAlphanumerics } from "../engine/core/text.ts";

Deno.test("normalizeMathAlphanumerics は数学用英字を通常文字へ直す", () => {
  assertEquals(
    normalizeMathAlphanumerics("𝐹(1,342) = 838.7, 𝑝 < 2 × 10, partial 𝜂%"),
    "F(1,342) = 838.7, p < 2 × 10, partial η%",
  );
  assertEquals(
    normalizeMathAlphanumerics("𝑋(𝜔) = 𝑐& + 2 ∑ 𝑐' cos 𝑚𝜔"),
    "X(ω) = c& + 2 ∑ c' cos mω",
  );
});

Deno.test("normalizeMathAlphanumerics は通常の文字を変えない", () => {
  assertEquals(
    normalizeMathAlphanumerics("F(1,342) = 838.7, p < 0.01, η²"),
    "F(1,342) = 838.7, p < 0.01, η²",
  );
});
