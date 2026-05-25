import { readFile } from "fs/promises";
import { existsSync } from "fs";
import { join } from "path";
import type { DesignTokens } from "../types.js";

const CONFIG_FILENAMES = [
  "tailwind.config.ts",
  "tailwind.config.js",
  "tailwind.config.mjs",
  "tailwind.config.cjs",
];

/**
 * Find the Tailwind config file in a project directory.
 */
export function findTailwindConfig(projectDir: string): string | null {
  for (const filename of CONFIG_FILENAMES) {
    const fullPath = join(projectDir, filename);
    if (existsSync(fullPath)) return fullPath;
  }
  return null;
}

/**
 * Extract design tokens from a Tailwind config file.
 *
 * Strategy: we read the raw file and eval it in a controlled way.
 * For v0/spike this handles the common case: a config that exports
 * an object with theme.extend or theme. We strip TypeScript syntax
 * (satisfies, import type, etc.) and evaluate.
 *
 * This is intentionally rough — real implementation in Phase 1+ will
 * use the target project's own Node resolution.
 */
export async function extractTokens(configPath: string): Promise<DesignTokens> {
  const raw = await readFile(configPath, "utf-8");

  // Strip TS-only syntax so we can eval as JS
  let js = raw
    .replace(/import\s+type\s+.*?;\n?/g, "")
    .replace(/satisfies\s+\w+/g, "")
    .replace(/:\s*Config\b/g, "")
    .replace(/as\s+const/g, "")
    .replace(/import\s*{[^}]*}\s*from\s*['"][^'"]*['"];?\n?/g, "");

  // Normalize export patterns to extract the config object
  // Handle: export default { ... }, module.exports = { ... }, export default defineConfig({ ... })
  let config: Record<string, unknown>;

  try {
    // Wrap in a function that captures the export
    const wrappedJs = js
      .replace(/export\s+default\s+/, "module.exports = ")
      .replace(/defineConfig\s*\(\s*/, "")
      .replace(/\)\s*;?\s*$/, ";");

    const mod: { exports?: unknown } = { exports: undefined };
    const fn = new Function("module", "exports", "require", wrappedJs);
    fn(mod, {}, () => ({})); // stub require

    config = (mod.exports as Record<string, unknown>) ?? {};
  } catch {
    // Fallback: try to extract the object literal with regex
    const match = raw.match(/(?:export\s+default|module\.exports\s*=)\s*(\{[\s\S]*\})/);
    if (!match) {
      throw new Error(`Could not parse Tailwind config at ${configPath}`);
    }
    try {
      config = new Function(`return ${match[1]}`)() as Record<string, unknown>;
    } catch (e) {
      throw new Error(`Could not evaluate Tailwind config at ${configPath}: ${e}`);
    }
  }

  const theme = (config.theme ?? {}) as Record<string, unknown>;
  const extend = (theme.extend ?? {}) as Record<string, unknown>;

  // Merge base theme + extend (extend takes precedence for our purposes)
  const merged = { ...theme, ...extend };

  return {
    colors: flattenTokenGroup(merged.colors) as DesignTokens["colors"],
    spacing: flattenTokenGroup(merged.spacing) as DesignTokens["spacing"],
    fontFamily: (merged.fontFamily ?? {}) as DesignTokens["fontFamily"],
    fontSize: (merged.fontSize ?? {}) as DesignTokens["fontSize"],
    borderRadius: flattenTokenGroup(merged.borderRadius) as DesignTokens["borderRadius"],
    rawExtend: extend,
  };
}

/**
 * Recursively handle token groups, keeping nested structure.
 * e.g. colors: { brand: { 500: "#xxx", 600: "#yyy" } }
 */
function flattenTokenGroup(
  group: unknown
): Record<string, string | Record<string, string>> {
  if (!group || typeof group !== "object") return {};
  const result: Record<string, string | Record<string, string>> = {};
  for (const [key, value] of Object.entries(group as Record<string, unknown>)) {
    if (typeof value === "string") {
      result[key] = value;
    } else if (typeof value === "object" && value !== null) {
      result[key] = flattenTokenGroup(value) as Record<string, string>;
    }
  }
  return result;
}

/**
 * Get a flat list of all token class names available for a given property type.
 * e.g. for "colors" → ["brand-500", "brand-600", "primary", ...]
 */
export function getTokenClassNames(
  tokens: DesignTokens,
  property: "colors" | "spacing" | "fontFamily" | "fontSize" | "borderRadius"
): string[] {
  const group = tokens[property];
  if (!group) return [];
  return flattenKeys(group);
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
