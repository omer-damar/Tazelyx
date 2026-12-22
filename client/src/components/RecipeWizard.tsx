import { Ionicons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import Animated, {
  FadeInDown,
  FadeOut,
  SlideInLeft,
  SlideInRight,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";

import {
  MEAL_CHOICES,
  MODE_CHOICES,
  SERVING_CHOICES,
  TIME_CHOICES,
  type RecipeOptions,
} from "@/lib/recipeOptions";

type Step = "meal" | "mode";

// Seçilince hafifçe büyüyüp geri oturan kart. Liste ilk açıldığında kartlar
// sırayla aşağıdan kayarak gelir (index'e göre gecikme).
function ChoiceCard({
  index,
  selected,
  onPress,
  accessibilityLabel,
  className,
  children,
}: {
  index: number;
  selected: boolean;
  onPress: () => void;
  accessibilityLabel: string;
  className: string;
  children: React.ReactNode;
}) {
  const scale = useSharedValue(1);
  const animatedStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  function handlePress() {
    scale.value = withSequence(withTiming(1.06, { duration: 110 }), withSpring(1));
    onPress();
  }

  return (
    // Giriş animasyonu dış katmanda, basınca büyüme iç katmanda: ikisi aynı
    // görünümde olunca Reanimated transform'u ezebileceği uyarısı veriyor.
    <Animated.View entering={FadeInDown.delay(index * 55).springify().damping(16)}>
      <Animated.View style={animatedStyle}>
      <Pressable
        onPress={handlePress}
        accessibilityRole="button"
        accessibilityState={{ selected }}
        accessibilityLabel={accessibilityLabel}
        className={`${className} ${
          selected
            ? "border-brand-green bg-emerald-50 dark:bg-emerald-500/15"
            : "border-slate-100 dark:border-white/10 bg-white dark:bg-[#151F2E]"
        } border-2 rounded-2xl active:opacity-80`}>
        {children}
      </Pressable>
      </Animated.View>
    </Animated.View>
  );
}

function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      className={`rounded-full px-3 py-1.5 border ${
        selected
          ? "bg-brand-green border-brand-green"
          : "border-slate-200 dark:border-white/15 bg-white dark:bg-[#151F2E]"
      } active:opacity-70`}>
      <Text className={`text-sm ${selected ? "text-white font-semibold" : "text-ink-muted dark:text-slate-300"}`}>
        {label}
      </Text>
    </Pressable>
  );
}

