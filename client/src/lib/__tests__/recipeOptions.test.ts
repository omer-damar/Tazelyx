import {
  DEFAULT_RECIPE_OPTIONS,
  describeRecipeOptions,
  recipeOptionsQuery,
} from "../recipeOptions";

describe("recipeOptionsQuery", () => {
  it("öğün ve modu her zaman, süre ve kişiyi yalnızca seçildiyse gönderir", () => {
    expect(recipeOptionsQuery(DEFAULT_RECIPE_OPTIONS)).toBe("meal=any&mode=expiring");
    expect(
      recipeOptionsQuery({ meal: "breakfast", mode: "flexible", maxMinutes: 15, servings: 2 })
    ).toBe("meal=breakfast&mode=flexible&maxMinutes=15&servings=2");
  });
});

describe("describeRecipeOptions", () => {
  it("seçimleri emojili kısa etiketlere çevirir", () => {
    expect(
      describeRecipeOptions({ meal: "soup", mode: "pantry", maxMinutes: 60, servings: 4 })
    ).toEqual(["🍲 Çorba", "🏠 Sadece kilerimdekiler", "⏱️ 1 saat", "👥 4 kişi"]);
  });
});
