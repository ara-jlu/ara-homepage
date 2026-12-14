import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".xml": "application/rss+xml; charset=utf-8",
};

/** dir を配る小さな静的なサーバー。"/" は index.html、拡張子の無いパスは .html を探す。 */
export async function serveDir(dir: string, headers: Record<string, string> = {}): Promise<{ url: string; close(): Promise<void> }> {
  const server = createServer(async (req, res) => {
    let rel: string;
    try {
      const path = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
      rel = normalize(path === "/" ? "/index.html" : extname(path) ? path : `${path}.html`);
    } catch {
      // 壊れたパーセントの符号は、例外でサーバーを落とさず 400 を返す
      res.writeHead(400, headers).end();
      return;
    }
    try {
      const body = await readFile(join(dir, rel));
      res.writeHead(200, { ...headers, "Content-Type": TYPES[extname(rel)] ?? "application/octet-stream" });
      res.end(body);
    } catch {
      res.writeHead(404, headers).end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  return { url: `http://127.0.0.1:${port}`, close: () => new Promise((r) => server.close(() => r())) };
}
