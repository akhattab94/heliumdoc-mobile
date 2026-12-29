import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import { ScreenContainer } from "@/components/screen-container";
import { LoadFailed, SignInPrompt } from "@/components/sign-in-prompt";
import { useColors } from "@/hooks/use-colors";
import { trpc } from "@/lib/trpc";
import { formatDay } from "@/shared/clinic-time";

const STATUS = { pending: "Waiting", accepted: "Accepted", completed: "Completed", cancelled: "Cancelled", expired: "Expired" };
const URGENCY = { routine: "Routine", urgent: "Urgent", emergency: "Emergency" };

function Line({ label, value }: { label: string; value: string }) {
  return (
    <View className="mt-3">
      <Text className="text-sm text-muted">{label}</Text>
      <Text className="text-base text-foreground">{value}</Text>
    </View>
  );
}

export default function ReferralsScreen() {
  const colors = useColors();
  const session = trpc.authCore.me.useQuery();
  const referrals = trpc.referrals.list.useQuery({ limit: 50, offset: 0 }, { enabled: !!session.data });
  const list = referrals.data?.referrals ?? [];

  return (
    <ScreenContainer edges={["top", "left", "right"]}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 20, paddingBottom: 40, gap: 16 }}>
        <Text accessibilityRole="header" className="text-2xl font-bold text-foreground">Referrals</Text>
        {session.isLoading || referrals.isLoading ? (
          <ActivityIndicator color={colors.primary} />
        ) : session.isError || referrals.isError ? (
          <LoadFailed onRetry={() => (session.isError ? session.refetch() : referrals.refetch())} />
        ) : !session.data ? (
          <SignInPrompt reason="Sign in to see referrals from your doctors." />
        ) : list.length === 0 ? (
          <View className="bg-surface rounded-2xl p-6 border border-border">
            <Text className="text-base text-foreground text-center">
              You have no referrals. When a doctor refers you to another doctor, it will show here.
            </Text>
          </View>
        ) : (
          list.map((referral) => (
            <View key={referral.id} className="bg-surface rounded-2xl p-5 border border-border">
              <Text className="text-lg font-semibold text-foreground">{referral.specialtyName}</Text>
              <Text className="text-base text-muted">
                {STATUS[referral.status]} · {URGENCY[referral.urgency]} · {formatDay(new Date(referral.createdAt))}
              </Text>
              <Line label="From" value={`${referral.fromDoctorName}, ${referral.fromHospitalName}`} />
              <Line label="To" value={`${referral.toDoctorName}, ${referral.toHospitalName}`} />
              <Line label="Reason" value={referral.reason} />
            </View>
          ))
        )}
      </ScrollView>
    </ScreenContainer>
  );
}
