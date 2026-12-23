process.env.GEMINI_API_KEY = process.env.GEMINI_API_KEY || "test-key-not-used";
const { sanitizeNutrition, perServingNutrition, totalFromBreakdown } = require("../services/recipeAi");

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

describe("totalFromBreakdown", () => {
  const rice = { item: "pirinç", grams: 150, calories: 540, protein: 10, carbs: 120, fat: 1 };
  const oil = { item: "sıvı yağ", grams: 20, calories: 180, protein: 0, carbs: 0, fat: 20 };
  const water = { item: "su", grams: 300, calories: 0, protein: 0, carbs: 0, fat: 0 };

  it("malzeme satırlarını toplar", () => {
    expect(totalFromBreakdown([rice, oil, water])).toEqual({
      total: { calories: 720, protein: 10, carbs: 120, fat: 21 },
      reason: null,
    });
  });

  it("metin olarak gelen değerleri de okur", () => {
    const row = { item: "yağ", grams: "20 g", calories: "180 kcal", protein: "0", carbs: "0", fat: "20" };
    expect(totalFromBreakdown([row]).total).toEqual({ calories: 180, protein: 0, carbs: 0, fat: 20 });
  });

  it("gram bilgisi olmayan satırı yine de toplar", () => {
    const { grams, ...noGrams } = oil;
    expect(totalFromBreakdown([noGrams]).total.calories).toBe(180);
  });

  it.each([
    [undefined, "döküm yok"],
    [[], "döküm yok"],
    [{ calories: 500 }, "döküm yok"],
    [[rice, null], "2. satır geçersiz"],
    [[rice, { ...oil, fat: undefined }], "2. satırda fat geçersiz"],
    [[{ ...rice, protein: "biraz" }], "1. satırda protein geçersiz"],
    [[{ ...rice, carbs: -4 }], "1. satırda carbs geçersiz"],
    // 10 g yağa 900 kcal: birim hatası
    [[{ ...oil, grams: 10, calories: 900 }], "1. satırda kalori gramına göre fazla"],
  ])("bozuk satır varsa dökümün tamamını reddeder: %j", (breakdown, reason) => {
    expect(totalFromBreakdown(breakdown)).toEqual({ total: null, reason });
  });
});

describe("perServingNutrition", () => {
  // Toplam: 900 kcal, 60 g protein, 60 g karbonhidrat, 45 g yağ
  const breakdown = [
    { item: "tavuk", grams: 300, calories: 495, protein: 60, carbs: 0, fat: 27 },
    { item: "patates", grams: 300, calories: 240, protein: 0, carbs: 60, fat: 0 },
    { item: "zeytinyağı", grams: 20, calories: 165, protein: 0, carbs: 0, fat: 18 },
  ];

  it("malzemelerin toplamını porsiyon sayısına böler", () => {
    expect(perServingNutrition({ servingCount: 3, servings: "3 kişilik", nutritionBreakdown: breakdown })).toEqual({
      nutrition: { calories: 300, protein: 20, carbs: 20, fat: 15 },
      reason: null,
    });
  });

  it("servingCount yoksa servings metnini okur, aralıkta büyük sayıyı alır", () => {
    expect(perServingNutrition({ servings: "2-3 kişilik", nutritionBreakdown: breakdown }).nutrition).toEqual({
      calories: 300,
      protein: 20,
      carbs: 20,
      fat: 15,
    });
  });

  it("servingCount metin olarak gelse de okunur", () => {
    expect(perServingNutrition({ servingCount: "3", servings: "", nutritionBreakdown: breakdown }).nutrition).not.toBeNull();
  });

  it.each([
    [{ servingCount: 2, servings: "2 kişilik" }, "döküm yok"],
    [{ servingCount: 2, servings: "2 kişilik", nutritionBreakdown: [null] }, "1. satır geçersiz"],
    [{ servings: "birkaç kişilik", nutritionBreakdown: breakdown }, "porsiyon sayısı yok"],
    [{ servingCount: 0, servings: "2 kişilik", nutritionBreakdown: breakdown }, "porsiyon sayısı yok"],
    [{ servingCount: 2.5, servings: "2 kişilik", nutritionBreakdown: breakdown }, "porsiyon sayısı yok"],
    [{ servingCount: 40, servings: "40 kişilik", nutritionBreakdown: breakdown }, "porsiyon sayısı yok"],
  ])("gösterilmeyecekse nedenini verir: %j", (recipe, reason) => {
    expect(perServingNutrition(recipe)).toEqual({ nutrition: null, reason });
  });

  it("porsiyon başına bir ev yemeği için fazla olan değeri göstermez", () => {
    // Gerçek örnek: 2 kişilik, 300 g tavuklu tarifte porsiyon başı 90 g
    // protein. Kalori makrolarla tutarlı olsa da gösterilmemeli.
    const recipe = {
      servingCount: 2,
      servings: "2 kişilik",
      nutritionBreakdown: [{ item: "tavuk", grams: 800, calories: 1100, protein: 180, carbs: 20, fat: 42 }],
    };
    expect(perServingNutrition(recipe)).toEqual({ nutrition: null, reason: "protein aralık dışı" });
  });

  it("satırlardaki tutarsız kaloriyi yakalar", () => {
    const recipe = {
      servingCount: 2,
      servings: "2 kişilik",
      nutritionBreakdown: [{ item: "makarna", grams: 500, calories: 1800, protein: 40, carbs: 60, fat: 12 }],
    };
    expect(perServingNutrition(recipe)).toEqual({ nutrition: null, reason: "kalori makrolarla tutarsız" });
  });
});

describe("generateRecipeSuggestions yanıt biçimi", () => {
  const recipe = {
    title: "Omlet",
    description: "Kısa",
    category: "Kahvaltılık",
    servings: "2 kişilik",
    ingredients: ["4 yumurta", "1 yemek kaşığı tereyağı"],
    steps: ["Pişir"],
    estimatedTime: "10 dk",
    tip: "",
    servingCount: 2,
    nutritionBreakdown: [
      { item: "yumurta", grams: 200, calories: 288, protein: 24, carbs: 2, fat: 20 },
      { item: "tereyağı", grams: 10, calories: 72, protein: 0, carbs: 0, fat: 8 },
    ],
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

  it("porsiyon başı değeri döner, dökümü ve porsiyon sayısını yanıttan çıkarır", async () => {
    const { generateRecipeSuggestions } = loadWithResponse(JSON.stringify({ recipes: [recipe] }));
    const [result] = (await generateRecipeSuggestions("prompt")).recipes;
    expect(result.nutrition).toEqual({ calories: 180, protein: 12, carbs: 1, fat: 14 });
    expect(result).not.toHaveProperty("nutritionBreakdown");
    expect(result).not.toHaveProperty("servingCount");
  });

  it("besin değeri gösterilmeyecekse nedenini loglar", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    const { generateRecipeSuggestions } = loadWithResponse(
      JSON.stringify({ recipes: [{ ...recipe, nutritionBreakdown: undefined }] })
    );
    const result = await generateRecipeSuggestions("prompt");
    expect(result.recipes[0].nutrition).toBeNull();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("döküm yok"));
    warn.mockRestore();
  });
});
