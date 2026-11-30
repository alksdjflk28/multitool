import { existsSync, statSync } from "node:fs";
import { join, normalize, sep } from "node:path";
import { handleRequest } from "./server";

const HOST = process.env.HOST ?? "127.0.0.1";
const PORT = Number(process.env.APP_PORT ?? 3000);
const PUBLIC_DIR = normalize(join(import.meta.dir, "..", "public"));

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json",
};

function serveStatic(pathname: string): Response {
  let rel = pathname === "/" ? "index.html" : pathname.slice(1);
  try {
    rel = decodeURIComponent(rel);
  } catch {
    return new Response("Ungültige Anfrage", { status: 400 });
  }
  const filePath = normalize(join(PUBLIC_DIR, rel));
  if (filePath !== PUBLIC_DIR && !filePath.startsWith(PUBLIC_DIR + sep)) {
    return new Response("Nicht gefunden", { status: 404 });
  }
  if (existsSync(filePath) && statSync(filePath).isFile()) {
    const ext = filePath.slice(filePath.lastIndexOf(".")).toLowerCase();
    return new Response(Bun.file(filePath), {
      headers: {
        "Content-Type": MIME[ext] ?? "application/octet-stream",
        "Cache-Control": ext === ".html" ? "no-store" : "public, max-age=60",
      },
    });
  }
  if (/\.[a-z0-9]+$/i.test(rel)) return new Response("Nicht gefunden", { status: 404 });
  return new Response(Bun.file(join(PUBLIC_DIR, "index.html")), {
    headers: { "Content-Type": MIME[".html"], "Cache-Control": "no-store" },
  });
}

const server = Bun.serve({
  hostname: HOST,
  port: PORT,
  async fetch(req) {
    const url = new URL(req.url);
    return url.pathname.startsWith("/api/") ? handleRequest(req) : serveStatic(url.pathname);
  },
});

console.log(`Zentrale läuft auf http://${server.hostname}:${server.port}`);
