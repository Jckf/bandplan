// Runs the browser tests (tests/index.html) in headless Chromium and reports
// the result. The page loads the real site in a frame, so this also catches
// scripts that fail to load.   npm test
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png",
  ".woff2": "font/woff2",
};

// A static file server for the project folder, on a free port on this machine only.
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://localhost").pathname));
  const file = join(root, path.endsWith("/") ? `${path}index.html` : path);
  if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
  try {
    const body = await readFile(file);
    res.writeHead(200, { "Content-Type": TYPES[extname(file)] || "application/octet-stream", "Cache-Control": "no-store" }).end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const origin = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch();
let failed;
try {
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${origin}/tests/index.html`);
  await page.waitForFunction(() => globalThis.testResults, null, { timeout: 60_000 });
  const results = await page.evaluate(() => globalThis.testResults);
  for (const line of results.failed) console.error(`FAIL: ${line}`);
  for (const line of errors) console.error(`Script error: ${line}`);
  failed = results.failed.length > 0 || errors.length > 0 || results.total === 0;
  console.log(failed ? `${results.failed.length} of ${results.total} failed` : `All ${results.total} browser tests passed`);
} finally {
  await browser.close();
  server.close();
}
process.exit(failed === false ? 0 : 1);
