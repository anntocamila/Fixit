/**
 * Fixit Spike — CLI runner
 *
 * Usage:
 *   npx tsx src/spike.ts                         # dry-run: validates setup
 *   npx tsx src/spike.ts --run                    # runs all test cases
 *   npx tsx src/spike.ts --run --case color-simple # runs a single case
 *   npx tsx src/spike.ts --mark                   # interactive: mark CORRECTO on results
 */

import { readFile, writeFile, mkdir } from "fs/promises";
import { existsSync } from "fs";
import { join, resolve } from "path";
import { createTwoFilesPatch } from "diff";
import { findTailwindConfig, extractTokens } from "./scanner/tokens.js";
import { requestEdit } from "./llm/bridge.js";
import { evaluateDiff } from "./rubric/evaluator.js";
import type { TestCase, SpikeResult, RubricResult } from "./types.js";
import { createInterface } from "readline";

const ROOT = resolve(import.meta.dirname, "..");
const FIXTURES_DIR = join(ROOT, "test-fixtures");
const CASES_FILE = join(ROOT, "test-cases", "cases.json");
const RESULTS_DIR = join(ROOT, "test-cases", "results");

// ── Main ──

async function main() {
  const args = process.argv.slice(2);
  const shouldRun = args.includes("--run");
  const shouldMark = args.includes("--mark");
  const caseFilter = args.find((_, i) => args[i - 1] === "--case");

  if (shouldMark) {
    await markCorrect();
    return;
  }

  // Validate setup
  console.log("=== Fixit Spike ===\n");

  // 1. Check fixtures
  const configPath = findTailwindConfig(FIXTURES_DIR);
  if (!configPath) {
    console.error("ERROR: No tailwind.config.* found in test-fixtures/");
    console.error("       Copy your real Tailwind config there. See test-fixtures/README.md");
    process.exit(1);
  }
  console.log(`Tailwind config: ${configPath}`);

  // 2. Extract tokens
  const tokens = await extractTokens(configPath);
  const colorCount = Object.keys(tokens.colors).length;
  const spacingCount = Object.keys(tokens.spacing).length;
  console.log(`Tokens extracted: ${colorCount} color groups, ${spacingCount} spacing values`);

  // 3. Load test cases
  if (!existsSync(CASES_FILE)) {
    console.error(`ERROR: No test cases found at ${CASES_FILE}`);
    console.error("       Create your test cases. See test-cases/cases.template.json");
    process.exit(1);
  }

  const casesRaw = await readFile(CASES_FILE, "utf-8");
  let cases: TestCase[] = JSON.parse(casesRaw);

  if (caseFilter) {
    cases = cases.filter((c) => c.id === caseFilter);
    if (cases.length === 0) {
      console.error(`ERROR: No test case with id "${caseFilter}"`);
      process.exit(1);
    }
  }

  console.log(`Test cases loaded: ${cases.length}`);

  // Validate all component files exist
  for (const tc of cases) {
    const compPath = join(FIXTURES_DIR, tc.componentFile);
    if (!existsSync(compPath)) {
      console.error(`ERROR: Component file not found: ${compPath}`);
      console.error(`       Referenced by test case "${tc.id}"`);
      process.exit(1);
    }
  }
  console.log("All component files found.\n");

  if (!shouldRun) {
    console.log("Dry run complete. Use --run to execute test cases.");
    console.log("Make sure ANTHROPIC_API_KEY is set in your environment.");
    return;
  }

  // Check API key
  if (!process.env.ANTHROPIC_API_KEY) {
    console.error("ERROR: ANTHROPIC_API_KEY not set");
    process.exit(1);
  }

  // Run cases
  await mkdir(RESULTS_DIR, { recursive: true });
  const results: SpikeResult[] = [];

  for (const tc of cases) {
    console.log(`\n── Case: ${tc.id} ──`);
    console.log(`   ${tc.description}`);

    try {
      const componentCode = await readFile(
        join(FIXTURES_DIR, tc.componentFile),
        "utf-8"
      );

      console.log("   Calling Claude API...");
      const llmResult = await requestEdit(componentCode, tokens, tc.editIntent);
      console.log(`   Tokens: ${llmResult.inputTokens} in / ${llmResult.outputTokens} out`);

      const diff = createTwoFilesPatch(
        tc.editIntent.sourceLocation.file,
        tc.editIntent.sourceLocation.file,
        componentCode,
        llmResult.modifiedCode,
        "original",
        "modified"
      );

      const rubric = evaluateDiff(
        componentCode,
        llmResult.modifiedCode,
        tc.editIntent,
        tokens
      );

      const result: SpikeResult = {
        caseId: tc.id,
        originalCode: componentCode,
        modifiedCode: llmResult.modifiedCode,
        diff,
        rubric,
        editIntent: tc.editIntent,
      };

      results.push(result);
      printCaseResult(result);
    } catch (e) {
      const error = (e as Error).message;
      console.log(`   ERROR: ${error}`);
      results.push({
        caseId: tc.id,
        originalCode: "",
        modifiedCode: "",
        diff: "",
        rubric: {
          checks: [],
          linesChanged: 0,
          gatePass: false,
        },
        editIntent: tc.editIntent,
        error,
      });
    }
  }

  // Save results
  const resultsPath = join(RESULTS_DIR, `run-${timestamp()}.json`);
  await writeFile(resultsPath, JSON.stringify(results, null, 2));
  console.log(`\nResults saved to: ${resultsPath}`);

  // Print summary
  printSummary(results);
}

// ── Output formatting ──

