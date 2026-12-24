// End-to-end checks against a running API. Each check states what SHOULD happen; FAIL means the app does not do it.
import { readFileSync } from "node:fs";
import { SignJWT } from "jose";
import mysql from "mysql2/promise";

const API = process.env.VERIFY_API;
const db = await mysql.createConnection(process.env.DATABASE_URL);
const results = [];

async function call(path, input, { token, type = "mutation", headers = {} } = {}) {
  const h = { "content-type": "application/json", ...headers };
  if (token) h.authorization = `Bearer ${token}`;
  const body = JSON.stringify({ json: input ?? null });
  const url = `${API}/api/trpc/${path}`;
  const res = type === "query"
    ? await fetch(`${url}?input=${encodeURIComponent(body)}`, { headers: h })
    : await fetch(url, { method: "POST", headers: h, body });
  const j = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data: j?.result?.data?.json, error: j?.error?.json?.message, headers: res.headers };
}
const query = (p, i, o = {}) => call(p, i, { ...o, type: "query" });

async function check(area, name, fn) {
  let pass = false, note = "";
  try { const r = await fn(); pass = r === true || r?.pass === true; note = r?.note ?? ""; }
  catch (e) { note = `threw: ${e.message}`; }
  results.push({ area, name, pass, note });
}

async function patient(name) {
  const openId = `verify_${name}`;
  await db.execute("insert into users (openId,name,email,phone,loginMethod) values (?,?,?,?,?)",
    [openId, name, `${name}@example.test`, `+97400000${name.length}`, "verify"]);
  const [[u]] = await db.execute("select id from users where openId=?", [openId]);
  const token = await new SignJWT({ openId, appId: "verify", name })
    .setProtectedHeader({ alg: "HS256" }).setExpirationTime("1h")
    .sign(new TextEncoder().encode(process.env.JWT_SECRET));
  return { id: u.id, token, email: `${name}@example.test` };
}

const alice = await patient("alice");
const bob = await patient("bobby");

// Find a doctor and a future day that has open slots.
const { data: list } = await query("doctors.list", { limit: 50, offset: 0 });
let doctorId, day, slots = [];
for (const d of list?.doctors ?? []) {
  for (let i = 7; i < 14 && slots.length < 6; i++) {
    const iso = new Date(Date.now() + i * 864e5).toISOString().slice(0, 10);
    const { data } = await query("doctors.getAvailableSlots", { doctorId: d.id, date: iso });
    if (data?.length >= 6) { doctorId = d.id; day = iso; slots = data; }
  }
  if (slots.length) break;
}
const book = (who, startTime, date = day) =>
  call("appointments.book", { doctorId, date, startTime, consultationType: "clinic" }, { token: who?.token });

// ---- Booking
await check("Booking", "doctors and open slots load", () => ({ pass: slots.length >= 6, note: `${list?.doctors?.length ?? 0} doctors` }));
const first = await book(alice, slots[0]);
await check("Booking", "a signed-in patient can book an open slot", () => ({ pass: first.ok, note: first.error }));
await check("Booking", "the booking shows in that patient's list", async () => {
  const r = await query("appointments.list", { limit: 20, offset: 0 }, { token: alice.token });
  return r.data?.appointments?.some((a) => a.id === first.data?.id);
});
await check("Booking", "a visitor who is not signed in cannot book", async () => (await book(null, slots[1])).status === 401);
await check("Booking", "a taken slot is refused", async () => !(await book(bob, slots[0])).ok);
await check("Booking", "a taken slot is no longer offered", async () => {
  const r = await query("doctors.getAvailableSlots", { doctorId, date: day });
  return !r.data.includes(slots[0]);
});
await check("Booking", "patients racing for one slot: exactly one wins", async () => {
  // Several rounds on different days: a single round can pass by luck. The first round also warms the connection pool.
  let worst = 1, rounds = 0;
  for (let w = 1; w <= 8; w++) {
    const date = new Date(Date.parse(day) + w * 7 * 864e5).toISOString().slice(0, 10);
    const rs = await Promise.all(Array.from({ length: 10 }, (_, i) => book(i % 2 ? alice : bob, slots[2], date)));
    const won = rs.filter((r) => r.ok).length;
    if (won !== 1) rounds++;
    worst = Math.max(worst, won);
  }
  return { pass: rounds === 0, note: `${rounds} of 8 rounds double-booked, up to ${worst} patients in one slot` };
});
await check("Booking", "a time outside the doctor's hours is refused", async () => !(await book(alice, "03:00")).ok);
await check("Booking", "a date in the past is refused", async () => !(await book(alice, slots[1], "2020-01-05")).ok);
await check("Booking", "a nonsense time is refused", async () => !(await book(alice, "zz:zz")).ok);
await check("Booking", "one patient cannot read another's booking", async () =>
  (await query("appointments.getById", { id: first.data.id }, { token: bob.token })).data == null);
await check("Booking", "one patient cannot cancel another's booking", async () =>
  !(await call("appointments.cancel", { id: first.data.id }, { token: bob.token })).ok);
await check("Booking", "cancelling frees the slot for someone else", async () => {
  const c = await call("appointments.cancel", { id: first.data.id }, { token: alice.token });
  return c.ok && (await book(bob, slots[0])).ok;
});

