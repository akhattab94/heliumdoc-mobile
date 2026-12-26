import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import { ScreenContainer } from "@/components/screen-container";
import { LoadFailed, PrimaryButton, SignInPrompt } from "@/components/sign-in-prompt";
import { useColors } from "@/hooks/use-colors";
import { trpc } from "@/lib/trpc";
import { formatDay } from "@/shared/clinic-time";

export default function RewardsScreen() {
  const colors = useColors();
  const utils = trpc.useUtils();
  const session = trpc.authCore.me.useQuery();
  const signedIn = !!session.data;
  const status = trpc.loyalty.getStatus.useQuery(undefined, { enabled: signedIn });
  const history = trpc.loyalty.getTransactions.useQuery({ limit: 20, offset: 0 }, { enabled: signedIn });
  const rewards = trpc.loyalty.getRewards.useQuery();
  const redeem = trpc.loyalty.redeemReward.useMutation({ onSettled: () => utils.loyalty.invalidate() });

  const queries = [session, rewards, ...(signedIn ? [status, history] : [])];
  const points = status.data?.totalPoints ?? 0;

  return (
    <ScreenContainer edges={["top", "left", "right"]}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 20, paddingBottom: 40, gap: 20 }}>
        <Text accessibilityRole="header" className="text-2xl font-bold text-foreground">Rewards</Text>
        {queries.some((q) => q.isError) ? (
          <LoadFailed onRetry={() => queries.forEach((q) => q.isError && q.refetch())} />
        ) : queries.some((q) => q.isLoading) ? (
          <ActivityIndicator color={colors.primary} />
        ) : (
          <>
            {signedIn ? (
              <View className="bg-surface rounded-2xl p-5 border border-border">
                <Text className="text-base text-muted">Your points</Text>
                <Text className="text-3xl font-bold text-foreground">{points}</Text>
                {status.data?.tier && <Text className="text-base text-foreground">{status.data.tier.name} member</Text>}
              </View>
            ) : (
              <SignInPrompt reason="Sign in to see your points." />
            )}

            {redeem.isSuccess && (
              <View accessibilityRole="alert" className="border border-success rounded-xl p-4">
                <Text className="text-base text-foreground">
                  {redeem.data.message}. Your code is {redeem.data.code}. Use it by {formatDay(new Date(redeem.data.expiresAt))}.
                </Text>
              </View>
            )}
            {redeem.isError && (
              <View accessibilityRole="alert" className="border border-error rounded-xl p-4">
                <Text className="text-base text-foreground">
                  {redeem.error.data ? redeem.error.message : "We couldn't reach the server. Check your points before trying again."}
                </Text>
              </View>
            )}

            <Text className="text-lg font-bold text-foreground">Available rewards</Text>
            {rewards.data?.length ? (
              rewards.data.map((reward) => (
                <View key={reward.id} className="bg-surface rounded-2xl p-5 border border-border gap-3">
                  <View>
                    <Text className="text-lg font-semibold text-foreground">{reward.name}</Text>
                    {reward.description && <Text className="text-base text-muted">{reward.description}</Text>}
                    <Text className="text-base text-foreground">{reward.pointsCost} points</Text>
                  </View>
                  {signedIn && (
                    <PrimaryButton
                      title={points >= reward.pointsCost ? "Redeem" : "Not enough points"}
                      disabled={points < reward.pointsCost || redeem.isPending}
                      onPress={() => redeem.mutate({ rewardId: reward.id })}
                    />
                  )}
                </View>
              ))
            ) : (
              <Text className="text-base text-muted">There are no rewards at the moment.</Text>
            )}

            {!!history.data?.transactions.length && (
              <>
                <Text className="text-lg font-bold text-foreground">Points history</Text>
                <View className="bg-surface rounded-2xl px-5 py-2 border border-border">
                  {history.data.transactions.map((entry) => (
                    <View key={entry.id} className="flex-row justify-between py-3">
                      <View className="flex-1 pr-3">
                        <Text className="text-base text-foreground">{entry.description}</Text>
                        <Text className="text-sm text-muted">{formatDay(new Date(entry.createdAt))}</Text>
                      </View>
                      <Text className="text-base font-semibold text-foreground">{entry.points > 0 ? `+${entry.points}` : entry.points}</Text>
                    </View>
                  ))}
                </View>
              </>
            )}
          </>
        )}
      </ScrollView>
    </ScreenContainer>
  );
}
