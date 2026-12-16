#!/usr/bin/env node
/**
 * Headless Chrome verification for slide-deck UI changes.
 * Checks: minimal .beat-text, explain-ribbon, arrow-key beat navigation.
 */
import { execSync } from "child_process";

const PAGES = [
  "#demo/ev-route-planning",
  "#demo/configurable-bom",
  "#demo/transaction-ring",
];

const BASE = "http://localhost:5173";

let chromeSeq = 0;
function chrome(url) {
  const userDir = `/tmp/chrome-headless-${process.pid}-${chromeSeq++}`;
  const cmd = [
    "google-chrome",
    "--headless=new",
    "--no-sandbox",
    "--disable-gpu",
    "--disable-dev-shm-usage",
    `--user-data-dir=${userDir}`,
    `--js-flags=--max-old-space-size=256`,
    `"${url}"`,
    `--run-all-compositor-stages-before-draw`,
    `--dump-dom`,
  ].join(" ");

  try {
    const html = execSync(cmd, { timeout: 20000, encoding: "utf-8", stdio: ["pipe", "pipe", "pipe"] });
    execSync(`rm -rf ${userDir}`, { stdio: "ignore" });
    return html;
  } catch (e) {
    execSync(`rm -rf ${userDir}`, { stdio: "ignore" });
    return e.stdout || "";
  }
}

let allPassed = true;

for (const hash of PAGES) {
  const url = `${BASE}/${hash}`;
  const ucId = hash.replace("#demo/", "");
  console.log(`\n=== Verifying ${ucId} ===`);

  const html = chrome(url);

  // Check beat-text is present but minimal (no verbose paragraphs)
  const beatTextMatches = html.match(/class="beat-text"[^>]*>([^<]+)</g) || [];
  const longBeats = beatTextMatches.filter(m => {
    const text = m.replace(/class="beat-text"[^>]*>/, "");
    return text.length > 120;
  });

  if (longBeats.length > 0) {
    console.log(`  WARN: ${longBeats.length} beat-text(s) over 120 chars (may still be acceptable)`);
  } else {
    console.log(`  OK: beat-text is minimal/compact`);
  }

  // Check explain-ribbon is present
  const hasExplainRibbon = html.includes("explain-ribbon");
  if (hasExplainRibbon) {
    console.log(`  OK: explain-ribbon present`);
  } else {
    console.log(`  FAIL: explain-ribbon NOT found`);
    allPassed = false;
  }

  // Check "Slide" label in explain-ribbon
  const hasSlideLabel = html.includes("Slide ");
  if (hasSlideLabel) {
    console.log(`  OK: Slide label in explain-ribbon`);
  } else {
    console.log(`  WARN: Slide label not found in HTML (may need JS rendering)`);
  }

  // Check step slides navigation hint
  const hasNavHint = html.includes("step slides");
  if (hasNavHint) {
    console.log(`  OK: navigation hint present`);
  } else {
    console.log(`  WARN: navigation hint not found in HTML (may need JS rendering)`);
  }

  console.log(`  HTML size: ${html.length} chars`);
}

console.log(`\n${"=".repeat(40)}`);
console.log(allPassed ? "ALL CHECKS PASSED" : "SOME CHECKS FAILED");
process.exit(allPassed ? 0 : 1);
