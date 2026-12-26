/**
 * Symptom checker. Asks Infermedica first, then our own ML service.
 * When neither can answer, every call fails with SERVICE_UNAVAILABLE so the app can say so and give emergency advice.
 * Never add sample answers here: a patient cannot tell them from real ones.
 */
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { mostUrgent, URGENCY, urgencyFromSymptoms, urgencyFromTriage } from "../../shared/urgency";
import { publicProcedure, router } from "../_core/trpc";
import { safeError } from "../lib/errors";

const INFERMEDICA_API_URL = "https://api.infermedica.com/v3";
const INFERMEDICA_APP_ID = process.env.INFERMEDICA_APP_ID || "";
const INFERMEDICA_APP_KEY = process.env.INFERMEDICA_APP_KEY || "";
const ML_SERVICE_URL = process.env.ML_SERVICE_URL || "http://localhost:5001";
const TIMEOUT_MS = 8000;

const infermedicaConfigured = () => Boolean(INFERMEDICA_APP_ID && INFERMEDICA_APP_KEY);

async function getJson(url: string, init: RequestInit): Promise<any> {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  // The body can repeat the patient's symptoms, so only the status goes any further.
  if (!response.ok) throw Object.assign(new Error(), { name: "HttpError", response: { status: response.status } });
  return response.json();
}