// ---- Sign-in
await check("Sign-in", "phone code sign-in gives a session that works", async () => {
  await call("auth.requestPhoneOTP", { phone: "55550101", countryCode: "+974" });
  const otp = readFileSync(process.env.VERIFY_API_LOG, "utf8").match(/\+97455550101: (\d{6})/)?.[1]
    ?? process.env.VERIFY_OTP;
  if (!otp) return { pass: false, note: "no code found: set VERIFY_OTP or add a test SMS sink" };
  const v = await call("auth.verifyPhoneOTP", { phone: "55550101", countryCode: "+974", otp, name: "Test" });
  if (!v.ok) return { pass: false, note: "the code is accepted, but creating the account fails" };
  const me = await query("auth.me", null, { token: v.data.sessionToken });
  return { pass: me.ok, note: me.ok ? "" : `session rejected: ${me.error}` };
});
await check("Sign-in", "an existing phone user gets a session that works", async () => {
  await db.execute("insert into users (openId,name,phone,loginMethod) values ('verify_ph','Ph','+97455550202','phone')");
  await call("auth.requestPhoneOTP", { phone: "55550202", countryCode: "+974" });
  const otp = readFileSync(process.env.VERIFY_API_LOG, "utf8").match(/\+97455550202: (\d{6})/)?.[1] ?? process.env.VERIFY_OTP;
  if (!otp) return { pass: false, note: "no code found (see above)" };
  const v = await call("auth.verifyPhoneOTP", { phone: "55550202", countryCode: "+974", otp });
  const me = await query("auth.me", null, { token: v.data?.sessionToken });
  return { pass: me.ok, note: me.ok ? "" : `session rejected: ${me.error}` };
});
await check("Sign-in", "a new patient can register with email", async () => {
  const r = await call("auth.registerWithEmail", { email: "new@example.test", password: "correct-horse", name: "New Patient" });
  return { pass: r.ok, note: `${r.status}: ${(r.error ?? "").split(":")[0]}` };
});
await check("Sign-in", "a wrong password is refused and reveals nothing", async () => {
  const r = await call("auth.loginWithEmail", { email: alice.email, password: "definitely-wrong" });
  return { pass: !r.ok, note: r.ok ? "accepted" : "" };
});
await check("Sign-in", "one-time codes are not written to the server log", () =>
  !/OTP for \+\d+: \d{6}/.test(readFileSync(process.env.VERIFY_API_LOG, "utf8")));

// ---- Privacy and access
await check("Access", "a stranger cannot put messages in a patient's inbox", async () => {
  const r = await call("notifications.sendReferralUpdate", { userId: alice.id, referralId: 1, status: "x", message: "planted" });
  return { pass: r.status === 401 || r.status === 403, note: r.ok ? "accepted" : r.error };
});
await check("Access", "a stranger cannot trigger appointment reminders", async () => {
  const r = await call("notifications.sendAppointmentReminder", { appointmentId: first.data.id, reminderType: "24h" });
  return r.status === 401 || r.status === 403;
});
await check("Access", "another website cannot make signed-in requests", async () => {
  const r = await fetch(`${API}/api/health`, { headers: { origin: "https://evil.example" } });
  const open = r.headers.get("access-control-allow-origin") === "https://evil.example" && r.headers.get("access-control-allow-credentials") === "true";
  return { pass: !open, note: open ? "accepted" : "" };
});

// ---- Payments
const paid = await book(alice, slots[4]);
await check("Payments", "the server sets the price, not the app", async () => {
  const i = await call("payments.createPaymentIntent", { appointmentId: paid.data.id, amount: 1 }, { token: alice.token });
  return { pass: !i.ok || i.data.amount !== 1, note: i.ok ? `amount is ${i.data.amount}` : "" };
});
await check("Payments", "a booking is not marked paid when no money moved", async () => {
  const i = await call("payments.createPaymentIntent", { appointmentId: paid.data.id, amount: 1 }, { token: alice.token });
  if (!i.ok) return true;
  await call("payments.confirmPayment", { paymentIntentId: i.data.paymentIntentId }, { token: alice.token });
  await new Promise((r) => setTimeout(r, 1600));
  const [[a]] = await db.execute("select paymentStatus from appointments where id=?", [paid.data.id]);
  return { pass: a.paymentStatus !== "paid", note: `status is "${a.paymentStatus}"` };
});

// ---- Patient safety (both symptom services are unreachable here, as in an outage)
await check("Safety", "during an outage, chest pain is never called a cold or self-care", async () => {
  const evidence = [{ id: "s_50", choice_id: "present" }, { id: "chest_pain", choice_id: "present" }, { id: "shortness_of_breath", choice_id: "present" }];
  const t = await call("symptomChecker.getTriage", { sex: "male", age: 58, evidence });
  const bad = t.ok && (t.data.triage_level === "self_care" || /cold/i.test(t.data.root_cause?.name ?? ""));
  return { pass: !bad, note: bad ? `answered "${t.data.root_cause.name}", ${t.data.triage_level}` : "" };
});

await db.end();
let area = "";
for (const r of results) {
  if (r.area !== area) { area = r.area; console.log(`\n${area}`); }
  console.log(`  ${r.pass ? "PASS" : "FAIL"}  ${r.name}${!r.pass && r.note ? `  (${r.note})` : ""}`);
}
const failed = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
