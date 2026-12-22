import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import Animated, { FadeIn, FadeInLeft } from "react-native-reanimated";

import type { Nutrition } from "@/lib/api";
import { macroEnergyShares } from "@/lib/nutrition";

const MACROS = [
  { key: "protein", label: "Protein", color: "#0284C7" },
  { key: "carbs", label: "Karbonhidrat", color: "#D97706" },
  { key: "fat", label: "Yağ", color: "#E11D48" },
] as const;

// Tarif kartındaki açılır "Besin değerleri" bölümü. Değerler yapay zekânın
// 1 porsiyon için tahmini; sunucu tutarsız tahminleri zaten eliyor
// (receipt-ai/services/recipeAi.js > sanitizeNutrition).
export function NutritionPanel({ nutrition }: { nutrition: Nutrition }) {
  const [open, setOpen] = useState(false);
  const shares = macroEnergyShares(nutrition);

  return (
    <View className="border border-slate-100 dark:border-white/10 rounded-xl mt-3 overflow-hidden">
      <Pressable
        onPress={() => setOpen((value) => !value)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`Besin değerleri, porsiyon başına yaklaşık ${nutrition.calories} kilokalori`}
        className="flex-row items-center px-3 py-2.5 active:opacity-70">
        <Text style={{ fontSize: 16 }}>🔥</Text>
        <Text className="text-ink dark:text-white font-semibold text-sm ml-2 flex-1">
          Besin değerleri
        </Text>
        <Text className="text-ink-muted dark:text-slate-400 text-sm mr-2">
          ~{nutrition.calories} kcal / porsiyon
        </Text>
        <Ionicons name={open ? "chevron-up" : "chevron-down"} size={16} color="#94a3b8" />
      </Pressable>

      {open ? (
        <Animated.View entering={FadeIn.duration(200)} className="px-3 pb-3">
          {MACROS.map((macro, index) => (
            <View key={macro.key} className="mt-2">
              <View className="flex-row justify-between mb-1">
                <Text className="text-ink dark:text-slate-200 text-xs font-semibold">{macro.label}</Text>
                <Text className="text-ink-muted dark:text-slate-400 text-xs">
                  {nutrition[macro.key]} g · %{shares[macro.key]} enerji
                </Text>
              </View>
              <View className="h-2 rounded-full bg-slate-100 dark:bg-white/10 overflow-hidden">
                <Animated.View
                  entering={FadeInLeft.delay(index * 90).duration(350)}
                  style={{
                    width: `${Math.max(shares[macro.key], 2)}%`,
                    height: "100%",
                    borderRadius: 999,
                    backgroundColor: macro.color,
                  }}
                />
              </View>
            </View>
          ))}
          <Text className="text-slate-400 dark:text-slate-500 text-xs mt-3">
            1 porsiyon için yapay zekâ tahminidir, kesin değildir.
          </Text>
        </Animated.View>
      ) : null}
    </View>
  );
}
