import type { Nutrition } from "./api";

// Her makronun toplam enerjideki payı (%), 4/4/9 kcal/g ile. Yuvarlama
// yüzünden toplam 99-101 olabilir; çubuklar için yeterli.
export function macroEnergyShares(nutrition: Nutrition) {
  const protein = nutrition.protein * 4;
  const carbs = nutrition.carbs * 4;
  const fat = nutrition.fat * 9;
  const total = protein + carbs + fat;
  if (total <= 0) return { protein: 0, carbs: 0, fat: 0 };
  return {
    protein: Math.round((protein / total) * 100),
    carbs: Math.round((carbs / total) * 100),
    fat: Math.round((fat / total) * 100),
  };
}

// Tam menüde tüm tabakların porsiyon başı kalorisinin toplamı; besin değeri
// eksik tarif varsa toplam yanıltıcı olur, o yüzden null.
export function menuCalories(nutritions: (Nutrition | null | undefined)[]) {
  if (nutritions.length === 0 || nutritions.some((n) => !n)) return null;
  return nutritions.reduce((sum, n) => sum + (n as Nutrition).calories, 0);
}
