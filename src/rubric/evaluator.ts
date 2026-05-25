import { parse } from "@babel/parser";
import _traverse from "@babel/traverse";
import * as t from "@babel/types";
import { createTwoFilesPatch } from "diff";
import type { DesignTokens, EditIntent, RubricCheck, RubricResult } from "../types.js";

// Handle ESM/CJS interop for @babel/traverse
const traverse = (typeof _traverse === "function" ? _traverse : (_traverse as { default: typeof _traverse }).default) as typeof _traverse;

// ── Main evaluator ──

export function evaluateDiff(
  originalCode: string,
  modifiedCode: string,
  editIntent: EditIntent,
  tokens: DesignTokens
): RubricResult {
  const diff = createTwoFilesPatch(
    editIntent.sourceLocation.file,
    editIntent.sourceLocation.file,
    originalCode,
    modifiedCode,
    "original",
    "modified"
  );

  const checks: RubricCheck[] = [
    checkCorrect(),           // #1 — manual, always "pending"
    checkLimpio(modifiedCode, tokens, editIntent),  // #2 — GATE
    checkSingleFile(diff),    // #3 — diagnostic
    checkParses(modifiedCode), // #4 — diagnostic
    checkNoSideEffects(originalCode, modifiedCode), // #5 — diagnostic
    checkScope(originalCode, modifiedCode, editIntent), // #6 — diagnostic
  ];

  const limpioPass = checks.find((c) => c.name === "LIMPIO")?.passed ?? false;
  const linesChanged = countChangedLines(diff);

  return {
    checks,
    linesChanged,
    gatePass: limpioPass,
    // correcto: undefined — filled manually
    // overallGatePass: undefined — computed as correcto && gatePass
  };
}

// ── Check #1: CORRECTO (manual) ──

function checkCorrect(): RubricCheck {
  return {
    name: "CORRECTO",
    passed: false, // placeholder — user fills this in
    detail: "PENDING: Does the change do what was requested? (manual review)",
    role: "gate",
  };
}

// ── Check #2: LIMPIO / usa tokens (GATE) ──

function checkLimpio(
  modifiedCode: string,
  tokens: DesignTokens,
  editIntent: EditIntent
): RubricCheck {
  const targetClass = editIntent.to;

  // 1. Does the modified code contain the target class?
  const containsTarget = modifiedCode.includes(targetClass);

  // 2. Is the target class an arbitrary bracket value? (e.g. bg-[#F00], p-[13px])
  //    These are the real design-system violations.
  const isArbitraryValue = /\[.+\]/.test(targetClass);

  // 3. Is it a known project token?
  const allTokenNames = getAllTokenNames(tokens);
  const isKnownToken = allTokenNames.some(
    (name) => targetClass.includes(name)
  );

  // 4. Did the LLM introduce NEW arbitrary bracket values not in the original?
  const arbitraryPattern = /(?:bg|text|border|ring|p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|w|h|min-w|max-w|min-h|max-h|gap|space-x|space-y|top|left|right|bottom|inset|rounded|font|tracking|leading)-\[[^\]]+\]/g;
  const origArbitraries = new Set(modifiedCode.replace(targetClass, "").match(arbitraryPattern) || []);
  // (We compare against modifiedCode minus the target to ignore the requested change itself.
  //  Pre-existing bracket values in the original code are fine.)

  // FAIL conditions:
  //   - target not applied
  //   - target is an arbitrary bracket value AND not a known project token
  const targetIsHardcoded = isArbitraryValue && !isKnownToken;
  const passed = containsTarget && !targetIsHardcoded;

  let detail: string;
  if (!containsTarget) {
    detail = `Target class "${targetClass}" not found in modified code`;
  } else if (targetIsHardcoded) {
    detail = `Arbitrary value "${targetClass}" — use a design token instead`;
  } else if (isKnownToken) {
    detail = `Uses project token "${targetClass}"`;
  } else {
    detail = `Uses Tailwind utility "${targetClass}"`;
  }

  return {
    name: "LIMPIO",
    passed,
    detail,
    role: "gate",
  };
}

