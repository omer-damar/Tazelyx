import { Ionicons } from "@expo/vector-icons";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Linking, Pressable, ScrollView, Text, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { SafeAreaView } from "react-native-safe-area-context";

import { AppHeader } from "@/components/AppHeader";
import { CookedSheet } from "@/components/CookedSheet";
import { daysUntil } from "@/components/ExpireBadge";
import { LyxMascot } from "@/components/LyxMascot";
import { NutritionPanel } from "@/components/NutritionPanel";
import { RescueCelebration } from "@/components/RescueCelebration";
import { CookingIndicator, RecipeWizard } from "@/components/RecipeWizard";
import { DefaultTabHeaderRight } from "@/components/TabHeaderActions";
import { useAuth } from "@/context/AuthContext";
import { useWasteScore } from "@/context/WasteScoreContext";
import {
  addShoppingListItem,
  ApiError,
  deleteSavedRecipe,
  getRecipeSuggestions,
  getSavedRecipes,
  saveRecipe,
  type CookedResult,
  type PrioritizedProduct,
  type Recipe,
  type SavedRecipe,
} from "@/lib/api";
import { formatQuantity } from "@/lib/cooking";
import { KILER_MOOD_IMAGES, TARIFLER_MOOD_IMAGES } from "@/lib/lyxMoodImages";
import { menuCalories } from "@/lib/nutrition";
import {
  DEFAULT_RECIPE_OPTIONS,
  EXPECTED_RECIPE_COUNT,
  describeRecipeOptions,
  strictShortfallMessage,
  type RecipeOptions,
} from "@/lib/recipeOptions";
import { mentionsAsWord, toAsciiLower } from "@/lib/turkish";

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
  return missing.some((name) => mentionsAsWord(ingredient, name));
}

function RecipeCard({
  recipe,
  prioritizedProducts,
  isSaved,
  isCooked,
  onToggleSave,
  onCooked,
  onAddMissing,
}: {
  recipe: Recipe;
  prioritizedProducts: PrioritizedProduct[];
  isSaved: boolean;
  isCooked: boolean;
  onToggleSave: () => void;
  onCooked: () => void;
  onAddMissing: () => void;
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

      <View className="flex-row items-start gap-2 mb-1">
        <Text className="text-ink dark:text-white font-semibold text-lg flex-1">{recipe.title}</Text>
        <Pressable
          onPress={onToggleSave}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={isSaved ? "Kayıtlı tariflerden çıkar" : "Tarifi kaydet"}
          className="active:opacity-60 pt-1">
          <Ionicons name={isSaved ? "heart" : "heart-outline"} size={24} color={isSaved ? "#E11D48" : "#94A3B8"} />
        </Pressable>
      </View>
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
          <Pressable
            onPress={onAddMissing}
            accessibilityRole="button"
            accessibilityLabel="Eksik malzemeleri alışveriş listesine ekle"
            className="bg-sky-600 rounded-lg px-2.5 py-1.5 active:opacity-70">
            <Text className="text-white text-xs font-semibold">Listeye ekle</Text>
          </Pressable>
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

      {/* Aynı tarif yanlışlıkla iki kez kilerden düşülmesin. */}
      <Pressable
        onPress={onCooked}
        disabled={isCooked}
        accessibilityRole="button"
        accessibilityLabel={isCooked ? "Bu tarifin malzemeleri kilerden düşüldü" : "Bu tarifi yaptım, kullandığım ürünleri kilerden düş"}
        className="flex-row items-center justify-center gap-2 bg-emerald-50 dark:bg-emerald-500/10 rounded-xl py-3 mt-4 active:opacity-70">
        <Text style={{ fontSize: 16 }}>{isCooked ? "✅" : "🍳"}</Text>
        <Text className="text-brand-green font-semibold">{isCooked ? "Kilerden düşüldü" : "Bu tarifi yaptım"}</Text>
      </Pressable>
    </View>
  );
}

