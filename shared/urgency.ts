/** How soon someone should get care, and the exact words both symptom checkers use for it. */
export type Urgency = "emergency" | "within_24h" | "see_doctor" | "self_care";

export const EMERGENCY_NUMBERS = "Call 999 in Qatar or 998 in the UAE.";

export const WHEN_TO_CALL =
  "Call now for chest pain, trouble breathing, weakness on one side, confusion, fainting, heavy bleeding or a sudden, severe headache.";

export const URGENCY: Record<Urgency, { label: string; advice: string; color: string }> = {
  emergency: {
    label: "Get emergency care now",
    advice: `${EMERGENCY_NUMBERS} Do not drive yourself.`,
    color: "#B91C1C",
  },
  within_24h: {
    label: "See a doctor within 24 hours",
    advice: "If you get worse while you wait, get emergency care.",
    color: "#B45309",
  },
  see_doctor: {
    label: "See a doctor",
    advice: "Book a visit so a doctor can examine you. If you get worse, do not wait for it.",
    color: "#0F766E",
  },
  self_care: {
    label: "You may be able to manage this at home",
    advice: "Rest and drink water. See a doctor if you do not improve, or sooner if you get worse.",
    color: "#0F766E",
  },
};

/** Symptoms that need emergency care whatever else is going on. Keep in step with WHEN_TO_CALL. Ids match data/symptoms-database.json. */
const RED_FLAGS = new Set([
  "chest_pain", "chest_pressure", "chest_tightness", "severe_headache", "confusion", "vision_loss", "cough_with_blood",
  "blood_in_stool", "high_fever", "shortness_of_breath", "difficulty_breathing", "fainting",
]);
/** From the "high" rules in data/symptom-disease-mapping.json. */
const PROMPT_CARE = new Set(["severe_abdominal_pain"]);

/** "Chest pain" becomes "chest_pain", so names a patient tapped can be checked too. */
export const symptomId = (name: string) => name.trim().toLowerCase().replace(/[^a-z]+/g, "_");

/** The least urgent advice these symptoms allow on their own. It never drops below seeing a doctor. */
export function urgencyFromSymptoms(symptomIds: string[]): Exclude<Urgency, "self_care"> {
  if (symptomIds.some((id) => RED_FLAGS.has(id))) return "emergency";
  if (symptomIds.some((id) => PROMPT_CARE.has(id))) return "within_24h";
  return "see_doctor";
}

/** Reads a triage level from an outside service. A level we do not recognise means see a doctor, never "low". */
export function urgencyFromTriage(level: unknown): Urgency {
  switch (level) {
    case "emergency":
    case "emergency_ambulance":
      return "emergency";
    case "consultation_24":
      return "within_24h";
    case "self_care":
      return "self_care";
    default:
      return "see_doctor";
  }
}

const ORDER: Urgency[] = ["self_care", "see_doctor", "within_24h", "emergency"];

export function mostUrgent(...levels: Urgency[]): Urgency {
  return ORDER[Math.max(...levels.map((l) => ORDER.indexOf(l)))];
}