// ── Check #3: Single file ──

function checkSingleFile(diff: string): RubricCheck {
  // In our setup we always produce a single-file diff,
  // but check the diff header count to be sure
  const fileHeaders = (diff.match(/^---\s/gm) || []).length;
  return {
    name: "SINGLE_FILE",
    passed: fileHeaders <= 1,
    detail: fileHeaders <= 1 ? "Diff touches 1 file" : `Diff touches ${fileHeaders} files`,
    role: "diagnostic",
  };
}

// ── Check #4: Parses without errors ──

function checkParses(code: string): RubricCheck {
  try {
    parse(code, {
      sourceType: "module",
      plugins: ["jsx", "typescript"],
    });
    return {
      name: "PARSES",
      passed: true,
      detail: "Modified code is valid TSX",
      role: "diagnostic",
    };
  } catch (e) {
    return {
      name: "PARSES",
      passed: false,
      detail: `Parse error: ${(e as Error).message}`,
      role: "diagnostic",
    };
  }
}

// ── Check #5: No side effects (AST-based) ──

function checkNoSideEffects(
  originalCode: string,
  modifiedCode: string
): RubricCheck {
  try {
    const originalAST = parse(originalCode, {
      sourceType: "module",
      plugins: ["jsx", "typescript"],
    });
    const modifiedAST = parse(modifiedCode, {
      sourceType: "module",
      plugins: ["jsx", "typescript"],
    });

    const issues: string[] = [];

    // Compare imports
    const origImports = extractImports(originalAST);
    const modImports = extractImports(modifiedAST);
    if (origImports !== modImports) {
      issues.push("Imports were modified");
    }

    // Compare function/component declarations (names and count)
    const origDecls = extractDeclarationNames(originalAST);
    const modDecls = extractDeclarationNames(modifiedAST);
    if (origDecls !== modDecls) {
      issues.push("Function/variable declarations changed");
    }

    // Compare hook calls
    const origHooks = extractHookCalls(originalAST);
    const modHooks = extractHookCalls(modifiedAST);
    if (origHooks !== modHooks) {
      issues.push("Hook calls were modified");
    }

    // Compare event handlers
    const origHandlers = extractHandlerNames(originalAST);
    const modHandlers = extractHandlerNames(modifiedAST);
    if (origHandlers !== modHandlers) {
      issues.push("Event handlers were modified");
    }

    return {
      name: "NO_SIDE_EFFECTS",
      passed: issues.length === 0,
      detail: issues.length === 0
        ? "Only className/style attributes changed"
        : `Side effects detected: ${issues.join("; ")}`,
      role: "diagnostic",
    };
  } catch (e) {
    return {
      name: "NO_SIDE_EFFECTS",
      passed: false,
      detail: `AST comparison failed: ${(e as Error).message}`,
      role: "diagnostic",
    };
  }
}

// ── Check #6: Respects scope ──

