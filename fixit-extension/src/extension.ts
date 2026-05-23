import * as vscode from "vscode";
import * as path from "path";
import * as fs from "fs";
import { startProxy } from "./proxy";
import type * as http from "http";

let proxyServer: http.Server | null = null;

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