function printCaseResult(result: SpikeResult) {
  console.log(`\n   Diff (${result.rubric.linesChanged} lines changed):`);
  // Print a compact diff (only changed lines with some context)
  const diffLines = result.diff.split("\n");
  for (const line of diffLines) {
    if (line.startsWith("+") && !line.startsWith("+++")) {
      console.log(`   \x1b[32m${line}\x1b[0m`);
    } else if (line.startsWith("-") && !line.startsWith("---")) {
      console.log(`   \x1b[31m${line}\x1b[0m`);
    }
  }

  console.log("\n   Rubric:");
  for (const check of result.rubric.checks) {
    const icon = check.name === "CORRECTO" ? "?" : check.passed ? "+" : "X";
    const color = check.name === "CORRECTO" ? "\x1b[33m" : check.passed ? "\x1b[32m" : "\x1b[31m";
    const roleTag = check.role === "gate" ? " [GATE]" : "";
    console.log(`   ${color}[${icon}] ${check.name}${roleTag}: ${check.detail}\x1b[0m`);
  }
}

function printSummary(results: SpikeResult[]) {
  console.log("\n\n=== SUMMARY ===\n");

  const total = results.length;
  const errors = results.filter((r) => r.error).length;
  const ran = total - errors;

  // Mechanical checks (diagnostic)
  const diagnosticNames = ["SINGLE_FILE", "PARSES", "NO_SIDE_EFFECTS", "SCOPE"];
  for (const name of diagnosticNames) {
    const passed = results.filter(
      (r) => !r.error && r.rubric.checks.find((c) => c.name === name)?.passed
    ).length;
    console.log(`  ${name}: ${passed}/${ran}`);
  }

  // LIMPIO (gate auto)
  const limpioPass = results.filter((r) => !r.error && r.rubric.gatePass).length;
  console.log(`\n  LIMPIO (auto gate): ${limpioPass}/${ran}`);

  // CORRECTO needs manual review
  console.log(`  CORRECTO: pending manual review`);
  console.log(`\n  Run 'npx tsx src/spike.ts --mark' to mark CORRECTO on results.`);
  console.log(`  Gate (CORRECTO + LIMPIO): computed after marking.\n`);

  if (errors > 0) {
    console.log(`  Errors: ${errors}/${total} cases failed to run`);
    for (const r of results.filter((r) => r.error)) {
      console.log(`    - ${r.caseId}: ${r.error}`);
    }
  }
}

// ── Manual CORRECTO marking ──

async function markCorrect() {
  // Find the latest results file
  if (!existsSync(RESULTS_DIR)) {
    console.error("No results directory found. Run --run first.");
    process.exit(1);
  }

  const { readdirSync } = await import("fs");
  const files = readdirSync(RESULTS_DIR)
    .filter((f: string) => f.startsWith("run-") && f.endsWith(".json"))
    .sort()
    .reverse();

  if (files.length === 0) {
    console.error("No result files found. Run --run first.");
    process.exit(1);
  }

  const latestFile = join(RESULTS_DIR, files[0]);
  console.log(`Loading results from: ${latestFile}\n`);

  const results: SpikeResult[] = JSON.parse(await readFile(latestFile, "utf-8"));

  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const ask = (q: string): Promise<string> =>
    new Promise((resolve) => rl.question(q, resolve));

  for (const result of results) {
    if (result.error) {
      console.log(`\n── ${result.caseId}: SKIPPED (error) ──`);
      continue;
    }

    console.log(`\n── ${result.caseId} ──`);
    console.log(`   Intent: ${result.editIntent.property} → ${result.editIntent.to}`);
    console.log(`   Scope: ${result.editIntent.scope}`);

    // Show diff
    const diffLines = result.diff.split("\n");
    for (const line of diffLines) {
      if (line.startsWith("+") && !line.startsWith("+++")) {
        console.log(`   \x1b[32m${line}\x1b[0m`);
      } else if (line.startsWith("-") && !line.startsWith("---")) {
        console.log(`   \x1b[31m${line}\x1b[0m`);
      }
    }

    const answer = await ask("   CORRECTO? (y/n): ");
    const correcto = answer.trim().toLowerCase() === "y";

    const correctoCheck = result.rubric.checks.find((c) => c.name === "CORRECTO");
    if (correctoCheck) {
      correctoCheck.passed = correcto;
      correctoCheck.detail = correcto ? "User confirmed correct" : "User marked incorrect";
    }
    result.rubric.correcto = correcto;
    result.rubric.overallGatePass = correcto && result.rubric.gatePass;
  }

  rl.close();

  // Save updated results
  await writeFile(latestFile, JSON.stringify(results, null, 2));
  console.log(`\nResults updated in: ${latestFile}`);

  // Print final gate report
  const ran = results.filter((r) => !r.error);
  const gatePass = ran.filter((r) => r.rubric.overallGatePass).length;
  const total = ran.length;
  const rate = total > 0 ? Math.round((gatePass / total) * 100) : 0;

  console.log("\n=== GATE REPORT ===");
  console.log(`  CORRECTO + LIMPIO (first try): ${gatePass}/${total} (${rate}%)`);
  console.log(`  Threshold: 80%`);
  console.log(`  Result: ${rate >= 80 ? "GO" : "NO-GO"}\n`);

  // Per-case breakdown
  for (const r of ran) {
    const icon = r.rubric.overallGatePass ? "PASS" : "FAIL";
    const reasons: string[] = [];
    if (!r.rubric.correcto) reasons.push("not correct");
    if (!r.rubric.gatePass) reasons.push("not limpio");
    console.log(
      `  ${icon}: ${r.caseId}${reasons.length ? ` (${reasons.join(", ")})` : ""}`
    );
  }
}

// ── Utils ──

function timestamp(): string {
  return new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
}

main().catch((e) => {
  console.error("Fatal error:", e);
  process.exit(1);
});
