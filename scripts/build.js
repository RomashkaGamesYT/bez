import { build } from "esbuild";
import { cp, readFile, writeFile } from "node:fs/promises";
const url = process.env.SUPABASE_URL?.trim();
const key = process.env.SUPABASE_PUBLISHABLE_KEY?.trim();
if (
  !url ||
  !/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url) ||
  !/^sb_publishable_[a-zA-Z0-9_-]+$/.test(key || "")
) {
  throw Error(
    "Укажи SUPABASE_URL и публичный SUPABASE_PUBLISHABLE_KEY (sb_publishable_…) в .env",
  );
}
const origin = new URL(url).origin;
await cp("public", "dist", { recursive: true });
await build({
  entryPoints: ["supabase/client.js"],
  outfile: "dist/cloud.js",
  bundle: true,
  minify: true,
  platform: "browser",
  target: "es2022",
  define: { BEZ_URL: JSON.stringify(origin), BEZ_KEY: JSON.stringify(key) },
});
const html = await readFile("public/index.html", "utf8");
await writeFile(
  "dist/index.html",
  html
    .replace(
      "<title>",
      `<meta name="referrer" content="no-referrer" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'self'; connect-src 'self' ${origin}; font-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'">
    <title>`,
    )
    .replace(
      '<script src="app.js">',
      '<script src="cloud.js"></script>\n    <script src="app.js">',
    ),
);
console.log("Сборка Supabase → dist/");
