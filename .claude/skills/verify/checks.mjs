// End-to-end checks against a running API. Each check states what SHOULD happen; FAIL means the app does not do it.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { SignJWT } from "jose";
import mysql from "mysql2/promise";

const API = process.env.VERIFY_API;
const db = await mysql.createConnection(process.env.DATABASE_URL);
const results = [];

// A stand-in SMS gateway. It keeps what the API sends so the checks can read codes the way a patient would.
const texts = [];
const gateway = createServer((req, res) => {
  let body = "";
  req.on("data", (d) => (body += d)).on("end", () => {
    texts.push({ ...JSON.parse(body || "{}"), auth: req.headers.authorization });
    res.end("ok");
  });
});
await new Promise((r) => gateway.listen(+process.env.VERIFY_SMS_PORT, "127.0.0.1", r));
const lastCode = (to) => texts.filter((t) => t.to === to).at(-1)?.text.match(/\b\d{6}\b/)?.[0];
const log = () => readFileSync(process.env.VERIFY_API_LOG, "utf8");
const from = (ip) => ({ headers: { "x-forwarded-for": ip } });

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
const racers = [await patient("racerone"), await patient("racertwo")]; // their own accounts, so the booking limit is not in play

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
    const rs = await Promise.all(Array.from({ length: 10 }, (_, i) => book(racers[i % 2], slots[2], date)));
    const won = rs.filter((r) => r.ok).length;
    if (won !== 1) rounds++;
    worst = Math.max(worst, won);
  }
  return { pass: rounds === 0, note: `${rounds} of 8 rounds double-booked, up to ${worst} patients in one slot` };
});
await check("Booking", "a time outside the doctor's hours is refused", async () => !(await book(alice, "03:00")).ok);
await check("Booking", "a date in the past is refused", async () => !(await book(alice, slots[1], "2020-01-05")).ok);
await check("Booking", "a time earlier today is neither offered nor accepted", async () => {
  // Seeded clinics are in Qatar, UTC+3. A doctor open all day today makes this hold at any hour the checks run.
  const now = new Date(Date.now() + 3 * 36e5), today = now.toISOString().slice(0, 10), time = now.toISOString().slice(11, 16);
  await db.execute("insert into doctorSchedules (doctorId,dayOfWeek,startTime,endTime,slotDuration) values (?,?,'00:00','23:59',1)", [doctorId, now.getUTCDay()]);
  const { data } = await query("doctors.getAvailableSlots", { doctorId, date: today });
  const past = data.filter((t) => t < time);
  const r = await book(alice, "00:00", today);
  await db.execute("delete from doctorSchedules where doctorId=? and slotDuration=1", [doctorId]);
  return { pass: !past.length && !r.ok, note: `${past.length} past times offered${r.ok ? ", and one booked" : ""}` };
});
await check("Booking", "a date that does not exist is refused", async () => !(await book(alice, slots[1], `${day.slice(0, 5)}02-31`)).ok);
await check("Booking", "a longer existing visit also blocks the slots it runs into", async () => {
  const date = new Date(Date.parse(day) + 63 * 864e5).toISOString().slice(0, 10);
  const b = await book(alice, slots[0], date);
  await db.execute("update appointments set endTime=? where id=?", [slots[2], b.data.id]);
  const { data } = await query("doctors.getAvailableSlots", { doctorId, date });
  const r = await book(bob, slots[1], date);
  return { pass: b.ok && !data.includes(slots[1]) && !r.ok };
});
await check("Booking", "a video visit is refused when the doctor does not offer it", async () => {
  await db.execute("update doctors set videoConsultEnabled=0 where id=?", [doctorId]);
  return !(await call("appointments.book", { doctorId, date: day, startTime: slots[5], consultationType: "video" }, { token: alice.token })).ok;
});
await check("Booking", "a visit can move to a free time but not a taken one", async () => {
  const mover = await patient("mover");
  const at = (d, t) => call("appointments.reschedule", { id: d, date: day, startTime: t }, { token: mover.token });
  const b = await book(mover, slots[5]);
  const taken = await at(b.data.id, slots[0]), free = await at(b.data.id, slots[3]);
  return { pass: !taken.ok && free.ok, note: `taken ${taken.status}, free ${free.status}` };
});
await check("Booking", "one patient cannot hold more than ten upcoming slots", async () => {
  const greedy = await patient("greedy");
  const codes = [];
  for (let w = 9; w < 20; w++) codes.push((await book(greedy, slots[4], new Date(Date.parse(day) + w * 7 * 864e5).toISOString().slice(0, 10))).status);
  return { pass: codes.slice(0, 10).every((c) => c === 200) && codes[10] === 403, note: codes.join() };
});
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
const phone = (n) => ({ phone: n, countryCode: "+974" });
const signedIn = async (r) => {
  if (!r.ok) return { pass: false, note: r.error };
  const me = await query("auth.me", null, { token: r.data.sessionToken });
  return { pass: me.ok, note: me.ok ? "" : `session rejected: ${me.error}` };
};
await check("Sign-in", "phone code sign-in gives a session that works", async () => {
  await call("auth.requestPhoneOTP", phone("55550101"));
  const otp = lastCode("+97455550101");
  if (!otp) return { pass: false, note: "no code reached the SMS gateway" };
  return signedIn(await call("auth.verifyPhoneOTP", { ...phone("55550101"), otp, name: "Test" }));
});
await check("Sign-in", "an existing phone user returns to the same account", async () => {
  await db.execute("insert into users (openId,name,phone,loginMethod) values ('verify_ph','Ph','+97455550202','phone')");
  await call("auth.requestPhoneOTP", phone("055 550 202"));
  const v = await call("auth.verifyPhoneOTP", { ...phone("55550202"), otp: lastCode("+97455550202") });
  return v.data?.user.openId === "verify_ph" ? signedIn(v) : { pass: false, note: v.error ?? "different account" };
});
await check("Sign-in", "a phone code works only once", async () => {
  await call("auth.requestPhoneOTP", phone("55550303"));
  const otp = lastCode("+97455550303");
  const rs = await Promise.all(Array.from({ length: 6 }, () => call("auth.verifyPhoneOTP", { ...phone("55550303"), otp })));
  const won = rs.filter((r) => r.ok).length;
  return { pass: won === 1, note: `accepted ${won} times` };
});
await check("Sign-in", "after five wrong guesses even the right code is refused", async () => {
  await call("auth.requestPhoneOTP", phone("55550404"));
  const otp = lastCode("+97455550404");
  const wrong = String((Number(otp) + 1) % 1e6).padStart(6, "0");
  await Promise.all(Array.from({ length: 5 }, () => call("auth.verifyPhoneOTP", { ...phone("55550404"), otp: wrong })));
  return !!otp && !(await call("auth.verifyPhoneOTP", { ...phone("55550404"), otp })).ok;
});
await check("Sign-in", "an expired code is refused", async () => {
  await call("auth.requestPhoneOTP", phone("55550505"));
  await db.execute("update phoneCodes set expiresAt = '2020-01-01' order by id desc limit 1");
  return !(await call("auth.verifyPhoneOTP", { ...phone("55550505"), otp: lastCode("+97455550505") ?? "000000" })).ok;
});
await check("Sign-in", "one phone cannot be flooded with codes", async () => {
  const rs = [];
  for (let i = 0; i < 7; i++) rs.push(await call("auth.requestPhoneOTP", phone("55550606")));
  return { pass: rs.at(-1).status === 429, note: `the 7th request got ${rs.at(-1).status}` };
});
await check("Sign-in", "the SMS gateway receives our token", () => texts.length > 0 && texts.every((t) => t.auth === `Bearer ${process.env.SMS_WEBHOOK_TOKEN}`));
const newcomer = { email: "New@Example.test", password: "correct-horse", name: "New Patient" };
await check("Sign-in", "a new patient can register with email and is signed in", async () => {
  const r = await call("auth.registerWithEmail", newcomer);
  const cookie = r.headers.get("set-cookie") ?? "";
  if (!/HttpOnly/i.test(cookie) || /Domain=/i.test(cookie)) return { pass: false, note: `cookie is "${cookie.replace(/=[^;]+/, "=…")}"` };
  return signedIn(r);
});
await check("Sign-in", "the right password signs in, whatever the email's capitals", async () =>
  signedIn(await call("auth.loginWithEmail", { email: "nEw@example.test", password: newcomer.password })));
