import { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  type TextInputProps,
} from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ScreenContainer } from "@/components/screen-container";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { useColors } from "@/hooks/use-colors";
import * as Auth from "@/lib/_core/auth";
import { useHydrated } from "@/hooks/use-hydrated";
import { trpc } from "@/lib/trpc";

type AuthMode = "phone" | "email" | "register";

const COUNTRY_CODES = [
  { code: "+974", country: "Qatar" },
  { code: "+971", country: "UAE" },
];

type SignInResult = {
  sessionToken: string;
  user: {
    id: number;
    openId: string;
    name: string | null;
    email: string | null;
    loginMethod: string | null;
    lastSignedIn: Date;
  };
};

function Field({ label, ...props }: TextInputProps & { label: string }) {
  const colors = useColors();
  return (
    <View>
      <Text className="text-foreground font-medium mb-2">{label}</Text>
      <TextInput
        accessibilityLabel={label}
        className="bg-surface border border-border rounded-xl px-4 py-3 text-foreground text-base"
        placeholderTextColor={colors.muted}
        {...props}
      />
    </View>
  );
}

function SubmitButton({ title, loading, onPress }: { title: string; loading: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={title}
      className="bg-primaryDark py-4 rounded-xl items-center"
      onPress={onPress}
      disabled={loading}
    >
      {loading ? <ActivityIndicator color="#fff" /> : <Text className="text-white font-semibold text-lg">{title}</Text>}
    </TouchableOpacity>
  );
}

