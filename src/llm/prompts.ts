import type { DesignTokens, EditIntent } from "../types.js";

/**
 * Build the system prompt for the LLM.
 * This sets the constraints and role.
 */
export function buildSystemPrompt(): string {
  return `You are a precise code editor for React + Tailwind CSS components.

## Your task
You receive a React component file and a structured edit instruction. You must return the COMPLETE modified file with ONLY the requested style change applied.

## Hard constraints — violating ANY of these is a failure

1. **SINGLE FILE**: Only modify the file you receive. Never suggest changes to other files.
2. **STYLE-ONLY**: Only change Tailwind CSS classes (className) or inline style values. NEVER touch:
   - Component logic, state, hooks, handlers, effects
   - Imports or exports
   - Props interfaces or types
   - JSX structure (no adding/removing/moving elements)
   - Comments
3. **USE TOKENS**: Use ONLY the Tailwind classes/tokens provided in the available tokens list. Never use arbitrary hex colors, pixel values, or classes not in the token list.
4. **RESPECT SCOPE**:
   - If scope is "element", change ONLY the specific element identified by the source location. Other elements sharing the same class MUST remain unchanged, even if they use the same token you're replacing.
   - If scope is "token-global", change ALL occurrences of the specified class in the file.
5. **MINIMAL CHANGE**: Change only what is necessary. Do not "clean up", refactor, reformat, or "improve" anything else.

## Response format
Return ONLY the complete modified file content. No markdown fences, no explanation, no commentary. Just the code.`;
}

/**
 * Build the user prompt with the component code, tokens, and edit intent.
 */
export function buildUserPrompt(
  componentCode: string,
  tokens: DesignTokens,
  editIntent: EditIntent
): string {
  const tokenSummary = formatTokensForPrompt(tokens);
  const scopeExplanation =
    editIntent.scope === "element"
      ? `SCOPE: ELEMENT-ONLY — Change ONLY the element at line ${editIntent.sourceLocation.line}, column ${editIntent.sourceLocation.column}. If other elements in this file use the same class "${editIntent.from ?? "(any)"}", do NOT change them.`
      : `SCOPE: TOKEN-GLOBAL — Change ALL occurrences of "${editIntent.from}" to "${editIntent.to}" throughout this file.`;

  return `## Component file: ${editIntent.sourceLocation.file}

\`\`\`tsx
${componentCode}
\`\`\`

## Available design tokens from this project's Tailwind config

${tokenSummary}

## Edit instruction

- **Property**: ${editIntent.property}
${editIntent.from ? `- **From**: \`${editIntent.from}\`` : ""}
- **To**: \`${editIntent.to}\`
- **Target element**: ${editIntent.elementDescription ?? `Line ${editIntent.sourceLocation.line}`}
- **${scopeExplanation}**

## Source location
- File: ${editIntent.sourceLocation.file}
- Line: ${editIntent.sourceLocation.line}
- Column: ${editIntent.sourceLocation.column}

Return the complete modified file content now.`;
}

/**
 * Format tokens into a readable summary for the LLM prompt.
 */
function formatTokensForPrompt(tokens: DesignTokens): string {
  const sections: string[] = [];

  if (Object.keys(tokens.colors).length > 0) {
    sections.push(`### Colors\n${formatGroup(tokens.colors)}`);
  }
  if (Object.keys(tokens.spacing).length > 0) {
    sections.push(`### Spacing\n${formatGroup(tokens.spacing)}`);
  }
  if (Object.keys(tokens.fontFamily).length > 0) {
    sections.push(
      `### Font Families\n${Object.entries(tokens.fontFamily)
        .map(([k, v]) => `- ${k}: ${Array.isArray(v) ? v.join(", ") : v}`)
        .join("\n")}`
    );
  }
  if (Object.keys(tokens.fontSize).length > 0) {
    sections.push(`### Font Sizes\n${formatGroup(tokens.fontSize)}`);
  }
  if (Object.keys(tokens.borderRadius).length > 0) {
    sections.push(`### Border Radius\n${formatGroup(tokens.borderRadius)}`);
  }

  return sections.join("\n\n");
}

function formatGroup(
  group: Record<string, unknown>,
  prefix = ""
): string {
  const lines: string[] = [];
  for (const [key, value] of Object.entries(group)) {
    const fullKey = prefix ? `${prefix}-${key}` : key;
    if (typeof value === "string") {
      lines.push(`- ${fullKey}: ${value}`);
    } else if (Array.isArray(value)) {
      lines.push(`- ${fullKey}: ${value[0]}`);
    } else if (typeof value === "object" && value !== null) {
      lines.push(formatGroup(value as Record<string, unknown>, fullKey));
    }
  }
  return lines.join("\n");
}