await check("Sign-in", "the web app stays signed in with its cookie, and signing out ends it", async () => {
  const r = await call("auth.loginWithEmail", { email: newcomer.email, password: newcomer.password });
  const cookie = r.headers.get("set-cookie")?.split(";")[0] ?? "";
  const me = await query("auth.me", null, { headers: { cookie } });
  const out = await call("authCore.logout", null, { headers: { cookie } });
  return { pass: me.ok && /app_session_id=;/.test(out.headers.get("set-cookie") ?? ""), note: me.error };
});
await check("Sign-in", "a wrong password and an unknown email get the same answer", async () => {
  const a = await call("auth.loginWithEmail", { email: newcomer.email, password: "definitely-wrong" });
  const b = await call("auth.loginWithEmail", { email: "nobody@example.test", password: "definitely-wrong" });
  return { pass: a.status === 401 && b.status === 401 && a.error === b.error, note: `${a.status} "${a.error}" and ${b.status} "${b.error}"` };
});
await check("Sign-in", "an account that never set a password cannot be entered with one", async () =>
  !(await call("auth.loginWithEmail", { email: alice.email, password: "any-password" })).ok);
await check("Sign-in", "registering a used email is refused", async () => {
  const again = await call("auth.registerWithEmail", { ...newcomer, email: "new@example.test" });
  const other = await call("auth.registerWithEmail", { ...newcomer, email: alice.email });
  return { pass: again.status === 409 && other.status === 409, note: `${again.status} and ${other.status}` };
});
await check("Sign-in", "a legacy email account keeps its userId and cannot be registered again", async () => {
  await db.execute("insert into users (openId,name,email,loginMethod) values ('verify_legacy','Legacy','Legacy@Example.test','email')");
  const [[before]] = await db.execute("select id from users where openId='verify_legacy'");
  const registered = await call("auth.registerWithEmail", { email: "legacy@example.test", password: "correct-horse", name: "Legacy Patient" });
  const [rows] = await db.execute("select id from users where lower(trim(email))='legacy@example.test'");
  const login = await call("auth.loginWithEmail", { email: "legacy@example.test", password: "correct-horse" });
  return {
    pass: registered.status === 409 && rows.length === 1 && rows[0].id === before.id && login.status === 401,
    note: `register ${registered.status}, rows ${rows.length}, login ${login.status}`,
  };
});
await check("Sign-in", "the phone code response never includes the code", async () => {
  const r = await call("auth.requestPhoneOTP", phone("55550707"));
  return { pass: r.ok && r.data?.demoOTP == null && r.data?.success === true, note: r.error ?? JSON.stringify(r.data) };
});
await check("Sign-in", "password guessing is slowed down", async () => {
  let last;
  for (let i = 0; i < 12; i++) last = await call("auth.loginWithEmail", { email: "target@example.test", password: `guess-${i}` }, from("203.0.113.9"));
  return { pass: last.status === 429, note: `the 12th guess got ${last.status}` };
});
await check("Sign-in", "passwords and codes are stored only as hashes", async () => {
  const [rows] = await db.execute("select passwordHash from userCredentials");
  const [codes] = await db.execute("select phoneHash, codeHash from phoneCodes");
  return rows.length > 0 && rows.every((r) => r.passwordHash.startsWith("scrypt$")) && codes.every((c) => c.codeHash.length === 64 && !c.phoneHash.includes("5555"));
});
await check("Sign-in", "no code, phone number, email or password reaches the server log", () => {
  const found = [...texts.map((t) => t.text.match(/\d{6}/)[0]), "5555", "example.test", newcomer.password, "OTP for"].filter((x) => log().includes(x));
  return { pass: found.length === 0, note: `${found.length} found` };
});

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

