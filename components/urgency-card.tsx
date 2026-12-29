import { Linking, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { EMERGENCY_NUMBERS, URGENCY, WHEN_TO_CALL, type Urgency } from "@/shared/urgency";

/** The main answer of either symptom checker: how soon to get care, and when not to wait. */
export function UrgencyCard({ urgency }: { urgency: Urgency }) {
  const { label, advice, color } = URGENCY[urgency];
  return (
    <View accessibilityRole="alert" className="bg-surface rounded-2xl p-5 border-2" style={{ borderColor: color }}>
      <View className="flex-row items-center mb-2">
        <Ionicons name={urgency === "emergency" ? "alert-circle" : "medical"} size={26} color={color} />
        <Text className="flex-1 text-xl font-bold text-foreground ml-2">{label}</Text>
      </View>
      <Text className="text-base text-foreground leading-6">{advice}</Text>
      {urgency === "emergency" ? <CallButtons /> : <WhenToCall />}
    </View>
  );
}

export function WhenToCall() {
  return (
    <Text className="text-base text-foreground leading-6 mt-3">
      {WHEN_TO_CALL} {EMERGENCY_NUMBERS}
    </Text>
  );
}

export function CallButtons() {
  return (
    <View className="flex-row gap-3 mt-4">
      {[{ number: "999", place: "Qatar" }, { number: "998", place: "UAE" }].map(({ number, place }) => (
        <TouchableOpacity
          key={number}
          accessibilityRole="button"
          accessibilityLabel={`Call ${number} in ${place}`}
          className="flex-1 rounded-xl py-3 items-center"
          style={{ backgroundColor: URGENCY.emergency.color, minHeight: 48 }}
          onPress={() => Linking.openURL(`tel:${number}`)}
        >
          <Text className="text-white font-bold text-base">Call {number} ({place})</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

/** Shown when no real answer exists. It never guesses. */
export function CheckerUnavailable() {
  return (
    <View className="bg-surface rounded-2xl p-5 border border-border">
      <Text className="text-xl font-bold text-foreground mb-2">We can&apos;t check your symptoms right now</Text>
      <Text className="text-base text-foreground leading-6">
        This is a problem on our side. It does not mean your symptoms are not serious.
      </Text>
      <WhenToCall />
      <CallButtons />
    </View>
  );
}

export function FindDoctorButton() {
  const router = useRouter();
  return (
    <TouchableOpacity
      accessibilityRole="button"
      className="bg-primaryDark py-4 rounded-xl flex-row items-center justify-center"
      onPress={() => router.push("/doctor-search")}
    >
      <Ionicons name="search" size={20} color="white" />
      <Text className="text-white font-semibold text-lg ml-2">Find a doctor</Text>
    </TouchableOpacity>
  );
}
