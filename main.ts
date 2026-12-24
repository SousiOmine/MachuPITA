#!/usr/bin/env bun
import { runCli } from "./cli/run.ts";

if (import.meta.main) {
  await runCli(process.argv.slice(2));
}