export default function LoginScreen() {
  const router = useRouter();
  // "back" returns the patient to what they were doing, such as an unfinished booking.
  const params = useLocalSearchParams<{ back?: string }>();
  const back = useHydrated() && !!params.back;
  const queryClient = useQueryClient();
  const methods = trpc.auth.methods.useQuery();
  const [mode, setMode] = useState<AuthMode>("email");
  const [phone, setPhone] = useState("");
  const [countryCode, setCountryCode] = useState(COUNTRY_CODES[0].code);
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const requestOTP = trpc.auth.requestPhoneOTP.useMutation();
  const verifyOTP = trpc.auth.verifyPhoneOTP.useMutation();
  const loginEmail = trpc.auth.loginWithEmail.useMutation();
  const registerEmail = trpc.auth.registerWithEmail.useMutation();

  const modes: { id: AuthMode; title: string }[] = [
    ...(methods.data?.phone ? [{ id: "phone" as const, title: "Phone" }] : []),
    { id: "email", title: "Email" },
    { id: "register", title: "Register" },
  ];

  const leave = () => (back && router.canGoBack() ? router.back() : router.replace("/(tabs)"));

  // Messages appear on the screen itself: Alert does nothing on the web.
  const run = async (action: () => Promise<void>) => {
    setError("");
    setNotice("");
    setLoading(true);
    try {
      await action();
    } catch (e) {
      const message = e instanceof Error ? e.message : "";
      // Validation errors arrive as JSON, and network errors are written for developers.
      setError(message && !/^[[{]|fetch|network|JSON/i.test(message) ? message : "We couldn't do that. Check your details and connection, then try again.");
    } finally {
      setLoading(false);
    }
  };

  const finish = async ({ sessionToken, user }: SignInResult) => {
    await Auth.setSessionToken(sessionToken);
    await Auth.setUserInfo({
      id: user.id,
      openId: user.openId,
      name: user.name,
      email: user.email,
      loginMethod: user.loginMethod,
      lastSignedIn: new Date(user.lastSignedIn),
    });
    await queryClient.invalidateQueries();
    leave();
  };

  const handleRequestOTP = () => {
    if (phone.replace(/\D/g, "").length < 8) return setError("Enter your phone number.");
    return run(async () => {
      const result = await requestOTP.mutateAsync({ phone, countryCode });
      setOtp("");
      setOtpSent(true);
      setNotice(result.demoOTP ? `Development code: ${result.demoOTP}` : `We sent a code to ${countryCode} ${phone}.`);
    });
  };

  const handleVerifyOTP = () => {
    if (!/^\d{6}$/.test(otp)) return setError("Enter the 6-digit code.");
    return run(async () => finish(await verifyOTP.mutateAsync({ phone, countryCode, otp, name: name || undefined })));
  };

  const handleEmailLogin = () => {
    if (!email || !password) return setError("Enter your email and password.");
    return run(async () => finish(await loginEmail.mutateAsync({ email, password })));
  };

  const handleRegister = () => {
    if (name.trim().length < 2) return setError("Enter your full name.");
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError("Enter a valid email address.");
    if (password.length < 8) return setError("Use a password of at least 8 characters.");
    return run(async () => finish(await registerEmail.mutateAsync({ name, email, password })));
  };

  const changeMode = (next: AuthMode) => {
    setMode(next);
    setOtpSent(false);
    setError("");
    setNotice("");
  };

  return (
    <ScreenContainer edges={["top", "bottom", "left", "right"]}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} className="flex-1">
        <ScrollView contentContainerStyle={{ flexGrow: 1 }} keyboardShouldPersistTaps="handled">
          <View className="flex-1 p-6">
            <View className="items-center mt-8 mb-8">
              <View className="w-20 h-20 rounded-full bg-primary items-center justify-center mb-4">
                <IconSymbol name="heart.fill" size={40} color="#fff" />
              </View>
              <Text className="text-3xl font-bold text-foreground">HealthPlus</Text>
              <Text className="text-muted mt-2">
                {back ? "Sign in to finish your booking" : "Your health, simplified"}
              </Text>
            </View>

            <View className="flex-row bg-surface rounded-xl p-1 mb-6">
              {modes.map(({ id, title }) => (
                <TouchableOpacity
                  key={id}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: mode === id }}
                  className={`flex-1 py-3 rounded-lg ${mode === id ? "bg-primaryDark" : ""}`}
                  onPress={() => changeMode(id)}
                >
                  <Text className={`text-center font-medium ${mode === id ? "text-white" : "text-muted"}`}>{title}</Text>
                </TouchableOpacity>
              ))}
            </View>

            {error ? (
              <View accessibilityRole="alert" className="border border-error rounded-xl px-4 py-3 mb-4">
                <Text className="text-foreground">{error}</Text>
              </View>
            ) : null}
            {notice ? <Text className="text-foreground text-center mb-4">{notice}</Text> : null}

            {mode === "phone" && !otpSent && (
              <View className="gap-4">
                <View className="flex-row gap-2">
                  {COUNTRY_CODES.map(({ code, country }) => (
                    <TouchableOpacity
                      key={code}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: countryCode === code }}
                      className={`flex-1 border rounded-xl px-4 py-3 ${countryCode === code ? "border-primary" : "border-border"}`}
                      onPress={() => setCountryCode(code)}
                    >
                      <Text className={`text-center text-foreground ${countryCode === code ? "font-semibold" : ""}`}>
                        {country} {code}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <Field label="Phone number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" returnKeyType="done" />
                <SubmitButton title="Send code" loading={loading} onPress={handleRequestOTP} />
              </View>
            )}

            {mode === "phone" && otpSent && (
              <View className="gap-4">
                <Field
                  label="6-digit code"
                  value={otp}
                  onChangeText={setOtp}
                  keyboardType="number-pad"
                  autoComplete="one-time-code"
                  maxLength={6}
                  returnKeyType="done"
                />
                <Field label="Your name (optional)" value={name} onChangeText={setName} autoComplete="name" returnKeyType="done" />
                <SubmitButton title="Sign in" loading={loading} onPress={handleVerifyOTP} />
                <TouchableOpacity className="py-3" onPress={() => changeMode("phone")}>
                  <Text className="text-foreground underline text-center">Change number or send a new code</Text>
                </TouchableOpacity>
              </View>
            )}

            {mode === "email" && (
              <View className="gap-4">
                <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" returnKeyType="next" />
                <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" returnKeyType="done" onSubmitEditing={handleEmailLogin} />
                <SubmitButton title="Sign in" loading={loading} onPress={handleEmailLogin} />
              </View>
            )}

            {mode === "register" && (
              <View className="gap-4">
                <Field label="Full name" value={name} onChangeText={setName} autoComplete="name" returnKeyType="next" />
                <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" returnKeyType="next" />
                <Field label="Password (at least 8 characters)" value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" returnKeyType="done" onSubmitEditing={handleRegister} />
                <SubmitButton title="Create account" loading={loading} onPress={handleRegister} />
              </View>
            )}

            <TouchableOpacity className="mt-6 py-3" onPress={leave}>
              <Text className="text-muted text-center">{back ? "Go back" : "Skip for now"}</Text>
            </TouchableOpacity>

            <Text className="text-muted text-sm text-center mt-6">
              By continuing, you agree to our Terms of Service and Privacy Policy
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </ScreenContainer>
  );
}
