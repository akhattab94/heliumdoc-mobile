import { useState } from "react";
import { ActivityIndicator, Text, TouchableOpacity, View } from "react-native";
import { useRouter } from "expo-router";
import { LoadFailed, PrimaryButton, SignInPrompt } from "@/components/sign-in-prompt";
import { useColors } from "@/hooks/use-colors";
import { trpc } from "@/lib/trpc";
import { formatDay, formatTime } from "@/shared/clinic-time";
import { CURRENCY } from "@/shared/pricing";

function TextButton({ title, onPress, disabled }: { title: string; onPress: () => void; disabled?: boolean }) {
  return (
    <TouchableOpacity accessibilityRole="button" className="justify-center pr-6" style={{ minHeight: 44 }} disabled={disabled} onPress={onPress}>
      <Text className="text-base text-foreground underline">{title}</Text>
    </TouchableOpacity>
  );
}

/** The signed-in patient's upcoming visits, with a way to cancel each one. */
export function UpcomingVisits() {
  const colors = useColors();
  const router = useRouter();
  const utils = trpc.useUtils();
  const session = trpc.authCore.me.useQuery();
  const visits = trpc.appointments.list.useQuery({ upcoming: true, limit: 20, offset: 0 }, { enabled: !!session.data });
  const [cancelling, setCancelling] = useState<number | null>(null);
  const cancel = trpc.appointments.cancel.useMutation({
    onSuccess: () => {
      setCancelling(null);
      return Promise.all([utils.appointments.invalidate(), utils.doctors.getAvailableSlots.invalidate()]);
    },
  });

  if (session.isLoading || visits.isLoading) return <ActivityIndicator color={colors.primary} />;
  if (session.isError) return <LoadFailed onRetry={() => session.refetch()} />;
  if (!session.data) return <SignInPrompt reason="Sign in to see your visits." />;
  if (visits.isError) return <LoadFailed onRetry={() => visits.refetch()} />;

  const list = visits.data?.appointments ?? [];
  if (list.length === 0) {
    return (
      <View className="bg-surface rounded-2xl p-6 border border-border gap-4">
        <Text className="text-base text-foreground text-center">You have no upcoming visits.</Text>
        <PrimaryButton title="Find a doctor" onPress={() => router.push("/doctor-search")} />
      </View>
    );
  }

  return (
    <View className="gap-3">
      {list.map((visit) => (
        <View key={visit.id} className="bg-surface rounded-2xl p-4 border border-border">
          <Text className="text-lg font-semibold text-foreground">
            {formatDay(new Date(visit.appointmentDate))}, {formatTime(visit.startTime)}
          </Text>
          <Text className="text-base text-foreground">{visit.doctorName}</Text>
          <Text className="text-base text-muted">
            {visit.consultationType === "video" ? "Video call" : visit.hospitalName} · {CURRENCY} {visit.totalAmount}
          </Text>
          {cancelling === visit.id ? (
            <View className="mt-2">
              <Text className="text-base text-foreground">
                {cancel.isError ? "That didn't work, so the visit is still booked. Try again?" : "Cancel this visit?"}
              </Text>
              <View className="flex-row">
                <TextButton title="Yes, cancel it" disabled={cancel.isPending} onPress={() => cancel.mutate({ id: visit.id })} />
                <TextButton title="Keep it" disabled={cancel.isPending} onPress={() => setCancelling(null)} />
              </View>
            </View>
          ) : (
            <TextButton
              title="Cancel visit"
              onPress={() => {
                cancel.reset();
                setCancelling(visit.id);
              }}
            />
          )}
        </View>
      ))}
    </View>
  );
}
