import * as http from "http";
import * as net from "net";
import * as path from "path";
import * as fs from "fs";

const INJECT_TAG = `<script src="/__fixit__/overlay.js"></script>`;

export interface ProxyOptions {
  targetPort: number;
  targetHost?: string;
  overlayDir: string; // absolute path to the directory containing overlay.js
}

export function startProxy(opts: ProxyOptions): Promise<{ port: number; server: http.Server }> {
  const targetHost = opts.targetHost ?? "127.0.0.1";

  const server = http.createServer((req, res) => {
    // Serve fixit overlay assets
    if (req.url?.startsWith("/__fixit__/")) {
      const fileName = req.url.slice("/__fixit__/".length).split("?")[0];
      const filePath = path.join(opts.overlayDir, fileName);
      try {
        const content = fs.readFileSync(filePath, "utf-8");
        const ext = path.extname(fileName);
        const mime = ext === ".js" ? "application/javascript" : "text/plain";
        res.writeHead(200, { "Content-Type": mime });
        res.end(content);
      } catch {
        res.writeHead(404);
        res.end("Not found");
      }
      return;
    }

    // Proxy to the target app
    const proxyReq = http.request(
      {
        hostname: targetHost,
        port: opts.targetPort,
        path: req.url,
        method: req.method,
        headers: {
          ...req.headers,
          host: `${targetHost}:${opts.targetPort}`,
          // Strip encoding so we get uncompressed HTML for injection
          "accept-encoding": "identity",
        },
      },
      (proxyRes) => {
        const contentType = proxyRes.headers["content-type"] ?? "";
        const isHtml = contentType.includes("text/html");

        if (isHtml) {
          // Buffer the response to inject our script
          const chunks: Buffer[] = [];
          proxyRes.on("data", (chunk: Buffer) => chunks.push(chunk));
          proxyRes.on("end", () => {
            let body = Buffer.concat(chunks).toString("utf-8");

            // Inject before </body> or at the end
            if (body.includes("</body>")) {
              body = body.replace("</body>", `${INJECT_TAG}\n</body>`);
            } else {
              body += `\n${INJECT_TAG}`;
            }

            // Remove content-length since we changed the body
            const headers = { ...proxyRes.headers };
            delete headers["content-length"];
            delete headers["content-encoding"];

            res.writeHead(proxyRes.statusCode ?? 200, headers);
            res.end(body);
          });
        } else {
          // Stream non-HTML responses directly
          const headers = { ...proxyRes.headers };
          res.writeHead(proxyRes.statusCode ?? 200, headers);
          proxyRes.pipe(res);
        }
      }
    );

    proxyReq.on("error", (err) => {
      res.writeHead(502);
      res.end(`Fixit proxy error: ${err.message}`);
    });

    req.pipe(proxyReq);
  });

  // WebSocket passthrough for HMR (best-effort)
  server.on("upgrade", (req, socket, head) => {
    const proxySocket = net.connect(opts.targetPort, targetHost, () => {
      const reqLine = `${req.method} ${req.url} HTTP/${req.httpVersion}\r\n`;
      const headers = Object.entries(req.headers)
        .map(([k, v]) => `${k}: ${v}`)
        .join("\r\n");
      proxySocket.write(reqLine + headers + "\r\n\r\n");
      if (head.length > 0) proxySocket.write(head);
      proxySocket.pipe(socket);
      socket.pipe(proxySocket);
    });
    proxySocket.on("error", () => socket.destroy());
    socket.on("error", () => proxySocket.destroy());
  });

  return new Promise((resolve, reject) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        reject(new Error("Could not get proxy port"));
        return;
      }
      resolve({ port: addr.port, server });
    });
    server.on("error", reject);
  });
}