await check("Access", "a request sent from another website is refused, and one from our own site is not", async () => {
  const send = (origin) => call("appointments.cancel", { id: 999999 }, { token: alice.token, headers: { origin } });
  const other = await send("https://evil.example"), ours = await send(process.env.ALLOWED_ORIGINS);
  return { pass: other.status === 403 && ours.status === 404, note: `other ${other.status}, ours ${ours.status}` };
});
await check("Access", "the reminder job works with the service key and only with it", async () => {
  const run = (key) => call("notifications.sendAppointmentReminder", { appointmentId: first.data.id, reminderType: "24h" }, { headers: { "x-service-token": key } });
  const right = await run(process.env.INTERNAL_SERVICE_TOKEN), wrong = await run("guess");
  return { pass: right.ok && [401, 403].includes(wrong.status), note: `right key ${right.status}, wrong key ${wrong.status}` };
});
await check("Access", "even with the service key, a referral message reaches only that referral's patient", async () => {
  const [r] = await db.execute("insert into referrals (patientId,fromDoctorId,toDoctorId,fromHospitalId,toHospitalId,specialtyId,reason) values (?,1,2,1,1,1,'verify')", [bob.id]);
  const to = (userId) => call("notifications.sendReferralUpdate", { userId, referralId: r.insertId, status: "accepted", message: "verify" },
    { headers: { "x-service-token": process.env.INTERNAL_SERVICE_TOKEN } });
  const wrong = await to(alice.id), right = await to(bob.id);
  return { pass: !wrong.ok && right.ok, note: `wrong patient ${wrong.status}, right patient ${right.status}` };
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

await check("Payments", "the price shown for a booking is the doctor's fee plus the service fee", async () => {
  const [[d]] = await db.execute("select consultationFee from doctors where id=?", [doctorId]);
  return { pass: paid.data.totalAmount === d.consultationFee + 25, note: `${paid.data.totalAmount} for a fee of ${d.consultationFee}` };
});
await check("Payments", "the app offers only ways to pay that work", async () => {
  const { data } = await query("payments.getPaymentMethods");
  return { pass: data.methods.map((m) => m.id).join() === "clinic", note: data.methods.map((m) => m.id).join() };
});
await check("Payments", "points cannot be spent twice by asking at the same time", async () => {
  const saver = await patient("saver");
  const [[w]] = await db.execute("select id, pointsCost from rewards where isActive=1 limit 1");
  await db.execute("insert into userLoyalty (userId,totalPoints,lifetimePoints,tierId) values (?,?,?,1)", [saver.id, w.pointsCost, w.pointsCost]);
  const rs = await Promise.all(Array.from({ length: 6 }, () => call("loyalty.redeemReward", { rewardId: w.id }, { token: saver.token })));
  const [[left]] = await db.execute("select totalPoints from userLoyalty where userId=?", [saver.id]);
  const won = rs.filter((r) => r.ok).length;
  return { pass: won === 1 && left.totalPoints === 0, note: `${won} redeemed, ${left.totalPoints} points left` };
});

// ---- Patient safety. Both symptom services are unreachable at first, as in an outage.
const present = (...ids) => ({ sex: "male", age: 58, evidence: ids.map((id) => ({ id, choice_id: "present" })) });
await check("Safety", "during an outage every symptom call says so instead of answering", async () => {
  const chest = present("s_50", "chest_pain", "shortness_of_breath");
  const rs = await Promise.all([
    call("symptomChecker.getTriage", chest),
    call("symptomChecker.getDiagnosis", chest),
    query("symptomChecker.resolveSymptoms", { names: ["Chest pain"], age: 58, sex: "male" }),
    query("symptomChecker.getSymptoms", { age: 58 }),
    query("symptomChecker.getConditionDetails", { conditionId: "common_cold" }),
  ]);
  const answered = rs.filter((r) => r.status !== 503);
  return { pass: answered.length === 0, note: `${answered.length} of 5 answered, e.g. ${JSON.stringify(answered[0]?.data ?? answered[0]?.error)?.slice(0, 90)}` };
});
// Now a stand-in for our ML service, which always names one condition and calls it harmless.
const known = ["cough", "headache", "chest_pain"];
const ml = createServer((req, res) => {
  let body = "";
  req.on("data", (d) => (body += d)).on("end", () => {
    res.setHeader("content-type", "application/json");
    if (req.url === "/symptoms") return res.end(JSON.stringify(known.map((id) => ({ id, name: id.replace("_", " ") }))));
    const { symptoms = [] } = JSON.parse(body || "{}");
    res.end(JSON.stringify({ success: true, disease: "Common Cold", confidence: 40, specialist: "GP", triage: { level: "self_care" },
      invalid_symptoms: symptoms.filter((s) => !known.includes(s)) }));
  });
});
await new Promise((r) => ml.listen(+process.env.VERIFY_ML_PORT, "127.0.0.1", r));
await check("Safety", "a working service gives an answer, and our own model never talks anyone out of a visit", async () => {
  const r = await call("symptomChecker.getTriage", present("cough"));
  return { pass: r.data?.urgency === "see_doctor", note: r.data?.urgency ?? r.error };
});
await check("Safety", "chest pain is an emergency even when the service calls it harmless", async () => {
  const r = await call("symptomChecker.getTriage", present("cough", "chest_pain"));
  return { pass: r.data?.urgency === "emergency", note: r.data?.urgency ?? r.error };
});
await check("Safety", "an answer that ignored one of the symptoms is not shown", async () => {
  const r = await call("symptomChecker.getTriage", present("cough", "s_88"));
  const names = await query("symptomChecker.resolveSymptoms", { names: ["Cough", "Neck pain"], age: 30, sex: "male" });
  return { pass: r.status === 503 && names.status === 503, note: `${r.status} and ${names.status}` };
});
await check("Safety", "names on the screen become the ids the service uses", async () => {
  const r = await query("symptomChecker.resolveSymptoms", { names: ["Chest pain", "Headache"], age: 30, sex: "male" });
  return { pass: r.data?.join() === "chest_pain,headache", note: r.data?.join() ?? r.error };
});
ml.close();

gateway.close();
await db.end();
let area = "";
for (const r of results) {
  if (r.area !== area) { area = r.area; console.log(`\n${area}`); }
  console.log(`  ${r.pass ? "PASS" : "FAIL"}  ${r.name}${!r.pass && r.note ? `  (${r.note})` : ""}`);
}
const failed = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
