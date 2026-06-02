import * as vscode from "vscode";
import * as path from "path";
import * as fs from "fs";
import { startProxy } from "./proxy";
import type * as http from "http";

let proxyServer: http.Server | null = null;

// ── Design-system token maps ──────────────────────────────────
// Reverse map: hex color → token name (must match tailwind.config colors)
const COLOR_TOKENS: Record<string, string> = {
  "#FAF7F0": "amanecer",
  "#F5C842": "estrella",
  "#FBE89D": "estrella-soft",
  "#1A1A1A": "tinta",
  "#0A0A0A": "noche",
  "#FF8C42": "sol",
  "#6B6357": "penumbra",
  "#E8E2D0": "bruma",
  "#E24B4A": "rojo",
  "#BA7517": "naranja",
  "#1D9E75": "verde",
};

// CSS property → Tailwind class prefix
const PROP_PREFIX: Record<string, string> = {
  color: "text",
  backgroundColor: "bg",
};

function rgbToHex(rgb: string): string {
  if (rgb.startsWith("#")) return rgb.toUpperCase();
  const m = rgb.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
  if (!m) return rgb;
  const hex = (
    (1 << 24) +
    (parseInt(m[1]) << 16) +
    (parseInt(m[2]) << 8) +
    parseInt(m[3])
  )
    .toString(16)
    .slice(1)
    .toUpperCase();
  return "#" + hex;
}

function tokenFromHex(hex: string): string | null {
  return COLOR_TOKENS[hex.toUpperCase()] ?? null;
}

interface ChangeEntry {
  sourceLocation: { fileName: string; lineNumber: number; columnNumber: number } | null;
  className: string;
  changes: Array<{
    property: string;
    from: string;
    to: string;
  }>;
}

interface ReplacementResult {
  file: string;
  line: number;
  originalLine: string;
  newLine: string;
  oldClass: string;
  newClass: string;
}

/**
 * For a single change on a single element, compute what Tailwind class
 * replacement to make in the source file.
 */
function computeReplacement(
  entry: ChangeEntry,
  change: { property: string; from: string; to: string },
  fileContent: string
): ReplacementResult | { error: string } {
  if (!entry.sourceLocation) {
    return { error: "Sin ubicación en el código (instalar fixit-dev-loader)" };
  }

  const prefix = PROP_PREFIX[change.property];
  if (!prefix) {
    return { error: `Propiedad "${change.property}" no soportada todavía` };
  }

  // Convert from/to hex → token
  const fromHex = rgbToHex(change.from);
  const toHex = rgbToHex(change.to);
  const fromToken = tokenFromHex(fromHex);
  const toToken = tokenFromHex(toHex);

  if (!toToken) {
    return { error: `Color destino ${toHex} no es un token del design system` };
  }
  if (!fromToken) {
    return {
      error: `Color origen ${fromHex} no es un token — puede ser un inline style`,
    };
  }

  const oldClass = `${prefix}-${fromToken}`;
  const newClass = `${prefix}-${toToken}`;

  const lines = fileContent.split("\n");
  const srcLine = entry.sourceLocation.lineNumber;

  // Search in a window around the source line (className can span lines)
  const searchStart = Math.max(0, srcLine - 2);
  const searchEnd = Math.min(lines.length, srcLine + 6);

  for (let i = searchStart; i < searchEnd; i++) {
    const lineText = lines[i];
    // Match the old class as a whole word in className context
    const classRegex = new RegExp(`\\b${oldClass.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`);
    if (classRegex.test(lineText)) {
      const newLineText = lineText.replace(classRegex, newClass);
      return {
        file: entry.sourceLocation.fileName,
        line: i + 1,
        originalLine: lineText,
        newLine: newLineText,
        oldClass,
        newClass,
      };
    }
  }

  return {
    error: `No se encontró la clase "${oldClass}" cerca de línea ${srcLine}`,
  };
}

