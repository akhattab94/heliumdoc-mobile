import { describe, expect, it } from "vitest";
import symptoms from "../data/symptoms-database.json";
import mapping from "../data/symptom-disease-mapping.json";
import { assessOnDevice } from "../lib/symptom-assessment";
import { mostUrgent, symptomId, urgencyFromSymptoms, urgencyFromTriage } from "../shared/urgency";

const assess = (...ids: string[]) => assessOnDevice(JSON.stringify(ids));

describe("symptom urgency", () => {
  it("treats every symptom flagged as an emergency in the data as one, alone or with others", () => {
    const flagged = symptoms.symptoms.filter((s) => "emergency_flag" in s && s.emergency_flag).map((s) => s.id);
    expect(flagged.length).toBeGreaterThan(0);
    for (const id of [...flagged, ...mapping.urgency_rules.emergency.symptoms]) {
      expect(assess(id)?.urgency, id).toBe("emergency");
      expect(assess("runny_nose", "fatigue", id)?.urgency, id).toBe("emergency");
    }
  });

  it("never tells anyone to stay at home, for any symptom or pair of symptoms", () => {
    const ids = symptoms.symptoms.map((s) => s.id);
    for (const a of ids) for (const b of ids) {
      expect(["see_doctor", "within_24h", "emergency"]).toContain(assess(a, b)?.urgency);
    }
  });

  it("gives no answer when the symptoms cannot be read", () => {
    for (const bad of [undefined, "", "not json", "[]", "{}"]) expect(assessOnDevice(bad)).toBeNull();
  });

  it("treats an unknown triage level as a reason to see a doctor", () => {
    expect(urgencyFromTriage("something_new")).toBe("see_doctor");
    expect(urgencyFromTriage(undefined)).toBe("see_doctor");
    expect(mostUrgent("self_care", "within_24h", "see_doctor")).toBe("within_24h");
  });

  it("recognises the names shown on the symptoms screen", () => {
    expect(urgencyFromSymptoms([symptomId("Chest pain")])).toBe("emergency");
    // The app tells people to call at once for these, so choosing them must say the same.
    for (const name of ["Shortness of breath", "Difficulty breathing", "Fainting", "Confusion"]) {
      expect(urgencyFromSymptoms([symptomId(name)])).toBe("emergency");
    }
    expect(urgencyFromSymptoms([symptomId("Severe abdominal pain")])).toBe("within_24h");
  });
});
