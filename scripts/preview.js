import { createServer } from "node:http";
import { readFileSync, readdirSync } from "node:fs";
const mime = {
  js: "text/javascript",
  html: "text/html",
  css: "text/css",
  svg: "image/svg+xml",
};
const files = new Map(
  readdirSync("dist")
    .filter((f) => Object.hasOwn(mime, f.split(".").pop()))
    .map((f) => ["/" + f, readFileSync("dist/" + f)]),
);
createServer((req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  const name = path === "/" ? "/index.html" : path;
  if (!files.has(name)) {
    res.writeHead(404);
    return res.end();
  }
  res.writeHead(200, {
    "Content-Type": mime[name.split(".").pop()] + "; charset=utf-8",
    "X-Frame-Options": "DENY",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(files.get(name));
}).listen(4173, "127.0.0.1", () => console.log("http://127.0.0.1:4173/"));
