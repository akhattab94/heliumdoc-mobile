import { useState, useRef, useEffect } from "react";
import {
  ScrollView,
  Text,
  View,
  TouchableOpacity,
  TextInput,
  Animated,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { ScreenContainer } from "@/components/screen-container";
import { useColors } from "@/hooks/use-colors";

// Import data
import symptomsData from "@/data/symptoms-database.json";
import { EMERGENCY_NUMBERS, urgencyFromSymptoms, WHEN_TO_CALL } from "@/shared/urgency";

type Message = {
  id: string;
  type: "bot" | "user" | "options" | "body_selector";
  text?: string;
  options?: { id: string; label: string }[];
  selectedOption?: string;
};

// Two messages can be added within the same millisecond, so time alone is not a unique key.
let messageCount = 0;
const nextId = () => String(++messageCount);

type PatientInfo = {
  age: string;
  gender: "male" | "female" | "";
  symptoms: string[];
};

export default function SymptomCheckerChatScreen() {
  const router = useRouter();
  const colors = useColors();
  const scrollViewRef = useRef<ScrollView>(null);
  const fadeAnim = useRef(new Animated.Value(0)).current;

  const [messages, setMessages] = useState<Message[]>([]);
  const [currentStep, setCurrentStep] = useState<"welcome" | "age" | "gender" | "body_region" | "symptoms" | "more_symptoms" | "complete">("welcome");
  const [patientInfo, setPatientInfo] = useState<PatientInfo>({
    age: "",
    gender: "",
    symptoms: [],
  });
  const [inputValue, setInputValue] = useState("");
  const [selectedBodyRegion, setSelectedBodyRegion] = useState<string | null>(null);

  useEffect(() => {
    // Start conversation
    addBotMessage("Hello! I'll ask a few questions about your symptoms and tell you how soon to see a doctor.");
    setTimeout(() => {
      addBotMessage(`This is not a diagnosis. ${WHEN_TO_CALL} ${EMERGENCY_NUMBERS}`);
      setTimeout(() => {
        setCurrentStep("age");
        addBotMessage("Let's start. How old are you?");
      }, 1000);
    }, 1500);
  }, []);

  useEffect(() => {
    Animated.timing(fadeAnim, {
      toValue: 1,
      duration: 300,
      useNativeDriver: true,
    }).start();
  }, [messages]);

  useEffect(() => {
    scrollViewRef.current?.scrollToEnd({ animated: true });
  }, [messages]);

  const addBotMessage = (text: string) => {
    setMessages((prev) => [
      ...prev,
      { id: nextId(), type: "bot", text },
    ]);
  };

  const addUserMessage = (text: string) => {
    // Answering takes the choices away, so a second quick tap cannot count as an answer to the next question.
    setMessages((prev) => [
      ...prev.filter((m) => m.type === "bot" || m.type === "user"),
      { id: nextId(), type: "user", text },
    ]);
  };

  const addOptionsMessage = (options: { id: string; label: string }[]) => {
    setMessages((prev) => [
      ...prev,
      { id: nextId(), type: "options", options },
    ]);
  };

  const addBodySelectorMessage = () => {
    setMessages((prev) => [
      ...prev,
      { id: nextId(), type: "body_selector" },
    ]);
  };

  const handleAgeSubmit = () => {
    if (!inputValue.trim()) return;
    const age = inputValue.trim();
    if (!/^\d{1,3}$/.test(age) || Number(age) > 120) {
      addBotMessage("Please enter your age in years, as a number.");
      return;
    }
    addUserMessage(`${age} years old`);
    setPatientInfo((prev) => ({ ...prev, age }));
    setInputValue("");
    
    setTimeout(() => {
      setCurrentStep("gender");
      addBotMessage("What is your biological sex?");
      addOptionsMessage([
        { id: "male", label: "Male" },
        { id: "female", label: "Female" },
      ]);
    }, 500);
  };

  const handleGenderSelect = (gender: "male" | "female") => {
    addUserMessage(gender === "male" ? "Male" : "Female");
    setPatientInfo((prev) => ({ ...prev, gender }));
    
    setTimeout(() => {
      setCurrentStep("body_region");
      addBotMessage("Where are you experiencing discomfort? Select a body region:");
      addBodySelectorMessage();
    }, 500);
  };

  const handleBodyRegionSelect = (regionId: string) => {
    const region = symptomsData.body_regions.find((r) => r.id === regionId);
    if (!region) return;
    
    setSelectedBodyRegion(regionId);
    addUserMessage(region.name);
    
    setTimeout(() => {
      setCurrentStep("symptoms");
      const regionSymptoms = symptomsData.symptoms.filter((s) => s.region === regionId);
      addBotMessage(`Which symptom do you have? Pick one, and you can add more after.`);
      addOptionsMessage(regionSymptoms.map((s) => ({ id: s.id, label: s.name })));
    }, 500);
  };

  const handleSymptomSelect = (symptomId: string) => {
    const symptom = symptomsData.symptoms.find((s) => s.id === symptomId);
    if (!symptom) return;
    
    const newSymptoms = [...patientInfo.symptoms, symptomId];
    setPatientInfo((prev) => ({ ...prev, symptoms: newSymptoms }));
    addUserMessage(symptom.name);
    if (urgencyFromSymptoms([symptomId]) === "emergency") {
      addBotMessage(`${symptom.name} can be an emergency. Do not finish this check first. ${EMERGENCY_NUMBERS}`);
    }
    
    askForMoreSymptoms(newSymptoms);
  };

  const askForMoreSymptoms = (currentSymptoms: string[]) => {
    setCurrentStep("more_symptoms");
    // Always ask, however many were given: the one left out could be the one that matters.
    setTimeout(() => {
      addBotMessage(currentSymptoms.length === 1 ? "Do you have any other symptoms?" : "Anything else?");
      addOptionsMessage([
        { id: "more_same", label: "Yes, in the same area" },
        { id: "more_different", label: "Yes, in a different area" },
        { id: "no_more", label: "No, that's all" },
      ]);
    }, 500);
  };

  const handleMoreSymptomsChoice = (choice: string) => {
    if (choice === "more_same" && selectedBodyRegion) {
      addUserMessage("Yes, in the same area");
      setCurrentStep("symptoms");
      const regionSymptoms = symptomsData.symptoms
        .filter((s) => s.region === selectedBodyRegion && !patientInfo.symptoms.includes(s.id));
      addBotMessage("Which other symptom do you have?");
      addOptionsMessage(regionSymptoms.map((s) => ({ id: s.id, label: s.name })));
    } else if (choice === "more_different") {
      addUserMessage("Yes, in a different area");
      setCurrentStep("body_region");
      addBotMessage("Select another body region:");
      addBodySelectorMessage();
    } else if (choice === "no_more") {
      addUserMessage("No, that's all");
      showResult();
    }
  };

  const showResult = () => {
    setCurrentStep("complete");
    router.push({ pathname: "/symptom-results", params: { symptoms: JSON.stringify(patientInfo.symptoms) } });
  };

  const resetConversation = () => {
    setMessages([]);
    setCurrentStep("welcome");
    setPatientInfo({ age: "", gender: "", symptoms: [] });
    setSelectedBodyRegion(null);
    
    // Restart conversation
    setTimeout(() => {
      addBotMessage("Hello! I'll ask a few questions about your symptoms and tell you how soon to see a doctor.");
      setTimeout(() => {
        addBotMessage(`This is not a diagnosis. ${WHEN_TO_CALL} ${EMERGENCY_NUMBERS}`);
        setTimeout(() => {
          setCurrentStep("age");
          addBotMessage("Let's start. How old are you?");
        }, 1000);
      }, 1500);
    }, 500);
  };

  const renderMessage = (message: Message, index: number) => {
    const isLastOptionsMessage = message.type === "options" && 
      messages.slice(index + 1).every(m => m.type !== "options");

    if (message.type === "bot") {
      return (
        <View key={message.id} className="flex-row mb-3">
          <View className="w-8 h-8 rounded-full bg-primary items-center justify-center mr-2">
            <Ionicons name="medical" size={16} color="white" />
          </View>
          <View className="flex-1 bg-surface rounded-2xl rounded-tl-sm p-3 max-w-[85%]">
            <Text className="text-foreground text-base leading-6">{message.text}</Text>
          </View>
        </View>
      );
    }

    if (message.type === "user") {
      return (
        <View key={message.id} className="flex-row justify-end mb-3">
          <View className="bg-primary rounded-2xl rounded-tr-sm p-3 max-w-[85%]">
            <Text className="text-white text-base">{message.text}</Text>
          </View>
        </View>
      );
    }

    if (message.type === "options" && isLastOptionsMessage && currentStep !== "complete") {
      return (
        <View key={message.id} className="flex-row flex-wrap gap-2 mb-3 ml-10">
          {message.options?.map((option) => (
            <TouchableOpacity
              key={option.id}
              className="bg-surface border border-border rounded-full px-4 py-3 active:bg-primary/10"
              onPress={() => {
                if (currentStep === "gender") {
                  handleGenderSelect(option.id as "male" | "female");
                } else if (currentStep === "symptoms") {
                  handleSymptomSelect(option.id);
                } else if (currentStep === "more_symptoms") {
                  handleMoreSymptomsChoice(option.id);
                }
              }}
            >
              <Text className="text-foreground">{option.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      );
    }

    if (message.type === "body_selector" && currentStep === "body_region") {
      return (
        <View key={message.id} className="mb-3 ml-10">
          <View className="flex-row flex-wrap gap-2">
            {symptomsData.body_regions.map((region) => (
              <TouchableOpacity
                key={region.id}
                className="bg-surface border border-border rounded-xl p-3 items-center active:bg-primary/10"
                style={{ width: "30%", minWidth: 100 }}
                onPress={() => handleBodyRegionSelect(region.id)}
              >
                <Ionicons
                  name={getBodyRegionIcon(region.id)}
                  size={24}
                  color={colors.primary}
                />
                <Text className="text-foreground text-xs mt-1 text-center">{region.name}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      );
    }

    return null;
  };

  const getBodyRegionIcon = (regionId: string): keyof typeof Ionicons.glyphMap => {
    const iconMap: Record<string, keyof typeof Ionicons.glyphMap> = {
      head: "happy-outline",
      eyes: "eye-outline",
      ears: "ear-outline",
      nose: "water-outline",
      mouth: "chatbubble-outline",
      neck: "body-outline",
      chest: "heart-outline",
      abdomen: "fitness-outline",
      back: "body-outline",
      arms: "hand-left-outline",
      legs: "footsteps-outline",
      skin: "finger-print-outline",
      urinary: "water-outline",
      general: "body-outline",
    };
    return iconMap[regionId] || "body-outline";
  };

  return (
    <ScreenContainer>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        className="flex-1"
        keyboardVerticalOffset={100}
      >
        {/* Header */}
        <View className="px-4 py-3 border-b border-border flex-row items-center">
          <TouchableOpacity
            className="mr-3"
            onPress={() => router.back()}
          >
            <Ionicons name="arrow-back" size={24} color={colors.foreground} />
          </TouchableOpacity>
          <View className="flex-1">
            <Text className="text-xl font-bold text-foreground">Symptom Checker</Text>
            <Text className="text-sm text-muted">Step by step</Text>
          </View>
          <TouchableOpacity
            className="bg-surface p-2 rounded-full"
            onPress={resetConversation}
          >
            <Ionicons name="refresh" size={20} color={colors.muted} />
          </TouchableOpacity>
        </View>

        {/* Chat Messages */}
        <ScrollView
          ref={scrollViewRef}
          className="flex-1 px-4 py-4"
          contentContainerStyle={{ paddingBottom: 20 }}
          showsVerticalScrollIndicator={false}
        >
          <Animated.View style={{ opacity: fadeAnim }}>
            {messages.map((msg, idx) => renderMessage(msg, idx))}
            
          </Animated.View>
        </ScrollView>

        {/* Input Area */}
        {currentStep === "age" && (
          <View className="px-4 py-3 border-t border-border bg-background">
            <View className="flex-row items-center gap-2">
              <TextInput
                className="flex-1 bg-surface border border-border rounded-full px-4 py-3 text-foreground"
                placeholder="Enter your age"
                placeholderTextColor={colors.muted}
                keyboardType="number-pad"
                value={inputValue}
                onChangeText={setInputValue}
                onSubmitEditing={handleAgeSubmit}
                returnKeyType="done"
              />
              <TouchableOpacity
                className="bg-primary w-12 h-12 rounded-full items-center justify-center"
                onPress={handleAgeSubmit}
              >
                <Ionicons name="send" size={20} color="white" />
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* Disclaimer Footer */}
        <View className="px-4 py-2 bg-warning/10">
          <Text className="text-sm text-center text-foreground">
            This tool provides general health information only. It is not a substitute for professional medical advice.
          </Text>
        </View>
      </KeyboardAvoidingView>
    </ScreenContainer>
  );
}
