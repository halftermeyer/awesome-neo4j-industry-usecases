/**
 * CI check: verifies ArrowLeft / ArrowRight keyboard navigation semantics.
 *
 * Run: npx tsx src/checks/keyboardNavCheck.ts
 * Exits 0 on success, 1 on failure.
 */

import { readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { resolveArrowKeyAction, type ArrowNavAction, type ArrowKeyInput } from "../lib/keyboardNav";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const cases: Array<{ name: string; input: ArrowKeyInput; expected: ArrowNavAction }> = [
  {
    name: "stage: ArrowRight steps to next beat (not next UC)",
    input: { key: "ArrowRight", view: "stage" },
    expected: "beat-next",
  },
  {
    name: "stage: ArrowLeft steps to previous beat (not previous UC)",
    input: { key: "ArrowLeft", view: "stage" },
    expected: "beat-prev",
  },
  {
    name: "stage: Shift+ArrowRight switches to next UC",
    input: { key: "ArrowRight", view: "stage", shiftKey: true },
    expected: "tour-next",
  },
  {
    name: "stage: Shift+ArrowLeft switches to previous UC",
    input: { key: "ArrowLeft", view: "stage", shiftKey: true },
    expected: "tour-prev",
  },
  {
    name: "atlas: ArrowRight steps tour forward",
    input: { key: "ArrowRight", view: "atlas" },
    expected: "tour-next",
  },
  {
    name: "list: ArrowLeft steps tour backward",
    input: { key: "ArrowLeft", view: "list" },
    expected: "tour-prev",
  },
  {
    name: "stage: Meta+ArrowLeft does not hijack browser back",
    input: { key: "ArrowLeft", view: "stage", metaKey: true },
    expected: null,
  },
  {
    name: "stage: non-arrow key returns null",
    input: { key: "Enter", view: "stage" },
    expected: null,
  },
  {
    name: "ontology-viewer: ArrowRight does not hijack into tour",
    input: { key: "ArrowRight", view: "ontology-viewer" },
    expected: null,
  },
];

const errors: string[] = [];

for (const tc of cases) {
  const actual = resolveArrowKeyAction(tc.input);
  if (actual !== tc.expected) {
    errors.push(`${tc.name}: expected ${String(tc.expected)}, got ${String(actual)}`);
  }
}

// Verify App.tsx uses resolveArrowKeyAction and has only one keydown listener
const appSource = readFileSync(join(__dirname, "..", "App.tsx"), "utf-8");
if (!appSource.includes("resolveArrowKeyAction")) {
  errors.push("App.tsx must use resolveArrowKeyAction for arrow-key handling");
}
const keydownMatches = appSource.match(/addEventListener\(\s*["']keydown["']/g) ?? [];
if (keydownMatches.length !== 1) {
  errors.push(`Expected exactly 1 window keydown listener in App.tsx, found ${keydownMatches.length}`);
}

console.log(`keyboardNav CI check: ${cases.length} cases + App.tsx listener guard`);
if (errors.length > 0) {
  for (const e of errors) console.error(`  ✗ ${e}`);
  process.exit(1);
} else {
  console.log("  ✓ All checks passed");
  process.exit(0);
}
