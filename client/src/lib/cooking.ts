import type { CookedMatch } from "@/lib/api";

// "Bu tarifi yaptım" penceresindeki miktar ayarı: adet ürünler birer birer,
// kg/lt ürünler 100 g / 100 ml adımlarla artırılıp azaltılır.
export function quantityStep(unit: string) {
  return unit === "adet" ? 1 : 0.1;
}

const round3 = (value: number) => Math.round(value * 1000) / 1000;

export function clampQuantity(value: number, available: number) {
  return round3(Math.min(Math.max(value, 0), available));
}

export function stepQuantity(current: number, unit: string, direction: 1 | -1, available: number) {
  return clampQuantity(current + direction * quantityStep(unit), available);
}

// Tarif ölçüsü çevrilemediyse (ör. adet tutulan domates için "100 g") bir
// adımlık makul bir başlangıç verilir; kullanıcı onaylamadan hiçbir şey düşülmez.
export function initialQuantity(match: CookedMatch) {
  if (match.suggestedQuantity !== null && match.suggestedQuantity > 0) {
    return clampQuantity(match.suggestedQuantity, match.available);
  }
  return clampQuantity(quantityStep(match.unit), match.available);
}

// 0.25 kg -> "250 g", 1.5 lt -> "1,5 lt", 3 adet -> "3 adet".
export function formatQuantity(value: number, unit: string) {
  if (unit === "kg" && value < 1) return `${Math.round(value * 1000)} g`;
  if (unit === "lt" && value < 1) return `${Math.round(value * 1000)} ml`;
  const text = Number.isInteger(value) ? String(value) : String(round3(value)).replace(".", ",");
  return `${text} ${unit}`;
}
