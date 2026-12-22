import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Alert, Linking, Pressable, ScrollView, Text, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { SafeAreaView } from "react-native-safe-area-context";

import { AppHeader } from "@/components/AppHeader";
import { daysUntil } from "@/components/ExpireBadge";
import { LyxMascot } from "@/components/LyxMascot";
import { NutritionPanel } from "@/components/NutritionPanel";
import { CookingIndicator, RecipeWizard } from "@/components/RecipeWizard";
import { DefaultTabHeaderRight } from "@/components/TabHeaderActions";
import { useAuth } from "@/context/AuthContext";
import { useWasteScore } from "@/context/WasteScoreContext";
import { ApiError, getRecipeSuggestions, type PrioritizedProduct, type Recipe } from "@/lib/api";
import { TARIFLER_MOOD_IMAGES } from "@/lib/lyxMoodImages";
import { menuCalories } from "@/lib/nutrition";
import {
  DEFAULT_RECIPE_OPTIONS,
  describeRecipeOptions,
  type RecipeOptions,
} from "@/lib/recipeOptions";
import { toAsciiLower } from "@/lib/turkish";

// Bu tarifin, kilerdeki HANGİ ürünün bozulmasını önlemeye yardımcı olduğunu
// bulur — prioritizedProducts backend'de zaten aciliyete göre (en az gün
// kalan önce) sıralı geliyor, bu yüzden tarifin malzemeleriyle eşleşen İLK
// ürün, o tarif için en acil/en anlamlı olanı.
function findUrgentIngredient(recipe: Recipe, prioritizedProducts: PrioritizedProduct[]) {
  const normalizedIngredients = recipe.ingredients.map(toAsciiLower);

  return (
    prioritizedProducts.find((product) => {
      const normalizedProduct = toAsciiLower(product.name);
      return normalizedIngredients.some(
        (ingredient) =>
          ingredient.includes(normalizedProduct) || normalizedProduct.includes(ingredient)
      );
    }) ?? null
  );
}

// "Değerlendirmene yardımcı oluyor" uyarısının gösterileceği en fazla gün.
const URGENT_DAYS = 7;

function isMissingIngredient(ingredient: string, missing: string[]) {
  const normalized = toAsciiLower(ingredient);
  return missing.some((name) => {
    const normalizedName = toAsciiLower(name);
    return normalized.includes(normalizedName) || normalizedName.includes(normalized);
  });
}

