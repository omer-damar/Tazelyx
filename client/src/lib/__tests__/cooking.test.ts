import type { CookedMatch } from "@/lib/api";
import { clampQuantity, formatQuantity, initialQuantity, stepQuantity } from "@/lib/cooking";

const match = (overrides: Partial<CookedMatch>): CookedMatch => ({
  productId: "p",
  name: "Süt",
  unit: "lt",
  available: 1,
  ingredient: "1 su bardağı süt",
  suggestedQuantity: 0.2,
  effectiveExpireDate: null,
  ...overrides,
});

describe("cooking helpers", () => {
  it("adımlar birime göre değişir ve eldekini aşmaz", () => {
    expect(stepQuantity(0.2, "lt", 1, 1)).toBe(0.3);
    expect(stepQuantity(0.95, "kg", 1, 1)).toBe(1);
    expect(stepQuantity(2, "adet", -1, 10)).toBe(1);
    expect(stepQuantity(0, "adet", -1, 10)).toBe(0);
  });

  it("clampQuantity kayan nokta artığını temizler", () => {
    expect(clampQuantity(0.1 + 0.2, 1)).toBe(0.3);
  });

  it("öneri yoksa bir adımlık başlangıç verir", () => {
    expect(initialQuantity(match({ suggestedQuantity: 0.2 }))).toBe(0.2);
    expect(initialQuantity(match({ unit: "adet", available: 6, suggestedQuantity: null }))).toBe(1);
    expect(initialQuantity(match({ unit: "kg", available: 0.05, suggestedQuantity: null }))).toBe(0.05);
  });

  it("miktarı okunur biçimde yazar", () => {
    expect(formatQuantity(0.25, "kg")).toBe("250 g");
    expect(formatQuantity(0.2, "lt")).toBe("200 ml");
    expect(formatQuantity(1.5, "lt")).toBe("1,5 lt");
    expect(formatQuantity(3, "adet")).toBe("3 adet");
  });
});
