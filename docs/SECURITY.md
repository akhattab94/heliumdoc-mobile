# Security and threat model

What we protect, who might attack it, and the rules code must follow.
This repository is public. **Do not list open weaknesses here**; report them privately to the owner.

## What we protect

| Asset | If it leaks or changes |
|---|---|
| Who booked which doctor, when and why | Reveals health information. A specialty alone can be sensitive |
| Symptoms, medical history, referrals | Health data, the most protected class |
| Phone numbers, names, dates of birth | Fraud and harassment |
| Accounts and one-time codes | Full access to all of the above |
| Prices, payments and refunds | Direct loss |
| Clinic calendars | Missed care and lost clinics |

## Where trust changes

1. **App to API.** Everything the app sends can be forged, including prices, ids and statuses.
2. **Signed-in patient to another patient's data.** Ids are sequential and easy to guess.
3. **API to outside services:** symptom checker, push, SMS, payments, WhatsApp, AI models. Patient data leaves our control here.
4. **Schedulers and clinic systems to API.** They need their own credentials.
5. **Messages and documents to AI models.** Text from patients or clinics is data, never instructions.

## Who might attack, and how

| Threat | Rule that stops it |
|---|---|
| Signing in as someone else | Check the password or code on every path. Store passwords with scrypt, argon2 or bcrypt. One-time codes come from a secure random source, expire, and are limited per phone and per IP |
| Reading or changing another patient's records | Every query on patient data filters by the signed-in user. Test it with two users |
| Calling internal jobs from outside | `publicProcedure` is only for data anyone may see. Jobs that send messages use `serviceProcedure`, which needs the service token |
| Another website acting as the patient | Allow only our own origins (`ALLOWED_ORIGINS`), and refuse changes sent from any other site. Never reflect the caller's origin together with credentials |
| Paying less, or not at all | The server calculates the amount (`shared/pricing.ts`). Only a signed message from the payment provider marks a booking paid. Card details never touch our screens or server |
| Taking or blocking slots | A database rule enforces one patient per slot. Check hours and dates on the server. Limit open bookings per patient. `server/lib/slots.ts` decides which times are open, for the list and for booking |
| Reading data from logs | Never log codes, tokens, phone numbers, symptoms or request bodies |
| Steering an AI agent through a message | The agent can call only booking actions, for the patient in that chat, with the same checks as the app. A person can take over or switch it off |
| Harm from a wrong health answer | If a symptom service is down, say so and give emergency advice. Never return sample or default results |
| Secrets in the repo | Keep them in the environment. If one is committed, replace it; deleting it is not enough |

## Rules for health data

Health data is anything that links a person to a condition, symptom, doctor or visit.

- Collect the least that makes the booking work.
- Record consent with its wording, time and purpose, and let people withdraw it.
- Keep an access log: who saw which record, and when.
- Use invented patients in tests. Never copy real records into development, prompts or issues.
- Before adding any outside service, write down what it receives and in which country it runs.

### UAE requirements that shape the design

| Rule | What it means here | Library ID and confidence |
|---|---|---|
| Health data stays in the UAE unless an exception applies. This includes logs, AI processing and suppliers | Host UAE patients' data and AI in the UAE | FED-04, confirmed (primary) |
| Abu Dhabi also covers anonymised data, and access from abroad, without an exemption | No offshore support access or tools for Abu Dhabi data | DOH-07, confirmed (primary) |
| Dubai transfers need a listed exception and DHA approval | Get approval before the transfer | DHA-15, confirmed (primary) |
| No non-health use without written consent | Marketing and analytics need separate consent | FED-06, confirmed (primary) |
| Keep health data at least 25 years after the last procedure | Do not auto-delete clinical records | FED-07, confirmed (primary) |
| Report a breach in Dubai within 24 to 48 hours | Be able to tell quickly who was affected | DHA-16, confirmed (primary) |
| Telehealth platforms need DHA approval first | Applies before offering video visits in Dubai | DHA-19 |
| AI, including admin agents, needs a risk record, human oversight and an opt-out in Abu Dhabi | Applies to the booking agent | DOH-30 to DOH-32, confirmed (primary) |
| Triage or diagnostic AI may need medical product approval | Get a classification decision before launch. Whether it covers software alone is **unconfirmed** | FED-28 |

Some of these bind licensed facilities rather than a marketplace directly. Clinics will still pass them on in contracts, so ask counsel which apply to us.

**Qatar** is not covered by that library. Its privacy law (Law 13 of 2016) treats health data as a special category that needs permission. Whether data must stay in Qatar is unsettled, so confirm with counsel.

Engineering guidance from a library dated 2026-10-10, not legal advice.

## Checks for every change

1. Does a new endpoint need sign-in, and does it check that the record belongs to the caller?
2. Does the server recompute anything the app sent that affects money, access or status?
3. Does patient data go somewhere new, including a log?
4. What does the patient see when an outside service fails?
5. Does the `verify` skill cover it? If not, add a check.