export default function RecipesScreen() {
  const { token } = useAuth();
  const { score: wasteScore, refresh: refreshWasteScore } = useWasteScore();
  const [options, setOptions] = useState<RecipeOptions>(DEFAULT_RECIPE_OPTIONS);
  // Sihirbaz ("wizard") ya da sonuçlar ("results"). "Değiştir"e basınca
  // sihirbaz, seçimler korunarak ikinci adımdan açılır.
  const [phase, setPhase] = useState<"wizard" | "results" | "saved">("wizard");
  const [wizardStep, setWizardStep] = useState<"meal" | "mode">("meal");
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [prioritizedProducts, setPrioritizedProducts] = useState<PrioritizedProduct[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  // Sunucu 422 döndüyse: AI tarif üretti ama hiçbiri malzeme kuralına uymadı.
  const [noCompliantRecipe, setNoCompliantRecipe] = useState(false);
  const [aiModel, setAiModel] = useState<string | null>(null);
  // Her yeni istekte artar; tarif kartlarının giriş animasyonu yeniden oynasın.
  const [requestId, setRequestId] = useState(0);
  const [savedRecipes, setSavedRecipes] = useState<SavedRecipe[]>([]);
  const [cookingRecipe, setCookingRecipe] = useState<Recipe | null>(null);
  const [cookedTitles, setCookedTitles] = useState<string[]>([]);
  const [rescuedName, setRescuedName] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((message: string) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast(message);
    toastTimer.current = setTimeout(() => setToast(null), 2800);
  }, []);

  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);

  useEffect(() => {
    if (!token) return;
    getSavedRecipes(token)
      .then(({ items }) => setSavedRecipes(items))
      .catch(() => {});
  }, [token]);

  function savedEntryFor(recipe: Recipe) {
    return savedRecipes.find((item) => item.title === recipe.title.trim()) ?? null;
  }

  async function toggleSave(recipe: Recipe) {
    if (!token) return;
    const existing = savedEntryFor(recipe);
    try {
      if (existing) {
        await deleteSavedRecipe(token, existing._id);
        setSavedRecipes((current) => current.filter((item) => item._id !== existing._id));
        showToast("Kayıtlı tariflerden çıkarıldı");
      } else {
        const { item } = await saveRecipe(token, recipe);
        setSavedRecipes((current) => [item, ...current.filter((other) => other._id !== item._id)]);
        showToast("❤️ Tarif kaydedildi");
      }
    } catch (error) {
      showToast(error instanceof ApiError ? error.message : "İşlem yapılamadı.");
    }
  }

  async function addMissingToList(recipe: Recipe) {
    if (!token) return;
    const missing = recipe.missingIngredients ?? [];
    try {
      // Sunucu, listede zaten (alınmamış olarak) bulunan ürünü ikinci kez eklemiyor.
      for (const name of missing) {
        await addShoppingListItem(token, { name });
      }
      showToast(`🛒 ${missing.length} malzeme alışveriş listene eklendi`);
    } catch (error) {
      showToast(error instanceof ApiError ? error.message : "Alışveriş listesine eklenemedi.");
    }
  }

  function handleCooked(result: CookedResult) {
    const cookedTitle = cookingRecipe?.title;
    if (cookedTitle) setCookedTitles((current) => [...current, cookedTitle]);
    setCookingRecipe(null);
    refreshWasteScore();
    const parts = [
      ...result.finished.map((name) => `${name} bitti`),
      ...result.reduced.map((item) => `${item.name}: ${formatQuantity(item.remaining, item.unit)} kaldı`),
    ];
    showToast(parts.length > 0 ? `Kiler güncellendi · ${parts.join(", ")}` : "Kiler güncellendi");
    if (result.rescued.length > 0) setRescuedName(result.rescued[0]);
  }

  // Kayıtlı tariflerde son öneriden kalan aciliyet bilgisi gösterilmez:
  // kiler o günden beri değişmiş olabilir.
  function renderRecipeCard(recipe: Recipe, products: PrioritizedProduct[] = prioritizedProducts) {
    return (
      <RecipeCard
        recipe={recipe}
        prioritizedProducts={products}
        isSaved={!!savedEntryFor(recipe)}
        isCooked={cookedTitles.includes(recipe.title)}
        onToggleSave={() => toggleSave(recipe)}
        onCooked={() => setCookingRecipe(recipe)}
        onAddMissing={() => addMissingToList(recipe)}
      />
    );
  }

  async function handleSuggest(selected: RecipeOptions) {
    if (!token) return;

    setPhase("results");
    setIsLoading(true);
    setErrorMessage(null);
    setNoCompliantRecipe(false);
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
      setNoCompliantRecipe(error instanceof ApiError && error.status === 422);
      setErrorMessage(
        error instanceof ApiError
          ? error.message
          : "Tarif önerisi alınırken bir hata oluştu."
      );
    } finally {
      setIsLoading(false);
    }
  }

  // Sıkı mod dar kilerde az tarif bırakınca tek dokunuşla esnek moda geçiş.
  function retryWithFlexibleMode() {
    const relaxed: RecipeOptions = { ...options, mode: "flexible" };
    setOptions(relaxed);
    handleSuggest(relaxed);
  }

  function renderShortfallNote(count: number) {
    const message = strictShortfallMessage(options, count);
    if (!message) return null;
    return (
      <Animated.View
        entering={FadeInDown}
        className="bg-sky-50 dark:bg-sky-500/10 rounded-2xl px-4 py-3 mb-4">
        <View className="flex-row items-start gap-2">
          <Ionicons name="information-circle-outline" size={20} color="#0284C7" />
          <Text className="text-sky-800 dark:text-sky-200 text-sm flex-1">
            {message} Birkaç eksik malzemeye izin verirsen daha fazla seçenek çıkabilir.
          </Text>
        </View>
        <Pressable
          onPress={retryWithFlexibleMode}
          accessibilityRole="button"
          accessibilityLabel="Birkaç eksik malzemeye izin vererek tekrar dene"
          className="flex-row items-center justify-center gap-2 bg-white dark:bg-white/10 border border-sky-200 dark:border-sky-500/30 rounded-xl py-2.5 mt-3 active:opacity-70">
          <Text style={{ fontSize: 15 }}>🛒</Text>
          <Text className="text-sky-700 dark:text-sky-300 font-semibold text-sm">
            Birkaç eksik olabilir ile tekrar dene
          </Text>
        </Pressable>
      </Animated.View>
    );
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
          {phase === "saved" ? (
            <>
              <Pressable
                onPress={() => setPhase("wizard")}
                accessibilityRole="button"
                accessibilityLabel="Tarif sihirbazına dön"
                className="flex-row items-center gap-1 mb-3 self-start active:opacity-70">
                <Ionicons name="chevron-back" size={16} color="#047857" />
                <Text className="text-brand-green text-sm font-semibold">Yeni tarif öner</Text>
              </Pressable>
              <Text className="text-ink dark:text-white font-semibold text-lg mb-3">❤️ Kayıtlı tariflerim</Text>
              {savedRecipes.length === 0 ? (
                <Text className="text-ink-muted dark:text-slate-400 text-center mt-8 px-4">
                  Henüz kayıtlı tarifin yok. Beğendiğin tariflerde kalbe dokunarak kaydedebilirsin.
                </Text>
              ) : (
                savedRecipes.map((item, index) => (
                  <Animated.View key={item._id} entering={FadeInDown.delay(index * 80)}>
                    {renderRecipeCard(item.recipe, [])}
                  </Animated.View>
                ))
              )}
            </>
          ) : phase === "wizard" ? (
            <>
            {savedRecipes.length > 0 ? (
              <Pressable
                onPress={() => setPhase("saved")}
                accessibilityRole="button"
                accessibilityLabel="Kayıtlı tariflerimi göster"
                className="flex-row items-center gap-2 bg-rose-50 dark:bg-rose-500/10 rounded-xl px-4 py-3 mb-4 active:opacity-70">
                <Ionicons name="heart" size={18} color="#E11D48" />
                <Text className="text-rose-700 dark:text-rose-300 font-semibold flex-1">
                  Kayıtlı tariflerim ({savedRecipes.length})
                </Text>
                <Ionicons name="chevron-forward" size={16} color="#E11D48" />
              </Pressable>
            ) : null}
            <RecipeWizard
              key={wizardStep}
              options={options}
              onChange={setOptions}
              onSubmit={handleSuggest}
              startStep={wizardStep}
            />
            </>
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
                noCompliantRecipe && strictShortfallMessage(options, 0) ? (
                  renderShortfallNote(0)
                ) : (
                  <Text className="text-ink-muted dark:text-slate-400 text-center mt-8 px-4">
                    {errorMessage}
                  </Text>
                )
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
                  {renderShortfallNote(recipes.length)}
                  {/* Eksik menüde "menünün tamamı" toplamı yanıltıcı olur. */}
                  {options.meal === "menu" &&
                  recipes.length === EXPECTED_RECIPE_COUNT &&
                  menuCalories(recipes.map((r) => r.nutrition)) ? (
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
                      {renderRecipeCard(recipe)}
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

        <RescueCelebration
          visible={!!rescuedName}
          productName={rescuedName ?? ""}
          moodImage={KILER_MOOD_IMAGES.harika}
          onHide={() => setRescuedName(null)}
        />

        {toast ? (
          <Animated.View
            entering={FadeInDown}
            pointerEvents="none"
            className="absolute left-4 right-4 bottom-28 bg-slate-900 dark:bg-[#1E293B] dark:border dark:border-white/10 rounded-xl px-4 py-3">
            <Text className="text-white text-sm">{toast}</Text>
          </Animated.View>
        ) : null}
      </SafeAreaView>

      <CookedSheet
        visible={!!cookingRecipe}
        recipe={cookingRecipe}
        token={token}
        onClose={() => setCookingRecipe(null)}
        onDone={handleCooked}
      />
    </>
  );
}
