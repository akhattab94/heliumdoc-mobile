# Product principles

HeliumDoc helps people in Qatar and the UAE find a doctor and get a confirmed appointment.
Use this file to settle product questions. If a request conflicts with it, say so before building.

This repository is public. Never add booking numbers, clinic names from commercial records, or patient data here.

## Who we serve

1. **Patients**, who want the right doctor at a clear price and a time they can count on. Many book for a child or a parent, many prefer Arabic, and most are on a phone.
2. **Clinics**, who want patients who turn up, without extra desk work.

When the two conflict, protect the patient's trust first. Clinics stay because patients come.

## Principles

1. **A confirmed time beats a request.** Prefer real clinic calendars to callbacks. Never show "confirmed" for something a clinic still has to accept.
2. **Answer in minutes, at any hour.** Slow replies lose patients. Any flow that waits for a person needs an owner, a time limit, and a message telling the patient what happens next.
3. **Only offer what can be booked.** Every slot on screen is free, in the future and inside the doctor's hours. One slot goes to one patient.
4. **One price, everywhere.** The total on the booking screen, on the server and at payment is the same number. The server decides it.
5. **Never invent data.** No sample names, points, referrals, reviews or diagnoses in a screen a patient can reach. If there is nothing to show, say so and offer the next step.
6. **Guide to care, do not diagnose.** Symptom features help someone choose a specialty and an urgency. When unsure or unavailable, they say so and point to care. They never reassure by default.
7. **Arabic and English are equal.** A feature is finished when it works in both, including right-to-left layout.
8. **Ranking is honest.** Paid placement is labelled. Reviews come only from completed visits.

## What we measure

| Measure | Why |
|---|---|
| Requests that become attended appointments | The result patients and clinics both want |
| Minutes to a confirmed time | The strongest lever we control |
| Requests nobody answered | Should be zero |
| Share of bookings on live calendars | Predicts the first three |
| Clinics active this month and last | Shows supply leaving early |

## Before building something new

Say which measure it should move and how we will know. Rewards, referrals and video visits come after search, booking, sign-in and reminders work end to end.
