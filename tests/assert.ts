import nodeAssert from "node:assert/strict";
import { test as bunTest } from "bun:test";

/** name, fn または name, options, fn の形で bun:test に登録する。 */
export function test(
  name: string,
  a: (() => unknown) | Record<string, unknown>,
  b?: () => unknown,
): void {
  const fn = typeof a === "function" ? a : b;
  if (!fn) throw new Error("test function is missing");
  bunTest(name, async () => {
    await fn();
  }, 180000);
}

export function assert(expr: unknown, msg?: string): void {
  nodeAssert.ok(expr, msg);
}

export function assertEquals<T>(actual: T, expected: T, msg?: string): void {
  nodeAssert.deepStrictEqual(actual, expected, msg);
}

export function assertFalse(expr: unknown, msg?: string): void {
  nodeAssert.ok(!expr, msg);
}

export function assertExists<T>(value: T, msg?: string): void {
  nodeAssert.ok(value !== null && value !== undefined, msg);
}

export function assertThrows(
  fn: () => unknown,
  ErrorClass?: new (...args: never[]) => Error,
  msgIncludes?: string,
  msg?: string,
): void {
  let thrown: unknown;
  let didThrow = false;
  try {
    fn();
  } catch (err) {
    thrown = err;
    didThrow = true;
  }
  if (!didThrow) throw new Error(msg ?? "expected the function to throw");
  checkError(thrown, ErrorClass, msgIncludes, msg);
}

export async function assertRejects(
  fn: () => Promise<unknown>,
  ErrorClass?: new (...args: never[]) => Error,
  msgIncludes?: string,
  msg?: string,
): Promise<void> {
  let thrown: unknown;
  let didThrow = false;
  try {
    await fn();
  } catch (err) {
    thrown = err;
    didThrow = true;
  }
  if (!didThrow) throw new Error(msg ?? "expected the promise to reject");
  checkError(thrown, ErrorClass, msgIncludes, msg);
}

function checkError(
  thrown: unknown,
  ErrorClass?: new (...args: never[]) => Error,
  msgIncludes?: string,
  msg?: string,
): void {
  if (ErrorClass && !(thrown instanceof ErrorClass)) {
    throw new Error(
      msg ??
        `expected error ${ErrorClass.name}, got ${
          thrown instanceof Error ? thrown.name : String(thrown)
        }`,
    );
  }
  if (msgIncludes) {
    const text = thrown instanceof Error ? thrown.message : String(thrown);
    if (!text.includes(msgIncludes)) {
      throw new Error(
        msg ?? `expected error message to include "${msgIncludes}", got "${text}"`,
      );
    }
  }
}
