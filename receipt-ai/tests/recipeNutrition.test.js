process.env.GEMINI_API_KEY = process.env.GEMINI_API_KEY || "test-key-not-used";
const { sanitizeNutrition, perServingNutrition } = require("../services/recipeAi");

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

describe("perServingNutrition", () => {
  const total = { calories: 900, protein: 60, carbs: 60, fat: 45 };

  it("tarifin toplamını porsiyon sayısına böler", () => {
    expect(perServingNutrition({ servingCount: 3, servings: "3 kişilik", totalNutrition: total })).toEqual({
      nutrition: { calories: 300, protein: 20, carbs: 20, fat: 15 },
      reason: null,
    });
  });

  it("servingCount yoksa servings metnini okur, aralıkta büyük sayıyı alır", () => {
    expect(perServingNutrition({ servings: "2-3 kişilik", totalNutrition: total }).nutrition).toEqual({
      calories: 300,
      protein: 20,
      carbs: 20,
      fat: 15,
    });
  });

  it("servingCount metin olarak gelse de okunur", () => {
    expect(perServingNutrition({ servingCount: "3", servings: "", totalNutrition: total }).nutrition).not.toBeNull();
  });

  it.each([
    [{ servingCount: 2, servings: "2 kişilik" }, "toplam alanı yok"],
    [{ servings: "birkaç kişilik", totalNutrition: total }, "porsiyon sayısı yok"],
    [{ servingCount: 0, servings: "2 kişilik", totalNutrition: total }, "porsiyon sayısı yok"],
    [{ servingCount: 2.5, servings: "2 kişilik", totalNutrition: total }, "porsiyon sayısı yok"],
    [{ servingCount: 40, servings: "40 kişilik", totalNutrition: total }, "porsiyon sayısı yok"],
  ])("gösterilmeyecekse nedenini verir: %j", (recipe, reason) => {
    expect(perServingNutrition(recipe)).toEqual({ nutrition: null, reason });
  });

  it("porsiyon başına bir ev yemeği için fazla olan değeri göstermez", () => {
    // Gerçek örnek: 2 kişilik, 300 g tavuklu tarifte porsiyon başı 90 g
    // protein (modelin toplamı 180 g demesi gibi). Kalori makrolarla tutarlı
    // olsa da gösterilmemeli.
    const recipe = { servingCount: 2, servings: "2 kişilik", totalNutrition: { calories: 1100, protein: 180, carbs: 20, fat: 42 } };
    expect(perServingNutrition(recipe)).toEqual({ nutrition: null, reason: "protein aralık dışı" });
  });

  it("toplamdaki tutarsız kaloriyi yakalar", () => {
    const recipe = { servingCount: 2, servings: "2 kişilik", totalNutrition: { calories: 1800, protein: 40, carbs: 60, fat: 12 } };
    expect(perServingNutrition(recipe)).toEqual({ nutrition: null, reason: "kalori makrolarla tutarsız" });
  });
});

describe("generateRecipeSuggestions yanıt biçimi", () => {
  const recipe = {
    title: "Omlet",
    description: "Kısa",
    category: "Kahvaltılık",
    servings: "2 kişilik",
    ingredients: ["4 yumurta"],
    steps: ["Pişir"],
    estimatedTime: "10 dk",
    tip: "",
    servingCount: 2,
    totalNutrition: { calories: 360, protein: 24, carbs: 2, fat: 28 },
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

  it("porsiyon başı değeri döner, toplamı ve porsiyon sayısını yanıttan çıkarır", async () => {
    const { generateRecipeSuggestions } = loadWithResponse(JSON.stringify({ recipes: [recipe] }));
    const [result] = (await generateRecipeSuggestions("prompt")).recipes;
    expect(result.nutrition).toEqual({ calories: 180, protein: 12, carbs: 1, fat: 14 });
    expect(result).not.toHaveProperty("totalNutrition");
    expect(result).not.toHaveProperty("servingCount");
  });

  it("besin değeri gösterilmeyecekse nedenini loglar", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    const { generateRecipeSuggestions } = loadWithResponse(
      JSON.stringify({ recipes: [{ ...recipe, totalNutrition: undefined }] })
    );
    const result = await generateRecipeSuggestions("prompt");
    expect(result.recipes[0].nutrition).toBeNull();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("toplam alanı yok"));
    warn.mockRestore();
  });
});
