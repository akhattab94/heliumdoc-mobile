import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { Stack, useLocalSearchParams } from "expo-router";
import { ScreenContainer } from "@/components/screen-container";
import { CheckerUnavailable, FindDoctorButton, UrgencyCard } from "@/components/urgency-card";
import { useColors } from "@/hooks/use-colors";
import { trpc } from "@/lib/trpc";
import { mostUrgent, symptomId, urgencyFromSymptoms, type Urgency } from "@/shared/urgency";

type Evidence = { id: string; choice_id: "present" | "absent" | "unknown" };
type Question = { text: string; items: { id: string; name: string; choices: { id: string; label: string }[] }[] };
type Condition = { id: string; name: string; common_name: string };

type State =
  | { step: "loading" }
  | { step: "question"; question: Question }
  | { step: "result"; urgency: Urgency; conditions: Condition[] }
  | { step: "unavailable" };

const TITLES = { loading: "Checking", question: "A few questions", result: "Your result", unavailable: "Symptom checker" };

export default function SymptomAnalysisScreen() {
  const colors = useColors();
  const utils = trpc.useUtils();
  const params = useLocalSearchParams<{ symptoms?: string; age?: string; gender?: string }>();
  const names = (params.symptoms ?? "").split(",").filter(Boolean);
  const age = Number.parseInt(params.age ?? "", 10);
  const sex = params.gender === "male" || params.gender === "female" ? params.gender : null;

  const [state, setState] = useState<State>({ step: "loading" });
  const [evidence, setEvidence] = useState<Evidence[]>([]);
  const started = useRef(false);

  const getDiagnosis = trpc.symptomChecker.getDiagnosis.useMutation();
  const getTriage = trpc.symptomChecker.getTriage.useMutation();

  // Some symptoms need emergency care whatever the service says, or when it says nothing.
  const flagged = urgencyFromSymptoms(names.map(symptomId));

  const check = async (next: Evidence[]) => {
    if (!sex) return setState({ step: "unavailable" });
    setEvidence(next);
    setState({ step: "loading" });
    try {
      const diagnosis = await getDiagnosis.mutateAsync({ sex, age, evidence: next });
      if (!diagnosis.should_stop && diagnosis.question?.items?.[0]?.choices?.length) {
        setState({ step: "question", question: diagnosis.question });
        return;
      }
      const triage = await getTriage.mutateAsync({ sex, age, evidence: next });
      setState({
        step: "result",
        urgency: flagged === "see_doctor" ? triage.urgency : mostUrgent(triage.urgency, flagged),
        conditions: diagnosis.conditions,
      });
    } catch {
      setState({ step: "unavailable" });
    }
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      if (!sex || !Number.isInteger(age) || names.length === 0) return setState({ step: "unavailable" });
      try {
        const ids = await utils.symptomChecker.resolveSymptoms.fetch({ names, age, sex });
        await check(ids.map((id) => ({ id, choice_id: "present" })));
      } catch {
        setState({ step: "unavailable" });
      }
    })();
    // Runs once for the symptoms this screen was opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const answer = (id: string, choice: string) =>
    check([...evidence, { id, choice_id: choice === "present" || choice === "absent" ? choice : "unknown" }]);

  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          title: TITLES[state.step],
          headerTintColor: "#fff",
          headerStyle: { backgroundColor: colors.primaryDark },
        }}
      />
      <ScreenContainer edges={["left", "right", "bottom"]}>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 20, gap: 20 }}>
          {flagged === "emergency" && state.step !== "result" && <UrgencyCard urgency="emergency" />}

          {state.step === "loading" && (
            <View className="items-center py-16">
              <ActivityIndicator size="large" color={colors.primary} />
              <Text className="text-lg font-semibold text-foreground mt-4">Checking your symptoms...</Text>
            </View>
          )}

          {state.step === "question" && (
            <View className="bg-surface rounded-2xl p-5 border border-border">
              <Text className="text-lg font-semibold text-foreground mb-4">{state.question.text}</Text>
              {state.question.items[0].choices.map((choice) => (
                <TouchableOpacity
                  key={choice.id}
                  accessibilityRole="button"
                  className="bg-background border border-border rounded-xl p-4 mb-3"
                  onPress={() => answer(state.question.items[0].id, choice.id)}
                >
                  <Text className="text-base text-foreground">{choice.label}</Text>
                </TouchableOpacity>
              ))}
              <TouchableOpacity className="py-3 items-center" onPress={() => answer(state.question.items[0].id, "unknown")}>
                <Text className="text-base text-foreground underline">Skip this question</Text>
              </TouchableOpacity>
            </View>
          )}

          {state.step === "unavailable" && (
            <>
              {flagged !== "emergency" && <CheckerUnavailable />}
              {flagged === "emergency" && (
                <Text className="text-base text-foreground">
                  The rest of the symptom checker is not available right now. Do not wait for it.
                </Text>
              )}
              <FindDoctorButton />
            </>
          )}

          {state.step === "result" && (
            <>
              <UrgencyCard urgency={state.urgency} />
              {state.urgency !== "emergency" && <FindDoctorButton />}
              {state.urgency !== "emergency" && state.conditions.length > 0 && (
                <View>
                  <Text className="text-lg font-bold text-foreground mb-1">What could cause this</Text>
                  <Text className="text-base text-muted mb-3">
                    Only a doctor can tell you which, if any, you have. Show them this list.
                  </Text>
                  {state.conditions.slice(0, 5).map((condition) => (
                    <View key={condition.id} className="bg-surface rounded-xl p-4 mb-2 border border-border">
                      <Text className="text-base text-foreground">{condition.common_name}</Text>
                    </View>
                  ))}
                </View>
              )}
            </>
          )}

          <Text className="text-sm text-muted">
            This is general health information. It is not a diagnosis and does not replace a doctor.
          </Text>
        </ScrollView>
      </ScreenContainer>
    </>
  );
}
