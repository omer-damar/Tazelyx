import {
  DEFAULT_RECIPE_OPTIONS,
  describeRecipeOptions,
  recipeOptionsQuery,
  strictShortfallMessage,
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

describe("strictShortfallMessage", () => {
  const menu = { ...DEFAULT_RECIPE_OPTIONS, meal: "menu" as const, mode: "expiring" as const };

  it("sıkı modda eksik menüyü açıklar", () => {
    expect(strictShortfallMessage(menu, 1)).toContain("tam bir menü için yetmedi");
    expect(strictShortfallMessage(menu, 1)).toContain("1 tarif");
  });

  it("diğer öğünlerde ve hiç tarif yokken de not verir", () => {
    expect(strictShortfallMessage({ ...menu, meal: "snack" }, 2)).toBe(
      "Kilerindekilerle yalnızca 2 tarif çıkarabildik."
    );
    expect(strictShortfallMessage({ ...menu, mode: "pantry" }, 0)).toBe(
      "Kilerindeki ürünler bu seçim için yetmedi."
    );
  });

  it("tam sonuçta ya da esnek modda not yoktur", () => {
    expect(strictShortfallMessage(menu, 3)).toBeNull();
    expect(strictShortfallMessage({ ...menu, mode: "flexible" }, 1)).toBeNull();
  });
});
