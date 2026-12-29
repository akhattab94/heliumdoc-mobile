import { Text, TouchableOpacity, View } from "react-native";
import { useRouter } from "expo-router";

export function PrimaryButton({ title, onPress, disabled }: { title: string; onPress: () => void; disabled?: boolean }) {
  return (
    <TouchableOpacity
      accessibilityRole="button"
      className={`rounded-xl px-6 items-center justify-center ${disabled ? "bg-surface border border-border" : "bg-primaryDark"}`}
      style={{ minHeight: 48 }}
      activeOpacity={0.8}
      disabled={disabled}
      onPress={onPress}
    >
      <Text className={`text-base font-semibold ${disabled ? "text-muted" : "text-white"}`}>{title}</Text>
    </TouchableOpacity>
  );
}

/** Shown in place of anything that belongs to a patient until they sign in. */
export function SignInPrompt({ reason }: { reason: string }) {
  const router = useRouter();
  return (
    <View className="bg-surface rounded-2xl p-6 border border-border gap-4">
      <Text className="text-base text-foreground text-center">{reason}</Text>
      <PrimaryButton title="Sign in" onPress={() => router.push({ pathname: "/login", params: { back: "1" } })} />
    </View>
  );
}

export function LoadFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <View accessibilityRole="alert" className="bg-surface rounded-2xl p-6 border border-border gap-4">
      <Text className="text-base text-foreground text-center">We couldn&apos;t load this. Check your connection and try again.</Text>
      <PrimaryButton title="Try again" onPress={onRetry} />
    </View>
  );
}
