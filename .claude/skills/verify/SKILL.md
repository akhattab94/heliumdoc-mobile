---
name: verify
description: Test HeliumDoc end to end against a real API and a throwaway database. Use after any change to server/, app/, components/, lib/ or drizzle/, before saying a change works, and before committing. Covers booking, sign-in, access between patients, payments, symptom-checker safety and the main screens.
---

# Verify HeliumDoc

Type checks do not show that a patient can book. This does.

## Run

These do not depend on each other, so start them together:

```bash
pnpm check
```
```bash
pnpm lint
```
```bash
.claude/skills/verify/verify.sh
```

If anything in `app/`, `components/`, `lib/` or the theme changed, use this in place of the last one:

```bash
.claude/skills/verify/verify.sh --ui
```

It takes about 10 seconds without `--ui` and about 80 with it. Give it a 3 minute limit.

Then **open the screenshots** in `.verify-shots/`. The script walks a new patient from choosing a time to signing up, booking, cancelling and signing out. It catches missing data, script errors and an unreadable Book button, not a layout that looks wrong.

While working on the checks themselves, set `VERIFY_WEB_DIR` to a finished web export to skip the build.

To try something by hand, `verify.sh --serve` keeps the seeded API running and prints its address.

## Needs

- `pnpm install --frozen-lockfile`
- MariaDB: `apt-get install -y mariadb-server` or `brew install mariadb`. No running service is needed.
- Playwright with Chromium, for `--ui` only.

It uses its own database and invented patients, and it overrides every service address, so it cannot reach real data. Small stand-ins inside `checks.mjs` receive sign-in codes and play the ML service. It removes everything when it ends. Set `VERIFY_KEEP=1` to keep the logs.

## Read the result

- Each line says what **should** happen. `FAIL` means the app does not do it.
- Compare with the result on the main branch. A new failure is yours; fix it. Report older ones, and do not call the run clean.
- Never delete or loosen a check to make it pass. If the check is wrong, say why and correct it.
- When you fix a bug or add a flow, add a check to `checks.mjs`, and see it fail before the fix and pass after.
- If a result surprises you, look at the screenshot or log before blaming the app. The harness can be wrong too.

## Not covered

Real symptom-checker answers, real SMS, push and payments, clinic calendars, iOS and Android builds, and Arabic. `pnpm test` calls the live Infermedica service and fails without its keys and network access. Say which of these a change touches.