function infermedica(path: string, body?: unknown) {
  return getJson(`${INFERMEDICA_API_URL}${path}`, {
    method: body ? "POST" : "GET",
    headers: { "App-Id": INFERMEDICA_APP_ID, "App-Key": INFERMEDICA_APP_KEY, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
}

function mlService(path: string, body?: unknown) {
  return getJson(`${ML_SERVICE_URL}${path}`, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
}

function unavailable() {
  return new TRPCError({ code: "SERVICE_UNAVAILABLE", message: "The symptom checker is not available right now." });
}

/** Tries each service in turn and returns the first real answer. */
async function ask<T>(what: string, services: { infermedica?: () => Promise<T>; ml?: () => Promise<T> }): Promise<T> {
  if (services.infermedica && infermedicaConfigured()) {
    try {
      return await services.infermedica();
    } catch (error) {
      console.error(`[SymptomChecker] Infermedica ${what} failed: ${safeError(error)}`);
    }
  }
  if (services.ml) {
    try {
      return await services.ml();
    } catch (error) {
      console.error(`[SymptomChecker] ML service ${what} failed: ${safeError(error)}`);
    }
  }
  throw unavailable();
}

const sex = z.enum(["male", "female"]);
const age = z.number().int().min(0).max(130);
const evidenceItem = z.object({
  id: z.string().max(100),
  choice_id: z.enum(["present", "absent", "unknown"]),
  source: z.enum(["initial", "suggest", "predefined"]).optional(),
});
const patientInput = z.object({ sex, age, evidence: z.array(evidenceItem).min(1).max(100) });
type PatientInput = z.infer<typeof patientInput>;

const present = (input: PatientInput) => input.evidence.filter((e) => e.choice_id === "present").map((e) => e.id);
const infermedicaCase = (input: PatientInput) => ({ sex: input.sex, age: { value: input.age }, evidence: input.evidence });
const ageAndSex = (input: { age: number; sex?: string }) =>
  new URLSearchParams({ "age.value": String(input.age), ...(input.sex ? { sex: input.sex } : {}) });

async function predict(input: PatientInput) {
  const symptoms = present(input);
  if (symptoms.length === 0) throw new Error("no symptoms");
  const result = await mlService("/predict", { symptoms, age: input.age, gender: input.sex });
  // An answer that ignored one of the patient's symptoms is not an answer about this patient.
  if (!result.success || !result.disease || result.invalid_symptoms?.length) throw new Error("incomplete prediction");
  return result as { disease: string; specialist: string; triage: { level: string } };
}

const conditionFromMl = (disease: string) => ({
  id: disease.toLowerCase().replace(/\s+/g, "_"),
  name: disease,
  common_name: disease,
});

async function diagnose(input: PatientInput) {
  return ask("diagnosis", {
    infermedica: async () => {
      const r = await infermedica("/diagnosis", { ...infermedicaCase(input), extras: { disable_groups: true } });
      return {
        source: "infermedica",
        question: r.question ?? null,
        conditions: r.conditions.map((c: any) => ({ id: c.id, name: c.name, common_name: c.common_name || c.name })),
        should_stop: Boolean(r.should_stop),
      };
    },
    ml: async () => ({
      source: "ml",
      question: null,
      conditions: [conditionFromMl((await predict(input)).disease)],
      should_stop: true,
    }),
  });
}

async function triage(input: PatientInput) {
  const answer = await ask("triage", {
    infermedica: async () => {
      const r = await infermedica("/triage", infermedicaCase(input));
      if (!r.triage_level) throw new Error("no triage level");
      return { source: "infermedica", urgency: urgencyFromTriage(r.triage_level) };
    },
    // The ML model names one condition from a small list, so it may raise the urgency but never talk anyone out of a visit.
    ml: async () => ({ source: "ml", urgency: mostUrgent("see_doctor", urgencyFromTriage((await predict(input)).triage?.level)) }),
  });
  const flagged = urgencyFromSymptoms(present(input));
  const urgency = flagged === "see_doctor" ? answer.urgency : mostUrgent(answer.urgency, flagged);
  return { source: answer.source, urgency, ...URGENCY[urgency] };
}

const normalize = (name: string) => name.toLowerCase().replace(/[^a-z]+/g, " ").trim();

async function listSymptoms(input: { age: number; sex?: string }) {
  const rows = await ask<{ source: string; symptoms: any[] }>("symptom list", {
    infermedica: async () => ({ source: "infermedica", symptoms: await infermedica(`/symptoms?${ageAndSex(input)}`) }),
    ml: async () => ({ source: "ml", symptoms: await mlService("/symptoms") }),
  });
  return {
    source: rows.source,
    symptoms: rows.symptoms.map((s) => ({ id: String(s.id), name: String(s.name), common_name: String(s.common_name || s.name) })),
  };
}

export const symptomCheckerRouter = router({
  healthCheck: publicProcedure.query(async () => {
    const works = (check: Promise<unknown>) => check.then(() => true, () => false);
    const [infermedicaUp, mlUp] = await Promise.all([
      infermedicaConfigured() ? works(infermedica("/info")) : false,
      works(mlService("/")),
    ]);
    return { available: infermedicaUp || mlUp };
  }),

  getSymptoms: publicProcedure
    .input(z.object({ age: age.default(30), sex: sex.optional(), search: z.string().max(100).optional() }).optional())
    .query(async ({ input }) => {
      const { source, symptoms } = await listSymptoms({ age: input?.age ?? 30, sex: input?.sex });
      const search = input?.search?.toLowerCase();
      const matches = search ? symptoms.filter((s) => `${s.name} ${s.common_name}`.toLowerCase().includes(search)) : symptoms;
      return { source, symptoms: matches, total: matches.length };
    }),

  /**
   * Turns the names a patient tapped into the ids the live service uses.
   * Fails when any name has no match, because leaving a symptom out could change the advice.
   */
  resolveSymptoms: publicProcedure
    .input(z.object({ names: z.array(z.string().max(100)).min(1).max(20), age, sex }))
    .query(async ({ input }) => {
      const { symptoms } = await listSymptoms(input);
      const byName = new Map(symptoms.flatMap((s) => [[normalize(s.common_name), s.id], [normalize(s.name), s.id]]));
      const ids = input.names.map((name) => byName.get(normalize(name)));
      if (ids.some((id) => !id)) {
        console.error(`[SymptomChecker] ${ids.filter((id) => !id).length} symptom name(s) unknown to the service`);
        throw unavailable();
      }
      return ids as string[];
    }),

  getDiagnosis: publicProcedure.input(patientInput).mutation(({ input }) => diagnose(input)),

  getTriage: publicProcedure.input(patientInput).mutation(({ input }) => triage(input)),

  getConditionDetails: publicProcedure
    .input(z.object({ conditionId: z.string().regex(/^[\w-]{1,100}$/), age: age.default(30), sex: sex.optional() }))
    .query(({ input }) =>
      ask("condition", {
        infermedica: async () => {
          const c = await infermedica(`/conditions/${input.conditionId}?${ageAndSex(input)}`);
          return { source: "infermedica", id: c.id, name: c.name, common_name: c.common_name || c.name, hint: c.extras?.hint ?? null };
        },
        ml: async () => {
          const c = await mlService(`/disease/${encodeURIComponent(input.conditionId.replace(/_/g, " "))}`);
          return { source: "ml", id: input.conditionId, name: c.name, common_name: c.name, hint: c.description ?? null };
        },
      }),
    ),

  // Infermedica only: these have no equivalent in the ML service.
  searchSymptoms: publicProcedure
    .input(z.object({ phrase: z.string().min(2).max(200), age: age.default(30), sex: sex.optional(), maxResults: z.number().int().min(1).max(50).default(10) }))
    .query(({ input }) => {
      const params = ageAndSex(input);
      params.set("phrase", input.phrase);
      params.set("max_results", String(input.maxResults));
      return ask("search", { infermedica: async () => ({ source: "infermedica", results: await infermedica(`/search?${params}`) }) });
    }),

  parseText: publicProcedure
    .input(z.object({ text: z.string().min(3).max(2000), age, sex }))
    .mutation(({ input }) =>
      ask("text parsing", {
        infermedica: async () => {
          const r = await infermedica("/parse", { text: input.text, age: { value: input.age }, sex: input.sex });
          return { source: "infermedica", mentions: r.mentions ?? [], obvious: Boolean(r.obvious) };
        },
      }),
    ),

  getSuggestedSymptoms: publicProcedure.input(patientInput).mutation(({ input }) =>
    ask("suggestions", {
      infermedica: async () => ({ source: "infermedica", suggestions: await infermedica("/suggest", infermedicaCase(input)) }),
    }),
  ),

  explainCondition: publicProcedure
    .input(patientInput.extend({ target: z.string().max(100) }))
    .mutation(({ input }) =>
      ask("explanation", {
        infermedica: async () => ({ source: "infermedica", ...(await infermedica("/explain", { ...infermedicaCase(input), target: input.target })) }),
      }),
    ),

  getRiskFactors: publicProcedure
    .input(z.object({ age: age.default(30), sex: sex.optional() }))
    .query(({ input }) => ask("risk factors", { infermedica: () => infermedica(`/risk_factors?${ageAndSex(input)}`) })),
});
