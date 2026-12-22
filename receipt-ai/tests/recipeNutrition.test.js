process.env.GEMINI_API_KEY = process.env.GEMINI_API_KEY || "test-key-not-used";
const { sanitizeNutrition } = require("../services/recipeAi");

describe("sanitizeNutrition", () => {
  it("tutarlı bir tahmini yuvarlayarak kabul eder", () => {
    // 4*30 + 4*45.2 + 9*18.04 ≈ 463
    expect(sanitizeNutrition({ calories: 470.4, protein: 30, carbs: 45.24, fat: 18.04 })).toEqual({
      calories: 470,
      protein: 30,
      carbs: 45.2,
      fat: 18,
    });
  });

  it("sayı olarak gelen metinleri de kabul eder", () => {
    expect(sanitizeNutrition({ calories: "200", protein: "10", carbs: "20", fat: "8" })).not.toBeNull();
  });

  it("kalori makrolarla tutarsızsa göstermez", () => {
    // makrolardan ≈ 260 kcal, bildirilen 900
    expect(sanitizeNutrition({ calories: 900, protein: 20, carbs: 30, fat: 6 })).toBeNull();
  });

  it.each([
    [null],
    [undefined],
    ["350 kcal"],
    [{ calories: 300, protein: 20, carbs: 30 }],
    [{ calories: -5, protein: 0, carbs: 0, fat: 0 }],
    [{ calories: 5000, protein: 100, carbs: 500, fat: 200 }],
  ])("eksik ya da aralık dışı değeri reddeder: %j", (value) => {
    expect(sanitizeNutrition(value)).toBeNull();
  });
});
