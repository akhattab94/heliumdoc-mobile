// Serves the exported web app and walks a visitor from the home screen to a doctor, saving a screenshot of each step.
const http = require("node:http"), fs = require("node:fs"), path = require("node:path");
let chromium;
try { ({ chromium } = require("playwright")); }
catch { console.error("  SKIP  screens need Playwright (npm i -g playwright)"); process.exit(0); }
const { WEB_DIR, WEB_PORT, SHOTS } = process.env;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".ttf": "font/ttf", ".json": "application/json" };
// A build that points at some other server would make every result below meaningless.
for (const f of fs.readdirSync(path.join(WEB_DIR, "_expo/static/js/web"))) {
  const other = fs.readFileSync(path.join(WEB_DIR, "_expo/static/js/web", f), "utf8").match(/http:\/\/127\.0\.0\.1:\d{4,5}/);
  if (other) { console.error(`  FAIL  the web build has a fixed API address (${other[0]}); rebuild it with --clear`); process.exit(1); }
}
const server = http.createServer((req, res) => {
  if (req.url.startsWith("/api/")) {
    const up = http.request(process.env.VERIFY_API + req.url, { method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    up.on("error", () => { res.statusCode = 502; res.end(); });
    return void req.pipe(up);
  }
  const p = decodeURIComponent(req.url.split("?")[0]);
  const file = [p, `${p}.html`, `${p}/index.html`, "/index.html"].map((x) => path.join(WEB_DIR, x))
    .find((x) => x.startsWith(WEB_DIR) && fs.existsSync(x) && fs.statSync(x).isFile());
  res.setHeader("content-type", TYPES[path.extname(file)] ?? "application/octet-stream");
  fs.createReadStream(file).pipe(res);
});
(async () => {
  await new Promise((r) => server.listen(+WEB_PORT, "127.0.0.1", r));
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const badCalls = [];
  page.on("response", async (r) => {
    if (r.url().includes("/api/") && r.status() >= 400 && r.status() !== 401)
      badCalls.push(`${r.status()} ${new URL(r.url()).pathname} ${(await r.text().catch(() => "")).slice(0, 160)}`);
  });
  page.on("requestfailed", (r) => r.url().includes("/api/") && badCalls.push(`${r.failure()?.errorText} ${r.url().slice(0, 120)}`));
  let failed = 0;
  const step = async (name, url, expect, notExpect) => {
    errors.length = 0; badCalls.length = 0;
    await page.goto(`http://127.0.0.1:${WEB_PORT}${url}`, { waitUntil: "networkidle" });
    const ok = expect ? await page.getByText(expect).filter({ visible: true }).first().waitFor({ timeout: 8000 }).then(() => true, () => false) : true;
    const text = await page.locator("body").innerText();
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    const why = [!ok && `"${expect}" never appeared`, notExpect?.test(text) && `shows made-up data (${text.match(notExpect)[0]})`,
      wide && "scrolls sideways on a phone", errors.length && `script error: ${errors[0].slice(0, 90)}`, badCalls.length && `API call failed: ${badCalls[0]}`].filter(Boolean);
    await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
    if (why.length) failed++;
    console.log(`  ${why.length ? "FAIL" : "PASS"}  ${name}${why.length ? `  (${why.join("; ")})` : ""}`);
  };
  await step("home", "/", /Dr\. /);
  await step("doctor-search", "/doctor-search", /Dr\. /);
  await step("doctor-profile", "/doctor-profile?id=1", /Dr\. /);
  // Buttons must be readable: text the same colour as what is behind it is invisible to a patient.
  await page.goto(`http://127.0.0.1:${WEB_PORT}/doctor-search`, { waitUntil: "networkidle" });
  const book = page.getByText("Book", { exact: true }).filter({ visible: true }).first();
  const seen = await book.waitFor({ timeout: 8000 }).then(() => book.evaluate((el) => {
    const rgb = (c) => (c.match(/[\d.]+/g) ?? []).map(Number);
    let bg = [255, 255, 255];
    for (let n = el; n; n = n.parentElement) { const c = rgb(getComputedStyle(n).backgroundColor); if (c.length === 3 || c[3] > 0.5) { bg = c; break; } }
    const lum = (c) => { const [r, g, b] = c.slice(0, 3).map((v) => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const [a, b] = [lum(rgb(getComputedStyle(el).color)), lum(bg)].sort((x, y) => y - x);
    return (a + 0.05) / (b + 0.05);
  }), () => 0);
  if (seen < 3) failed++;
  console.log(`  ${seen < 3 ? "FAIL" : "PASS"}  the Book button can be read${seen < 3 ? `  (contrast ${seen.toFixed(1)} to 1, needs at least 3)` : ""}`);
  await step("login", "/login", /phone/i);
  await step("profile", "/profile", null, /Ahmed Al-Mansouri/);
  await step("referrals", "/referrals", null, /Dr\. Khalid Al-Naimi/);
  await browser.close(); server.close();
  console.log(`  Screenshots: ${SHOTS}`);
  process.exit(failed ? 1 : 0);
})();
