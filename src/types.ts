// ── Design Tokens ──

export interface DesignTokens {
  colors: Record<string, string | Record<string, string>>;
  spacing: Record<string, string>;
  fontFamily: Record<string, string[]>;
  fontSize: Record<string, string | [string, Record<string, string>]>;
  borderRadius: Record<string, string>;
  // Raw config for the LLM to reference
  rawExtend: Record<string, unknown>;
}

// ── Edit Intent ──

export interface SourceLocation {
  file: string;       // path relative to project root
  line: number;       // 1-based
  column: number;     // 1-based
}

export type EditScope = "element" | "token-global";

export interface EditIntent {
  // What to change
  property: string;          // e.g. "backgroundColor", "padding", "fontSize"
  from?: string;             // current Tailwind class, e.g. "bg-blue-500"
  to: string;                // desired Tailwind class, e.g. "bg-brand-600"

  // Where to change it
  sourceLocation: SourceLocation;  // file+line+column of target element
  elementDescription?: string;     // human hint, e.g. "the primary CTA button"

  // Scope control
  scope: EditScope;
  // "element"       → only THIS element, even if others share the same class
  // "token-global"  → change everywhere this token appears in the file
}

// ── Rubric ──

export interface RubricCheck {
  name: string;
  passed: boolean;
  detail: string;
  role: "gate" | "diagnostic";
}

export interface RubricResult {
  checks: RubricCheck[];
  linesChanged: number;              // informational only
  gatePass: boolean;                 // LIMPIO passed (CORRECTO is manual)
  correcto?: boolean;                // filled in manually by user
  overallGatePass?: boolean;         // CORRECTO + LIMPIO, computed after manual review
}

// ── Spike Result ──

export interface SpikeResult {
  caseId: string;
  originalCode: string;
  modifiedCode: string;
  diff: string;
  rubric: RubricResult;
  editIntent: EditIntent;
  error?: string;
}

// ── Test Case ──

export interface TestCase {
  id: string;
  description: string;
  componentFile: string;             // relative to test-fixtures/
  editIntent: EditIntent;
  expectedBehavior: string;          // human description of what SHOULD happen
  scopeNote?: string;                // for scope cases: what should NOT change
}
