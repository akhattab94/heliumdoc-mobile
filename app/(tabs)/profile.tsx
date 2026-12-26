import { useState } from "react";
import { ActivityIndicator, ScrollView, Switch, Text, TouchableOpacity, View } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { ScreenContainer } from "@/components/screen-container";
import { LoadFailed, SignInPrompt } from "@/components/sign-in-prompt";
import { UpcomingVisits } from "@/components/upcoming-visits";
import { useAuth } from "@/hooks/use-auth";
import { useColors } from "@/hooks/use-colors";
import { useThemeContext } from "@/lib/theme-provider";
import { trpc } from "@/lib/trpc";

export default function ProfileScreen() {
  const colors = useColors();
  const queryClient = useQueryClient();
  const { colorScheme, setColorScheme } = useThemeContext();
  const { logout } = useAuth({ autoFetch: false });
  const [signingOut, setSigningOut] = useState(false);
  const session = trpc.authCore.me.useQuery();
  const user = session.data;

  const signOut = async () => {
    setSigningOut(true);
    await logout();
    // Drops everything loaded for this patient, so the next person on this phone cannot see it.
    await queryClient.resetQueries();
    setSigningOut(false);
  };

  return (
    <ScreenContainer edges={["top", "left", "right"]}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 20, paddingBottom: 40, gap: 24 }}>
        <Text accessibilityRole="header" className="text-2xl font-bold text-foreground">Profile</Text>

        {session.isLoading ? (
          <ActivityIndicator color={colors.primary} />
        ) : session.isError ? (
          <LoadFailed onRetry={() => session.refetch()} />
        ) : !user ? (
          <SignInPrompt reason="Sign in to see your details and your visits." />
        ) : (
          <>
            <View className="bg-surface rounded-2xl p-5 border border-border">
              <Text className="text-xl font-bold text-foreground">{user.name || "Patient"}</Text>
              {user.email && <Text className="text-base text-muted">{user.email}</Text>}
              {user.phone && <Text className="text-base text-muted">{user.phone}</Text>}
            </View>
            <View>
              <Text className="text-lg font-bold text-foreground mb-3">Upcoming visits</Text>
              <UpcomingVisits />
            </View>
          </>
        )}

        <View className="bg-surface rounded-2xl px-5 py-3 border border-border flex-row items-center justify-between">
          <Text className="text-base text-foreground">Dark mode</Text>
          <Switch
            accessibilityLabel="Dark mode"
            value={colorScheme === "dark"}
            onValueChange={(on) => setColorScheme(on ? "dark" : "light")}
            trackColor={{ false: colors.border, true: colors.primary }}
            thumbColor="#fff"
          />
        </View>

        {user && (
          <TouchableOpacity
            accessibilityRole="button"
            className="border border-border rounded-xl items-center justify-center bg-surface"
            style={{ minHeight: 48 }}
            disabled={signingOut}
            onPress={signOut}
          >
            <Text className="text-base font-semibold text-foreground">{signingOut ? "Signing out..." : "Sign out"}</Text>
          </TouchableOpacity>
        )}
      </ScrollView>
    </ScreenContainer>
  );
}
