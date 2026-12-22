// Tarif sihirbazının seçenekleri. Değerler sunucudaki
// receipt-ai/services/recipePrompt.js ile aynı olmalı (meal/mode adları,
// izin verilen süreler, en fazla 8 kişi).

export type MealId = "breakfast" | "soup" | "main" | "salad" | "snack" | "dessert" | "menu" | "any";
export type IngredientMode = "expiring" | "pantry" | "flexible";

export type RecipeOptions = {
  meal: MealId;
  mode: IngredientMode;
  maxMinutes: 15 | 30 | 60 | null;
  servings: number | null;
};

export const MEAL_CHOICES: { id: MealId; emoji: string; label: string }[] = [
  { id: "breakfast", emoji: "🍳", label: "Kahvaltılık" },
  { id: "soup", emoji: "🍲", label: "Çorba" },
  { id: "main", emoji: "🍝", label: "Ana yemek" },
  { id: "salad", emoji: "🥗", label: "Salata / Meze" },
  { id: "snack", emoji: "🥪", label: "Atıştırmalık" },
  { id: "dessert", emoji: "🍰", label: "Tatlı" },
  { id: "menu", emoji: "🍽️", label: "Tam menü" },
  { id: "any", emoji: "🎲", label: "Fark etmez" },
];

export const MODE_CHOICES: { id: IngredientMode; emoji: string; label: string; hint: string }[] = [
  {
    id: "expiring",
    emoji: "⏰",
    label: "Tarihi yaklaşanları kurtar",
    hint: "Önce bozulmak üzere olan ürünleri kullanır",
  },
  {
    id: "pantry",
    emoji: "🏠",
    label: "Sadece kilerimdekiler",
    hint: "Kilerinde olmayan hiçbir malzeme kullanılmaz",
  },
  {
    id: "flexible",
    emoji: "🛒",
    label: "Birkaç eksik olabilir",
    hint: "En fazla 3 eksik malzeme; eksikler işaretlenir",
  },
];

export const TIME_CHOICES: { value: RecipeOptions["maxMinutes"]; label: string }[] = [
  { value: null, label: "Fark etmez" },
  { value: 15, label: "15 dk" },
  { value: 30, label: "30 dk" },
  { value: 60, label: "1 saat" },
];

export const SERVING_CHOICES: { value: number | null; label: string }[] = [
  { value: null, label: "Fark etmez" },
  { value: 1, label: "1" },
  { value: 2, label: "2" },
  { value: 4, label: "4" },
  { value: 6, label: "6" },
];

export const DEFAULT_RECIPE_OPTIONS: RecipeOptions = {
  meal: "any",
  mode: "expiring",
  maxMinutes: null,
  servings: null,
};

export function recipeOptionsQuery(options: RecipeOptions): string {
  const params = [`meal=${options.meal}`, `mode=${options.mode}`];
  if (options.maxMinutes) params.push(`maxMinutes=${options.maxMinutes}`);
  if (options.servings) params.push(`servings=${options.servings}`);
  return params.join("&");
}

export function describeRecipeOptions(options: RecipeOptions): string[] {
  const meal = MEAL_CHOICES.find((choice) => choice.id === options.meal);
  const mode = MODE_CHOICES.find((choice) => choice.id === options.mode);
  const parts: string[] = [];
  if (meal) parts.push(`${meal.emoji} ${meal.label}`);
  if (mode) parts.push(`${mode.emoji} ${mode.label}`);
  if (options.maxMinutes) parts.push(`⏱️ ${options.maxMinutes === 60 ? "1 saat" : `${options.maxMinutes} dk`}`);
  if (options.servings) parts.push(`👥 ${options.servings} kişi`);
  return parts;
}

// Sunucu her istekte 3 tarif ister (bkz. receipt-ai/services/recipePrompt.js).
export const EXPECTED_RECIPE_COUNT = 3;

// Sıkı modlarda (kilerde olmayan malzeme yasak) sunucu, kurala uymayan
// tarifleri eler; kiler dar kalınca 3'ten az tarif gelebilir. Kullanıcıya
// nedenini söyleyen not (esnek modda ya da tam sonuçta null).
export function strictShortfallMessage(options: RecipeOptions, count: number): string | null {
  if (options.mode === "flexible" || count >= EXPECTED_RECIPE_COUNT) return null;
  if (count === 0) return "Kilerindeki ürünler bu seçim için yetmedi.";
  if (options.meal === "menu") {
    return `Kilerin tam bir menü için yetmedi; yalnızca ${count} tarif tamamen kilerindekilerle yapılabiliyor.`;
  }
  return `Kilerindekilerle yalnızca ${count} tarif çıkarabildik.`;
}
