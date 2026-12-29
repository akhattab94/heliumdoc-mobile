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
  await step("referrals", "/referrals", /Sign in to see/, /Dr\. Khalid Al-Naimi/);
  await step("rewards", "/rewards", /Sign in to see your points/, /2,?750/);
  await step("symptoms", "/symptoms", /symptom/i);

  // A new patient, start to finish: pick a time, create an account, book, see the visit, cancel it, sign out.
  errors.length = 0; badCalls.length = 0;
  page.setDefaultTimeout(8000);
  const show = (t) => page.getByText(t).filter({ visible: true }).first();
  const tap = (name) => page.getByRole("button", { name }).filter({ visible: true }).first().click({ timeout: 8000 });
  const shot = (n) => page.screenshot({ path: path.join(SHOTS, `${n}.png`) });
  const flow = async (name, fn) => {
    let why = "";
    errors.length = 0; badCalls.length = 0;
    try { await fn(); } catch (e) { why = e.message.split("\n").slice(0, 2).join(" ").slice(0, 200); }
    await shot(name);
    if (!why && errors.length) why = `script error: ${errors[0].slice(0, 90)}`;
    if (!why && badCalls.length) why = `API call failed: ${badCalls[0]}`;
    if (why) failed++;
    console.log(`  ${why ? "FAIL" : "PASS"}  ${name}${why ? `  (${why})` : ""}`);
  };
  await flow("pick-a-time", async () => {
    await page.goto(`http://127.0.0.1:${WEB_PORT}/doctor-search`, { waitUntil: "networkidle" });
    await show("Book").click();
    await show("Available Slots").waitFor({ timeout: 8000 });
    // Today may be a day off or nearly over, so move along the week until there is a time.
    const time = page.getByText(/^\d{1,2}:\d{2} [AP]M$/).filter({ visible: true });
    for (const d of await page.getByText(/^(Sun|Mon|Tue|Wed|Thu|Fri|Sat)$/).filter({ visible: true }).all()) {
      await d.click(); await page.waitForLoadState("networkidle");
      if (await time.first().waitFor({ timeout: 1500 }).then(() => true, () => false)) break;
    }
    await time.last().click(); await shot("time-chosen");
    await show("Book Appointment").click();
    await show("Sign in to book").waitFor({ timeout: 8000 });
  });
  await flow("create-account", async () => {
    await tap("Sign in to book");
    await show("Register").click({ timeout: 8000 });
    await page.getByLabel("Full name").filter({ visible: true }).fill("Verify Patient");
    await page.getByLabel("Email").filter({ visible: true }).last().fill("screens@example.test");
    await page.getByLabel(/^Password/).filter({ visible: true }).fill("correct-horse-9");
    await shot("create-account-form");
    await tap("Create account");
    await show("Confirm booking").waitFor({ timeout: 8000 });
  });
  await flow("booked", async () => {
    await tap("Confirm booking");
    await show("Your visit is booked").waitFor({ timeout: 8000 });
    await show(/Pay QAR \d+ at the clinic/).waitFor({ timeout: 2000 });
  });
  await flow("profile-signed-in", async () => {
    await page.goto(`http://127.0.0.1:${WEB_PORT}/profile`, { waitUntil: "networkidle" });
    await show("Verify Patient").waitFor({ timeout: 8000 });
    await show("Cancel visit").waitFor({ timeout: 8000 });
  });
  await flow("visit-cancelled", async () => {
    await tap("Cancel visit"); await tap("Yes, cancel it");
    await show("You have no upcoming visits.").waitFor({ timeout: 8000 });
  });
  await flow("signed-out", async () => {
    await tap("Sign out");
    await show(/Sign in to see your details/).waitFor({ timeout: 8000 });
    if (await page.getByText("Verify Patient").count()) throw new Error("the patient's name is still on the page");
  });
  await flow("chest-pain", async () => {
    await page.goto(`http://127.0.0.1:${WEB_PORT}/symptom-results?symptoms=${encodeURIComponent(JSON.stringify(["chest_pain"]))}`, { waitUntil: "networkidle" });
    await show(/999|998/).waitFor({ timeout: 8000 });
  });
  await flow("symptom-checker-down", async () => {
    // No symptom service runs during these checks, so this is what a patient sees in an outage.
    await page.goto(`http://127.0.0.1:${WEB_PORT}/symptom-analysis?symptoms=Cough&age=30&gender=female`, { waitUntil: "networkidle" });
    await show(/999/).waitFor({ timeout: 8000 });
    badCalls.splice(0, badCalls.length, ...badCalls.filter((c) => !c.startsWith("503")));
    if (/cold|self.?care/i.test(await page.locator("body").innerText())) throw new Error("gives an answer although the service is down");
  });
  await flow("step-by-step", async () => {
    await page.goto(`http://127.0.0.1:${WEB_PORT}/symptom-checker-chat`, { waitUntil: "networkidle" });
    const field = page.locator("input").filter({ visible: true }).first();
    await field.waitFor(); await field.fill("58"); await field.press("Enter");
    await show(/^Male$/).click();
    await show("Chest & Heart").click();
    await show(/^Chest pain$/).dblclick(); // a double tap must not skip ahead
    await show("Do you have any other symptoms?").waitFor();
    await show(/can be an emergency/).waitFor();
    await show("No, that's all").click();
    await show("Get emergency care now").waitFor();
  });
  await flow("step-by-step-headache", async () => {
    await page.goto(`http://127.0.0.1:${WEB_PORT}/symptom-checker-chat`, { waitUntil: "networkidle" });
    const field = page.locator("input").filter({ visible: true }).first();
    await field.waitFor(); await field.fill("30"); await field.press("Enter");
    await show(/^Female$/).click(); await show("Head & Face").click(); await show(/^Headache$/).click();
    await show("No, that's all").click();
    await show("See a doctor").waitFor();
  });
  await flow("pick-a-symptom", async () => {
    await page.goto(`http://127.0.0.1:${WEB_PORT}/symptoms`, { waitUntil: "networkidle" });
    await show("Chest").click(); await show("Chest pain").click();
    await show("See how soon to get care").waitFor({ timeout: 8000 });
  });
  await flow("dark", async () => {
    await page.goto(`http://127.0.0.1:${WEB_PORT}/profile`, { waitUntil: "networkidle" });
    await page.getByLabel("Dark mode").click(); await page.waitForTimeout(300);
  });
  await browser.close(); server.close();
  console.log(`  Screenshots: ${SHOTS}`);
  process.exit(failed ? 1 : 0);
})();
