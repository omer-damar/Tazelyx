const {
  parseRecipeOptions,
  buildRecipePrompt,
  InvalidRecipeOptionsError,
} = require("../services/recipePrompt");

const products = [
  { name: "yumurta", quantity: 6, unit: "adet", effectiveExpireDate: new Date(Date.now() + 2 * 864e5) },
  { name: "domates", quantity: 1, unit: "kg", effectiveExpireDate: new Date(Date.now() + 5 * 864e5) },
];

describe("parseRecipeOptions", () => {
  it("parametre yoksa eski davranış: herhangi bir öğün, tarihi yaklaşanlar", () => {
    expect(parseRecipeOptions({})).toEqual({ meal: "any", mode: "expiring", maxMinutes: null, servings: null });
  });

  it("geçerli seçimleri sayıya çevirerek kabul eder", () => {
    expect(
      parseRecipeOptions({ meal: "breakfast", mode: "flexible", maxMinutes: "30", servings: "2" })
    ).toEqual({ meal: "breakfast", mode: "flexible", maxMinutes: 30, servings: 2 });
  });

  it.each([
    [{ meal: "brunch" }],
    [{ mode: "anything" }],
    [{ maxMinutes: "20" }],
    [{ servings: "0" }],
    [{ servings: "9" }],
    [{ servings: "2.5" }],
  ])("geçersiz seçimi reddeder: %j", (query) => {
    expect(() => parseRecipeOptions(query)).toThrow(InvalidRecipeOptionsError);
  });
});

describe("buildRecipePrompt", () => {
  it("varsayılan istem eski kuralları korur (yalnızca kiler + tarih önceliği)", () => {
    const prompt = buildRecipePrompt(products);
    expect(prompt).toContain("SADECE yukarıdaki listede olan malzemeleri kullan");
    expect(prompt).toContain("en kısa süre kalan ürünü kullansın");
    expect(prompt).toContain("- yumurta (6 adet)");
  });

  it("kahvaltı seçilince kahvaltılık ister, ana yemeği dışlar", () => {
    const prompt = buildRecipePrompt(products, parseRecipeOptions({ meal: "breakfast" }));
    expect(prompt).toContain("KAHVALTI");
    expect(prompt).toContain("Ana yemek ya da tatlı önerme");
  });

  it("'sadece kilerimdekiler' modunda tarih önceliği kuralı yok", () => {
    const prompt = buildRecipePrompt(products, parseRecipeOptions({ mode: "pantry" }));
    expect(prompt).toContain("SADECE yukarıdaki listede");
    expect(prompt).not.toContain("en kısa süre kalan ürünü kullansın");
  });

  it("esnek modda en fazla 3 eksik malzemeye izin verir ve listelenmesini ister", () => {
    const prompt = buildRecipePrompt(products, parseRecipeOptions({ mode: "flexible" }));
    expect(prompt).toContain("en fazla 3 malzeme");
    expect(prompt).toContain("missingIngredients");
    expect(prompt).not.toContain("SADECE yukarıdaki listede");
  });

  it("süre ve kişi sayısı tercihlerini ekler", () => {
    const prompt = buildRecipePrompt(products, parseRecipeOptions({ maxMinutes: "15", servings: "4" }));
    expect(prompt).toContain("EN FAZLA 15 dakika");
    expect(prompt).toContain("4 kişilik olsun");
  });

  it("tam menüde çorba, ana yemek ve yan tabak ister", () => {
    const prompt = buildRecipePrompt(products, parseRecipeOptions({ meal: "menu" }));
    expect(prompt).toContain("TAM BİR MENÜ");
  });
});
