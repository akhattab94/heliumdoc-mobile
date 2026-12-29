import { useState } from "react";
import { ActivityIndicator, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { ScreenContainer } from "@/components/screen-container";
import { useColors } from "@/hooks/use-colors";
import { trpc } from "@/lib/trpc";
import { formatDay, formatTime } from "@/shared/clinic-time";
import { CURRENCY, priceVisit } from "@/shared/pricing";

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View className="flex-row justify-between py-1.5">
      <Text className={strong ? "text-lg font-bold text-foreground" : "text-base text-muted"}>{label}</Text>
      <Text className={strong ? "text-lg font-bold text-foreground" : "text-base font-medium text-foreground"}>{value}</Text>
    </View>
  );
}

function MainButton({ title, onPress, loading }: { title: string; onPress: () => void; loading?: boolean }) {
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={title}
      className="bg-primaryDark py-4 rounded-xl items-center justify-center"
      style={{ minHeight: 56 }}
      disabled={loading}
      onPress={onPress}
    >
      {loading ? <ActivityIndicator color="#fff" /> : <Text className="text-white text-lg font-semibold">{title}</Text>}
    </TouchableOpacity>
  );
}

export default function BookAppointmentScreen() {
  const colors = useColors();
  const router = useRouter();
  const utils = trpc.useUtils();
  const params = useLocalSearchParams<{ doctorId?: string; date?: string; time?: string }>();
  const doctorId = Number.parseInt(params.doctorId ?? "", 10) || 0;
  const [consultationType, setConsultationType] = useState<"clinic" | "video">("clinic");

  const { data: doctor, isLoading } = trpc.doctors.getById.useQuery({ id: doctorId });
  const session = trpc.authCore.me.useQuery();
  const booking = trpc.appointments.book.useMutation({
    // Refresh the open times either way: ours is now taken, or someone else has just taken it.
    onSettled: () => utils.doctors.getAvailableSlots.invalidate({ doctorId }),
    onSuccess: () => utils.appointments.invalidate(),
    onError: (error) => {
      if (error.data?.code === "UNAUTHORIZED") signIn();
    },
  });

  const when = params.date && params.time ? `${formatDay(params.date)}, ${formatTime(params.time)}` : "";
  const signIn = () => router.push({ pathname: "/login", params: { back: "1" } });
  const chooseTime = () => router.replace({ pathname: "/doctor-profile", params: { id: String(doctorId) } });

  const header = (
    <Stack.Screen
      options={{ headerShown: true, title: "Book Appointment", headerTintColor: "#fff", headerStyle: { backgroundColor: colors.primaryDark } }}
    />
  );

  if (isLoading || !doctor) {
    return (
      <>
        {header}
        <ScreenContainer edges={["left", "right", "bottom"]}>
          <View className="flex-1 items-center justify-center px-6">
            {isLoading ? (
              <ActivityIndicator size="large" color={colors.primary} />
            ) : (
              <>
                <Text className="text-lg font-semibold text-foreground mb-4">We couldn&apos;t find this doctor</Text>
                <MainButton title="Find a doctor" onPress={() => router.replace("/doctor-search")} />
              </>
            )}
          </View>
        </ScreenContainer>
      </>
    );
  }

  if (booking.data) {
    const booked = booking.data;
    return (
      <>
        {header}
        <ScreenContainer edges={["left", "right", "bottom"]}>
          <ScrollView contentContainerStyle={{ padding: 20, gap: 20 }}>
            <View className="items-center pt-6">
              <Ionicons name="checkmark-circle" size={72} color={colors.primary} />
              <Text accessibilityRole="header" className="text-2xl font-bold text-foreground mt-3">Your visit is booked</Text>
            </View>
            <View className="bg-surface rounded-2xl p-5 border border-border">
              <Row label="Doctor" value={doctor.name} />
              <Row label="When" value={`${formatDay(booked.date)}, ${formatTime(booked.startTime)}`} />
              <Row label="Where" value={consultationType === "video" ? "Video call" : (doctor.hospitalName ?? "")} />
              <Row label="Booking number" value={String(booked.id)} />
            </View>
            <Text className="text-base text-foreground">
              Pay {booked.currency} {booked.totalAmount} at the clinic. Nothing has been charged.
            </Text>
            <MainButton title="Done" onPress={() => router.replace("/(tabs)")} />
          </ScrollView>
        </ScreenContainer>
      </>
    );
  }

  const price = priceVisit(doctor, consultationType);
  const types = [
    { id: "clinic" as const, title: "Clinic visit", icon: "business" as const },
    ...(doctor.videoConsultEnabled ? [{ id: "video" as const, title: "Video call", icon: "videocam" as const }] : []),
  ];
  const failed = booking.error && booking.error.data?.code !== "UNAUTHORIZED" ? booking.error : null;

  return (
    <>
      {header}
      <ScreenContainer edges={["left", "right", "bottom"]}>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 16, gap: 16 }}>
          <View className="bg-surface rounded-2xl p-4 border border-border">
            <Text className="text-lg font-bold text-foreground">{doctor.name}</Text>
            <Text className="text-base text-foreground">{doctor.specialtyName}</Text>
            <Text className="text-base text-muted">{doctor.hospitalName}</Text>
          </View>

          <View className="bg-surface rounded-2xl p-4 border border-border">
            <View className="flex-row items-center">
              <Ionicons name="calendar" size={22} color={colors.primary} />
              <Text className="flex-1 ml-3 text-lg font-semibold text-foreground">{when || "No time chosen yet"}</Text>
              <TouchableOpacity accessibilityRole="button" className="px-3 justify-center" style={{ minHeight: 44 }} onPress={chooseTime}>
                <Text className="text-base text-foreground underline">{when ? "Change" : "Choose"}</Text>
              </TouchableOpacity>
            </View>
          </View>

          {types.length > 1 && (
            <View className="flex-row gap-3">
              {types.map(({ id, title, icon }) => {
                const selected = consultationType === id;
                return (
                  <TouchableOpacity
                    key={id}
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                    className={`flex-1 flex-row items-center justify-center py-4 rounded-xl border-2 bg-surface ${selected ? "border-primary" : "border-border"}`}
                    onPress={() => setConsultationType(id)}
                  >
                    <Ionicons name={icon} size={22} color={selected ? colors.primary : colors.muted} />
                    <Text className={`ml-2 text-base text-foreground ${selected ? "font-bold" : ""}`}>{title}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          <View className="bg-surface rounded-2xl p-4 border border-border">
            <Row label="Consultation fee" value={`${CURRENCY} ${price.consultationFee}`} />
            <Row label="Service fee" value={`${CURRENCY} ${price.serviceFee}`} />
            <View className="border-t border-border mt-2 pt-2">
              <Row label="Total" value={`${CURRENCY} ${price.totalAmount}`} strong />
            </View>
            <Text className="text-base text-muted mt-1">You pay at the clinic, not now.</Text>
          </View>

          {failed && (
            <View accessibilityRole="alert" className="border border-error rounded-xl p-4">
              <Text className="text-base text-foreground">
                {failed.data ? failed.message : "We couldn't reach the server. Nothing was booked. Check your connection and try again."}
              </Text>
              {failed.data?.code === "CONFLICT" && (
                <TouchableOpacity accessibilityRole="button" className="justify-center" style={{ minHeight: 44 }} onPress={chooseTime}>
                  <Text className="text-base text-foreground underline">Choose another time</Text>
                </TouchableOpacity>
              )}
            </View>
          )}
        </ScrollView>

        <View className="bg-surface border-t border-border px-4 pt-4 pb-6">
          {!when ? (
            <MainButton title="Choose a time" onPress={chooseTime} />
          ) : session.data === null ? (
            <MainButton title="Sign in to book" onPress={signIn} />
          ) : (
            <MainButton
              title="Confirm booking"
              loading={booking.isPending || session.isLoading}
              onPress={() => booking.mutate({ doctorId, date: params.date!, startTime: params.time!, consultationType })}
            />
          )}
        </View>
      </ScreenContainer>
    </>
  );
}