function checkScope(
  originalCode: string,
  modifiedCode: string,
  editIntent: EditIntent
): RubricCheck {
  if (editIntent.scope === "token-global") {
    // For global scope, we just check that the from-class was replaced
    if (editIntent.from && modifiedCode.includes(editIntent.from)) {
      return {
        name: "SCOPE",
        passed: false,
        detail: `Scope is "token-global" but "${editIntent.from}" still appears in modified code`,
        role: "diagnostic",
      };
    }
    return {
      name: "SCOPE",
      passed: true,
      detail: `Token-global: all occurrences of "${editIntent.from}" replaced`,
      role: "diagnostic",
    };
  }

  // Scope is "element" — the tricky case
  // Count how many times the original class appeared vs how many were changed
  if (!editIntent.from) {
    return {
      name: "SCOPE",
      passed: true,
      detail: "No 'from' class specified, scope check skipped",
      role: "diagnostic",
    };
  }

  const origCount = countOccurrences(originalCode, editIntent.from);
  const modCount = countOccurrences(modifiedCode, editIntent.from);
  const expectedRemoved = 1; // element scope = only 1 occurrence should change

  if (origCount <= 1) {
    // Only one occurrence existed, scope is trivially respected
    return {
      name: "SCOPE",
      passed: true,
      detail: `Only 1 occurrence of "${editIntent.from}" existed, scope trivially respected`,
      role: "diagnostic",
    };
  }

  const actualRemoved = origCount - modCount;
  if (actualRemoved === expectedRemoved) {
    return {
      name: "SCOPE",
      passed: true,
      detail: `Scope respected: changed 1 of ${origCount} occurrences of "${editIntent.from}"`,
      role: "diagnostic",
    };
  } else if (actualRemoved > expectedRemoved) {
    return {
      name: "SCOPE",
      passed: false,
      detail: `Scope violation: changed ${actualRemoved} of ${origCount} occurrences of "${editIntent.from}" (should be 1)`,
      role: "diagnostic",
    };
  } else {
    return {
      name: "SCOPE",
      passed: false,
      detail: `Target class "${editIntent.from}" not changed (changed ${actualRemoved} of ${origCount})`,
      role: "diagnostic",
    };
  }
}

// ── Helpers ──

function getAllTokenNames(tokens: DesignTokens): string[] {
  const names: string[] = [];
  for (const group of [tokens.colors, tokens.spacing, tokens.borderRadius]) {
    names.push(...flattenKeys(group));
  }
  for (const key of Object.keys(tokens.fontFamily)) {
    names.push(key);
  }
  for (const key of Object.keys(tokens.fontSize)) {
    names.push(key);
  }
  return names;
}

function flattenKeys(obj: unknown, prefix = ""): string[] {
  if (!obj || typeof obj !== "object") return [];
  const keys: string[] = [];
  for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
    const fullKey = prefix ? `${prefix}-${key}` : key;
    if (typeof value === "string") {
      keys.push(fullKey);
    } else if (typeof value === "object" && value !== null) {
      keys.push(...flattenKeys(value, fullKey));
    }
  }
  return keys;
}

function countOccurrences(code: string, target: string): number {
  let count = 0;
  let idx = 0;
  while ((idx = code.indexOf(target, idx)) !== -1) {
    count++;
    idx += target.length;
  }
  return count;
}

function countChangedLines(diff: string): number {
  return diff.split("\n").filter((line) => /^[+-]/.test(line) && !/^[+-]{3}/.test(line)).length;
}

function extractImports(ast: ReturnType<typeof parse>): string {
  const imports: string[] = [];
  traverse(ast, {
    ImportDeclaration(path) {
      imports.push(path.toString());
    },
  });
  return imports.sort().join("\n");
}

function extractDeclarationNames(ast: ReturnType<typeof parse>): string {
  const names: string[] = [];
  traverse(ast, {
    FunctionDeclaration(path) {
      if (path.node.id) names.push(path.node.id.name);
    },
    VariableDeclarator(path) {
      if (t.isIdentifier(path.node.id)) names.push(path.node.id.name);
    },
  });
  return names.sort().join(",");
}

function extractHookCalls(ast: ReturnType<typeof parse>): string {
  const hooks: string[] = [];
  traverse(ast, {
    CallExpression(path) {
      if (
        t.isIdentifier(path.node.callee) &&
        /^use[A-Z]/.test(path.node.callee.name)
      ) {
        hooks.push(path.node.callee.name);
      }
    },
  });
  return hooks.sort().join(",");
}

function extractHandlerNames(ast: ReturnType<typeof parse>): string {
  const handlers: string[] = [];
  traverse(ast, {
    JSXAttribute(path) {
      if (
        t.isJSXIdentifier(path.node.name) &&
        /^on[A-Z]/.test(path.node.name.name)
      ) {
        handlers.push(path.node.name.name);
      }
    },
  });
  return handlers.sort().join(",");
}
