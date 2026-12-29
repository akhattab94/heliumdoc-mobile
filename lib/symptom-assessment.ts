import conditionsData from "../data/medical-conditions.json";
import mappingData from "../data/symptom-disease-mapping.json";
import { mostUrgent, urgencyFromSymptoms, type Urgency } from "../shared/urgency";

type Mapping = { weights?: Record<string, number>; required_count?: number; urgency?: string };

export type Assessment = {
  urgency: Exclude<Urgency, "self_care">;
  conditions: { id: string; name: string; description: string; warningSigns: string[] }[];
};

/**
 * Works out how soon to get care from the symptoms picked in the chat, without calling any service.
 * The weights only order the list. They are not probabilities, so they never leave this file.
 * It never answers "self-care": it has no way to know that a symptom is harmless.
 */
export function assessOnDevice(symptomsParam: string | undefined): Assessment | null {
  let picked: string[];
  try {
    picked = JSON.parse(symptomsParam ?? "");
  } catch {
    return null;
  }
  if (!Array.isArray(picked) || picked.length === 0) return null;

  const matches = Object.entries(mappingData.mappings as Record<string, Mapping>)
    .map(([id, mapping]) => {
      const hits = picked.filter((symptom) => mapping.weights?.[symptom]);
      return { id, mapping, hits: hits.length, score: hits.reduce((sum, s) => sum + (mapping.weights?.[s] ?? 0), 0) };
    })
    .filter(({ hits, mapping }) => hits > 0 && hits >= (mapping.required_count ?? 1))
    .sort((a, b) => b.score - a.score);

  // Every match counts towards urgency, not only the ones near the top of the list.
  const urgency = mostUrgent(
    urgencyFromSymptoms(picked),
    ...matches.map(({ mapping }): Urgency =>
      mapping.urgency === "emergency" ? "emergency" : mapping.urgency === "high" ? "within_24h" : "see_doctor"),
  ) as Assessment["urgency"];

  const conditions = matches.slice(0, 5).flatMap(({ id }) => {
    const c = conditionsData.conditions.find((condition) => condition.id === id);
    return c ? [{ id, name: c.name, description: c.description, warningSigns: c.warning_signs ?? [] }] : [];
  });
  return { urgency, conditions };
}