export function activate(context: vscode.ExtensionContext) {
  const cmd = vscode.commands.registerCommand("fixit.open", async () => {
    // Ask for the target port
    const portInput = await vscode.window.showInputBox({
      prompt: "Puerto de tu app en localhost",
      value: "3000",
      validateInput: (v) => {
        const n = parseInt(v, 10);
        return n > 0 && n < 65536 ? null : "Ingresa un puerto valido";
      },
    });
    if (!portInput) return;
    const targetPort = parseInt(portInput, 10);

    // Create webview panel
    const panel = vscode.window.createWebviewPanel(
      "fixit",
      "Fixit",
      vscode.ViewColumn.One,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
      }
    );

    // Load webview HTML
    const htmlPath = path.join(context.extensionPath, "webview", "index.html");
    panel.webview.html = fs.readFileSync(htmlPath, "utf-8");

    // Start the proxy
    try {
      const overlayDir = path.join(context.extensionPath, "webview");
      const proxy = await startProxy({
        targetPort,
        overlayDir,
      });
      proxyServer = proxy.server;

      const proxyUrl = `http://127.0.0.1:${proxy.port}`;
      vscode.window.showInformationMessage(
        `Fixit proxy en ${proxyUrl} → localhost:${targetPort}`
      );

      // Tell the webview the proxy is ready
      panel.webview.postMessage({ type: "proxy-ready", url: proxyUrl });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      vscode.window.showErrorMessage(`Fixit: no se pudo iniciar el proxy — ${msg}`);
      panel.webview.postMessage({ type: "proxy-error", message: msg });
    }

    // Find .tsx files in workspace (for future use)
    vscode.workspace
      .findFiles("**/*.tsx", "**/node_modules/**")
      .then((files) => {
        panel.webview.postMessage({
          type: "fileList",
          files: files.map((f) => f.fsPath),
        });
      });

    // ── File content cache (populated on apply) ──
    const fileCache = new Map<string, string>();

    // Handle messages from webview
    panel.webview.onDidReceiveMessage(
      async (msg) => {
        if (msg.type === "readFile") {
          try {
            const uri = vscode.Uri.file(msg.path);
            const bytes = await vscode.workspace.fs.readFile(uri);
            panel.webview.postMessage({
              type: "fileContent",
              path: msg.path,
              content: Buffer.from(bytes).toString("utf-8"),
            });
          } catch {
            panel.webview.postMessage({
              type: "error",
              message: `Could not read: ${msg.path}`,
            });
          }
        }

        // ── Apply changes: compute diffs and send preview ──
        if (msg.type === "apply-changes") {
          const entries: ChangeEntry[] = msg.entries || [];
          const previews: Array<ReplacementResult | { error: string }> = [];

          for (const entry of entries) {
            for (const change of entry.changes) {
              // Only handle color changes for now
              if (change.property !== "color" && change.property !== "backgroundColor") {
                previews.push({ error: `"${change.property}" no soportado todavía` });
                continue;
              }
              if (!entry.sourceLocation) {
                previews.push({ error: "Sin ubicación en el código" });
                continue;
              }

              // Read file if not cached
              const filePath = entry.sourceLocation.fileName;
              if (!fileCache.has(filePath)) {
                try {
                  const uri = vscode.Uri.file(filePath);
                  const bytes = await vscode.workspace.fs.readFile(uri);
                  fileCache.set(filePath, Buffer.from(bytes).toString("utf-8"));
                } catch {
                  previews.push({ error: `No se puede leer: ${filePath}` });
                  continue;
                }
              }

              const content = fileCache.get(filePath)!;
              previews.push(computeReplacement(entry, change, content));
            }
          }

          panel.webview.postMessage({
            type: "apply-preview",
            previews,
          });
        }

        // ── Confirm apply: write files ──
        if (msg.type === "confirm-apply") {
          const replacements: ReplacementResult[] = msg.replacements || [];
          const errors: string[] = [];

          for (const rep of replacements) {
            try {
              const filePath = rep.file;
              // Re-read fresh content
              const uri = vscode.Uri.file(filePath);
              const bytes = await vscode.workspace.fs.readFile(uri);
              let content = Buffer.from(bytes).toString("utf-8");
              const lines = content.split("\n");
              const lineIdx = rep.line - 1;

              if (lineIdx < 0 || lineIdx >= lines.length) {
                errors.push(`Línea ${rep.line} fuera de rango en ${filePath}`);
                continue;
              }

              // Verify the line still matches what we expect
              if (lines[lineIdx] !== rep.originalLine) {
                errors.push(`Línea ${rep.line} cambió desde la preview — omitido`);
                continue;
              }

              lines[lineIdx] = rep.newLine;
              content = lines.join("\n");
              await vscode.workspace.fs.writeFile(uri, Buffer.from(content, "utf-8"));
            } catch (err) {
              const errMsg = err instanceof Error ? err.message : String(err);
              errors.push(`Error escribiendo ${rep.file}: ${errMsg}`);
            }
          }

          // Clear file cache
          fileCache.clear();

          panel.webview.postMessage({
            type: "apply-result",
            success: errors.length === 0,
            applied: replacements.length - errors.length,
            errors,
          });
        }
      },
      undefined,
      context.subscriptions
    );

    // Clean up proxy when panel closes
    panel.onDidDispose(() => {
      if (proxyServer) {
        proxyServer.close();
        proxyServer = null;
      }
    });
  });

  context.subscriptions.push(cmd);
}

export function deactivate() {
  if (proxyServer) {
    proxyServer.close();
    proxyServer = null;
  }
}
