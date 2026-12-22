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

  it("birimli ya da virgüllü ondalık yazılmış değerleri de okur", () => {
    expect(
      sanitizeNutrition({ calories: "350 kcal", protein: "20 g", carbs: "30,5 g", fat: "16g" })
    ).toEqual({ calories: 350, protein: 20, carbs: 30.5, fat: 16 });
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
    [{ calories: "yaklaşık", protein: 20, carbs: 30, fat: 10 }],
    [{ calories: "", protein: 20, carbs: 30, fat: 10 }],
    [{ calories: -5, protein: 0, carbs: 0, fat: 0 }],
    [{ calories: 5000, protein: 100, carbs: 500, fat: 200 }],
  ])("eksik ya da aralık dışı değeri reddeder: %j", (value) => {
    expect(sanitizeNutrition(value)).toBeNull();
  });
});

describe("generateRecipeSuggestions yanıt biçimi", () => {
  const recipe = {
    title: "Omlet",
    description: "Kısa",
    category: "Kahvaltılık",
    servings: "1 kişilik",
    ingredients: ["2 yumurta"],
    steps: ["Pişir"],
    estimatedTime: "10 dk",
    tip: "",
    nutrition: { calories: 180, protein: 12, carbs: 1, fat: 14 },
  };

  function loadWithResponse(content) {
    jest.resetModules();
    jest.doMock("../services/aiModelFallback", () => ({
      createChatCompletionAcrossProviders: jest.fn(async () => ({
        choices: [{ message: { content } }],
      })),
      getAiSource: () => null,
      formatAiSource: () => null,
    }));
    return require("../services/recipeAi");
  }

  afterEach(() => jest.dontMock("../services/aiModelFallback"));

  it("tek elemanlı diziye sarılmış yanıtı da kabul eder (gpt-oss-20b)", async () => {
    const { generateRecipeSuggestions } = loadWithResponse(JSON.stringify([{ recipes: [recipe] }]));
    const result = await generateRecipeSuggestions("prompt");
    expect(result.recipes).toHaveLength(1);
    expect(result.recipes[0].nutrition).toEqual({ calories: 180, protein: 12, carbs: 1, fat: 14 });
  });

  it("besin değeri gösterilmeyecekse nedenini loglar", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    const { generateRecipeSuggestions } = loadWithResponse(
      JSON.stringify({ recipes: [{ ...recipe, nutrition: undefined }] })
    );
    const result = await generateRecipeSuggestions("prompt");
    expect(result.recipes[0].nutrition).toBeNull();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("alan yok"));
    warn.mockRestore();
  });
});
