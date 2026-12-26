import { useMemo, useState } from "react";
import { ActivityIndicator, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ScreenContainer } from "@/components/screen-container";
import { CheckerUnavailable, FindDoctorButton, UrgencyCard } from "@/components/urgency-card";
import { useColors } from "@/hooks/use-colors";
import { useHydrated } from "@/hooks/use-hydrated";
import { assessOnDevice } from "@/lib/symptom-assessment";

export default function SymptomResultsScreen() {
  const router = useRouter();
  const hydrated = useHydrated();
  const colors = useColors();
  const params = useLocalSearchParams<{ symptoms?: string }>();
  const [expanded, setExpanded] = useState<string | null>(null);
  const result = useMemo(() => assessOnDevice(params.symptoms), [params.symptoms]);

  if (!hydrated) return <ActivityIndicator className="flex-1" color={colors.primary} />;

  return (
    <ScreenContainer edges={["top", "left", "right", "bottom"]}>
      <View className="px-4 py-3 border-b border-border flex-row items-center">
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Go back"
          className="w-11 h-11 items-center justify-center mr-1"
          onPress={() => router.back()}
        >
          <Ionicons name="arrow-back" size={24} color={colors.foreground} />
        </TouchableOpacity>
        <Text className="text-xl font-bold text-foreground">Your result</Text>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 20, gap: 20 }}>
        {result ? <UrgencyCard urgency={result.urgency} /> : <CheckerUnavailable />}
        {result?.urgency !== "emergency" && <FindDoctorButton />}

        {result && result.urgency !== "emergency" && result.conditions.length > 0 && (
          <View>
            <Text className="text-lg font-bold text-foreground mb-1">What could cause this</Text>
            <Text className="text-base text-muted mb-3">
              Only a doctor can tell you which, if any, you have. Show them this list.
            </Text>
            {result.conditions.map((condition) => {
              const open = expanded === condition.id;
              return (
                <TouchableOpacity
                  key={condition.id}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: open }}
                  className="bg-surface rounded-xl p-4 mb-2 border border-border"
                  onPress={() => setExpanded(open ? null : condition.id)}
                  activeOpacity={0.8}
                >
                  <View className="flex-row items-center">
                    <Text className="flex-1 text-base font-medium text-foreground">{condition.name}</Text>
                    <Ionicons name={open ? "chevron-up" : "chevron-down"} size={20} color={colors.muted} />
                  </View>
                  {open && (
                    <View className="mt-3">
                      <Text className="text-base text-foreground leading-6">{condition.description}</Text>
                      {condition.warningSigns.length > 0 && (
                        <>
                          <Text className="text-base font-semibold text-foreground mt-3">Get help quickly if you notice</Text>
                          {condition.warningSigns.map((sign) => (
                            <Text key={sign} className="text-base text-foreground leading-6">• {sign}</Text>
                          ))}
                        </>
                      )}
                    </View>
                  )}
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        <TouchableOpacity
          accessibilityRole="button"
          className="bg-surface border border-border py-4 rounded-xl items-center"
          onPress={() => router.replace("/(tabs)/symptoms")}
        >
          <Text className="text-foreground font-semibold text-lg">Start a new check</Text>
        </TouchableOpacity>

        <Text className="text-sm text-muted">
          This is general health information. It is not a diagnosis and does not replace a doctor.
        </Text>
      </ScrollView>
    </ScreenContainer>
  );
}