export function RecipeWizard({
  options,
  onChange,
  onSubmit,
  startStep = "meal",
}: {
  options: RecipeOptions;
  onChange: (options: RecipeOptions) => void;
  onSubmit: (options: RecipeOptions) => void;
  startStep?: Step;
}) {
  const [step, setStep] = useState<Step>(startStep);
  const [direction, setDirection] = useState<"forward" | "back">("forward");

  function goTo(next: Step) {
    setDirection(next === "mode" ? "forward" : "back");
    setStep(next);
  }

  const entering = direction === "forward" ? SlideInRight.springify().damping(18) : SlideInLeft.springify().damping(18);

  if (step === "meal") {
    return (
      <Animated.View key="meal" entering={entering} exiting={FadeOut.duration(120)}>
        <Text className="text-ink dark:text-white font-semibold text-lg mb-1">Hangi öğün için tarif istersin?</Text>
        <Text className="text-ink-muted dark:text-slate-400 text-sm mb-4">Bir seçim yap, gerisini birlikte ayarlayalım.</Text>
        <View className="flex-row flex-wrap -mx-1.5">
          {MEAL_CHOICES.map((choice, index) => (
            <View key={choice.id} className="w-1/2 p-1.5">
              <ChoiceCard
                index={index}
                selected={options.meal === choice.id}
                accessibilityLabel={choice.label}
                onPress={() => {
                  onChange({ ...options, meal: choice.id });
                  // Kartın büyüme animasyonu görünsün diye kısa bir bekleme.
                  setTimeout(() => goTo("mode"), 180);
                }}
                className="items-center py-5">
                <Text style={{ fontSize: 34 }}>{choice.emoji}</Text>
                <Text className="text-ink dark:text-white font-semibold mt-2">{choice.label}</Text>
              </ChoiceCard>
            </View>
          ))}
        </View>
      </Animated.View>
    );
  }

  return (
    <Animated.View key="mode" entering={entering} exiting={FadeOut.duration(120)}>
      <Pressable
        onPress={() => goTo("meal")}
        accessibilityRole="button"
        accessibilityLabel="Öğün seçimine dön"
        className="flex-row items-center gap-1 mb-2 self-start active:opacity-70">
        <Ionicons name="chevron-back" size={16} color="#047857" />
        <Text className="text-brand-green text-sm font-semibold">
          {MEAL_CHOICES.find((choice) => choice.id === options.meal)?.emoji}{" "}
          {MEAL_CHOICES.find((choice) => choice.id === options.meal)?.label}
        </Text>
      </Pressable>

      <Text className="text-ink dark:text-white font-semibold text-lg mb-3">Malzemeler nereden gelsin?</Text>
      {MODE_CHOICES.map((choice, index) => (
        <View key={choice.id} className="mb-3">
          <ChoiceCard
            index={index}
            selected={options.mode === choice.id}
            accessibilityLabel={`${choice.label}. ${choice.hint}`}
            onPress={() => onChange({ ...options, mode: choice.id })}
            className="flex-row items-center px-4 py-3.5 gap-3">
            <Text style={{ fontSize: 26 }}>{choice.emoji}</Text>
            <View className="flex-1">
              <Text className="text-ink dark:text-white font-semibold">{choice.label}</Text>
              <Text className="text-ink-muted dark:text-slate-400 text-xs mt-0.5">{choice.hint}</Text>
            </View>
            {options.mode === choice.id ? (
              <Ionicons name="checkmark-circle" size={22} color="#047857" />
            ) : null}
          </ChoiceCard>
        </View>
      ))}

      <Animated.View entering={FadeInDown.delay(200)}>
        <Text className="text-ink dark:text-white font-semibold text-sm mt-1 mb-2">⏱️ En fazla ne kadar sürsün?</Text>
        <View className="flex-row flex-wrap gap-2 mb-4">
          {TIME_CHOICES.map((choice) => (
            <Chip
              key={choice.label}
              label={choice.label}
              selected={options.maxMinutes === choice.value}
              onPress={() => onChange({ ...options, maxMinutes: choice.value })}
            />
          ))}
        </View>

        <Text className="text-ink dark:text-white font-semibold text-sm mb-2">👥 Kaç kişilik?</Text>
        <View className="flex-row flex-wrap gap-2 mb-5">
          {SERVING_CHOICES.map((choice) => (
            <Chip
              key={choice.label}
              label={choice.label}
              selected={options.servings === choice.value}
              onPress={() => onChange({ ...options, servings: choice.value })}
            />
          ))}
        </View>

        <Pressable
          onPress={() => onSubmit(options)}
          accessibilityRole="button"
          accessibilityLabel="Tarifleri getir"
          className="bg-brand-green rounded-xl py-4 items-center active:opacity-80">
          <Text className="text-white text-base font-semibold">Tarifleri Getir ✨</Text>
        </Pressable>
      </Animated.View>
    </Animated.View>
  );
}

// Tarifler hazırlanırken zıplayan tencere.
export function CookingIndicator() {
  const offset = useSharedValue(0);
  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: offset.value }, { rotate: `${offset.value * -0.8}deg` }],
  }));

  useEffect(() => {
    offset.value = withRepeat(
      withSequence(withTiming(-14, { duration: 320 }), withSpring(0, { damping: 6 })),
      -1
    );
  }, [offset]);

  return (
    <View className="items-center mt-16 gap-3 px-8">
      <Animated.Text style={[{ fontSize: 52 }, animatedStyle]}>🍲</Animated.Text>
      <Text className="text-ink-muted dark:text-slate-400 text-center">
        Tarifler hazırlanıyor, biraz sürebilir...
      </Text>
    </View>
  );
}
