import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";

const root = resolve("out");
const contentType = {
  ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript",
  ".json": "application/json", ".png": "image/png", ".txt": "text/plain",
};

createServer(async (request, response) => {
  const pathname = new URL(request.url, "http://127.0.0.1").pathname;
  const path = resolve(root, "." + pathname + (pathname.endsWith("/") ? "index.html" : ""));
  if (!path.startsWith(root + sep)) return response.writeHead(400).end();
  try {
    const body = await readFile(path);
    response.writeHead(200, { "Content-Type": contentType[extname(path)] || "application/octet-stream" }).end(body);
  } catch {
    response.writeHead(404).end();
  }
}).listen(Number(process.env.PLAYWRIGHT_PORT ?? 4177), "127.0.0.1");