function RecipeCard({
  recipe,
  prioritizedProducts,
}: {
  recipe: Recipe;
  prioritizedProducts: PrioritizedProduct[];
}) {
  const urgentProduct = findUrgentIngredient(recipe, prioritizedProducts);
  const missing = recipe.missingIngredients ?? [];
  const daysLeft = urgentProduct ? daysUntil(urgentProduct.effectiveExpireDate) : null;

  return (
    <View className="bg-white dark:bg-[#151F2E] rounded-2xl border border-slate-100/80 dark:border-white/10 p-4 mb-4">
      <View className="flex-row items-center gap-2 mb-1">
        <View className="bg-emerald-50 dark:bg-emerald-500/10 rounded-full px-3 py-1">
          <Text className="text-brand-green text-xs font-semibold">{recipe.category}</Text>
        </View>
        <Text className="text-ink-muted dark:text-slate-400 text-xs">
          {recipe.servings} · {recipe.estimatedTime}
        </Text>
      </View>

      <Text className="text-ink dark:text-white font-semibold text-lg mb-1">{recipe.title}</Text>
      <Text className="text-ink-muted dark:text-slate-400 text-sm mb-3">{recipe.description}</Text>

      {/* Yalnızca gerçekten acil ürünlerde: "sadece 59 gün kaldı!" anlamsız. */}
      {urgentProduct && daysLeft !== null && daysLeft <= URGENT_DAYS ? (
        <View className="bg-amber-50 dark:bg-amber-500/10 rounded-xl px-3 py-2 mb-3 flex-row items-center gap-2">
          <Ionicons name="alarm-outline" size={16} color="#D97706" />
          <Text className="text-amber-700 dark:text-amber-400 text-sm flex-1">
            Bu tarif, "{urgentProduct.name}" ürününü değerlendirmene yardımcı oluyor —{" "}
            {daysLeft <= 0 ? "son kullanma tarihi bugün doluyor" : `sadece ${daysLeft} gün kaldı`}!
          </Text>
        </View>
      ) : null}

      {missing.length > 0 ? (
        <View className="bg-sky-50 dark:bg-sky-500/10 rounded-xl px-3 py-2 mb-3 flex-row items-center gap-2">
          <Ionicons name="cart-outline" size={16} color="#0369A1" />
          <Text className="text-sky-700 dark:text-sky-300 text-sm flex-1">
            Kilerinde olmayanlar: {missing.join(", ")}
          </Text>
        </View>
      ) : null}

      <Text className="text-ink dark:text-white font-semibold text-sm mb-1">Malzemeler</Text>
      {recipe.ingredients.map((ingredient, index) => {
        const isMissing = isMissingIngredient(ingredient, missing);
        return (
          <Text
            key={index}
            className={isMissing ? "text-sky-700 dark:text-sky-300 text-sm" : "text-ink-muted dark:text-slate-400 text-sm"}>
            • {ingredient}
            {isMissing ? "  (eksik)" : ""}
          </Text>
        );
      })}

      {/* Modeller adımları bazen kendileri numaralıyor ("1. ..."); çift numara olmasın. */}
      <Text className="text-ink dark:text-white font-semibold text-sm mt-3 mb-1">Hazırlanışı</Text>
      {recipe.steps.map((step, index) => (
        <Text key={index} className="text-ink-muted dark:text-slate-400 text-sm mb-1">
          {index + 1}. {step.replace(/^\s*\d+\s*[.)-]\s*/, "")}
        </Text>
      ))}

      {recipe.tip ? (
        <View className="bg-amber-50 dark:bg-amber-500/10 rounded-xl px-3 py-2 mt-3">
          <Text className="text-amber-700 dark:text-amber-400 text-sm">💡 {recipe.tip}</Text>
        </View>
      ) : null}

      {recipe.nutrition ? <NutritionPanel nutrition={recipe.nutrition} /> : null}

      {recipe.sourceLink ? (
        <Pressable
          onPress={() => {
            const url = recipe.sourceLink?.url;
            if (url) Linking.openURL(url).catch(() => Alert.alert("Açılamadı", "Bağlantı açılırken bir hata oluştu."));
          }}
          accessibilityRole="link"
          accessibilityLabel={`İlgili gerçek tarif: ${recipe.sourceLink.title}`}
          className="flex-row items-center gap-2 mt-3 active:opacity-70">
          <Ionicons name="link-outline" size={14} color="#047857" />
          <Text className="text-brand-green text-xs flex-1 underline" numberOfLines={1}>
            İlgili gerçek tarif: {recipe.sourceLink.title}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export default function RecipesScreen() {
  const { token } = useAuth();
  const { score: wasteScore } = useWasteScore();
  const [options, setOptions] = useState<RecipeOptions>(DEFAULT_RECIPE_OPTIONS);
  // Sihirbaz ("wizard") ya da sonuçlar ("results"). "Değiştir"e basınca
  // sihirbaz, seçimler korunarak ikinci adımdan açılır.
  const [phase, setPhase] = useState<"wizard" | "results">("wizard");
  const [wizardStep, setWizardStep] = useState<"meal" | "mode">("meal");
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [prioritizedProducts, setPrioritizedProducts] = useState<PrioritizedProduct[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [aiModel, setAiModel] = useState<string | null>(null);
  // Her yeni istekte artar; tarif kartlarının giriş animasyonu yeniden oynasın.
  const [requestId, setRequestId] = useState(0);

  async function handleSuggest(selected: RecipeOptions) {
    if (!token) return;

    setPhase("results");
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const {
        recipes: result,
        prioritizedProducts: products,
        aiModel: model,
      } = await getRecipeSuggestions(token, selected);
      setRecipes(result.recipes);
      setPrioritizedProducts(products);
      setAiModel(model ?? null);
      setRequestId((id) => id + 1);
    } catch (error) {
      setRecipes([]);
      setErrorMessage(
        error instanceof ApiError
          ? error.message
          : "Tarif önerisi alınırken bir hata oluştu."
      );
    } finally {
      setIsLoading(false);
    }
  }

  function editOptions() {
    setWizardStep("mode");
    setPhase("wizard");
  }

  return (
    <>
      <AppHeader
        title="Tarifler"
        left={<LyxMascot moodImages={TARIFLER_MOOD_IMAGES} score={wasteScore} />}
        right={<DefaultTabHeaderRight />}
      />
      <SafeAreaView edges={["bottom"]} className="flex-1 bg-surface dark:bg-[#0B1220]">
        <ScrollView className="flex-1 px-4" contentContainerStyle={{ paddingTop: 16, paddingBottom: 100 }}>
          {phase === "wizard" ? (
            <RecipeWizard
              key={wizardStep}
              options={options}
              onChange={setOptions}
              onSubmit={handleSuggest}
              startStep={wizardStep}
            />
          ) : (
            <>
              <Animated.View entering={FadeInDown} className="flex-row flex-wrap gap-2 mb-3">
                {describeRecipeOptions(options).map((part) => (
                  <View key={part} className="bg-emerald-50 dark:bg-emerald-500/10 rounded-full px-3 py-1">
                    <Text className="text-brand-green text-xs font-semibold">{part}</Text>
                  </View>
                ))}
              </Animated.View>

              <View className="flex-row gap-3 mb-4">
                <Pressable
                  onPress={editOptions}
                  disabled={isLoading}
                  accessibilityRole="button"
                  accessibilityLabel="Seçimleri değiştir"
                  className="flex-1 flex-row items-center justify-center gap-2 border border-brand-green rounded-xl py-3 active:opacity-70 disabled:opacity-40">
                  <Ionicons name="options-outline" size={18} color="#047857" />
                  <Text className="text-brand-green font-semibold">Değiştir</Text>
                </Pressable>
                <Pressable
                  onPress={() => handleSuggest(options)}
                  disabled={isLoading}
                  accessibilityRole="button"
                  accessibilityLabel="Aynı seçimlerle yeni tarifler öner"
                  className="flex-1 flex-row items-center justify-center gap-2 bg-brand-green rounded-xl py-3 active:opacity-80 disabled:opacity-40">
                  <Ionicons name="refresh" size={18} color="white" />
                  <Text className="text-white font-semibold">Yeni tarifler</Text>
                </Pressable>
              </View>

              {isLoading ? (
                <CookingIndicator />
              ) : errorMessage ? (
                <Text className="text-ink-muted dark:text-slate-400 text-center mt-8 px-4">
                  {errorMessage}
                </Text>
              ) : recipes.length === 0 ? (
                <View className="items-center mt-16 gap-3 px-8">
                  <View className="w-20 h-20 rounded-full bg-amber-50 dark:bg-amber-500/10 items-center justify-center">
                    <Ionicons name="sad-outline" size={36} color="#D97706" />
                  </View>
                  <Text className="text-ink dark:text-white font-semibold text-base text-center">
                    Uygun bir tarif bulunamadı
                  </Text>
                  <Text className="text-ink-muted dark:text-slate-400 text-center">
                    Seçimlerini değiştirip ya da kilerine birkaç ürün ekleyip tekrar deneyebilirsin.
                  </Text>
                </View>
              ) : (
                <>
                  {options.meal === "menu" && menuCalories(recipes.map((r) => r.nutrition)) ? (
                    <Animated.View
                      entering={FadeInDown}
                      className="bg-white dark:bg-[#151F2E] border border-slate-100 dark:border-white/10 rounded-2xl px-4 py-3 mb-4 flex-row items-center gap-2">
                      <Text style={{ fontSize: 18 }}>🍽️</Text>
                      <Text className="text-ink dark:text-white text-sm flex-1">
                        Menünün tamamı kişi başı yaklaşık{" "}
                        <Text className="font-semibold">
                          {menuCalories(recipes.map((r) => r.nutrition))} kcal
                        </Text>
                      </Text>
                    </Animated.View>
                  ) : null}
                  {recipes.map((recipe, index) => (
                    <Animated.View
                      key={`${requestId}-${index}`}
                      entering={FadeInDown.delay(index * 120).springify().damping(16)}>
                      <RecipeCard recipe={recipe} prioritizedProducts={prioritizedProducts} />
                    </Animated.View>
                  ))}
                  {aiModel ? (
                    <Text className="text-slate-400 dark:text-slate-500 text-xs text-center mt-1 mb-2">
                      Tarifler yapay zekâ ile üretildi · {aiModel}
                    </Text>
                  ) : null}
                </>
              )}
            </>
          )}
        </ScrollView>
      </SafeAreaView>
    </>
  );
}
