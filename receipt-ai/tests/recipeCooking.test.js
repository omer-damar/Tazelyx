// recipeCooking.js zincirleme olarak AI istemcisini modül yüklenirken kuran
// servisleri require ediyor; gerçek anahtar olmadan yüklenebilsin diye sahte
// bir anahtar veriyoruz (bkz. recipeIngredientFilter.test.js). Ağ çağrısı yok.
process.env.GEMINI_API_KEY = process.env.GEMINI_API_KEY || "test-dummy-key";

const { parseIngredientAmount, convertToProductUnit, matchRecipeToPantry } = require("../services/recipeCooking");

describe("parseIngredientAmount", () => {
  it.each([
    ["200 g piliç", { kind: "mass", amount: 0.2 }],
    ["Piliç (200 g, haşlanmış)", { kind: "mass", amount: 0.2 }],
    ["1,5 kg patates", { kind: "mass", amount: 1.5 }],
    ["500 ml süt", { kind: "volume", amount: 0.5 }],
    ["1 su bardağı süt", { kind: "volume", amount: 0.2 }],
    ["yarım su bardağı yoğurt", { kind: "volume", amount: 0.1 }],
    ["2 yemek kaşığı tereyağı", { kind: "volume", amount: 0.03 }],
    ["3 adet yumurta", { kind: "count", amount: 3 }],
    ["2 yumurta", { kind: "count", amount: 2 }],
    ["½ kg kıyma", { kind: "mass", amount: 0.5 }],
  ])("%s", (text, expected) => {
    const parsed = parseIngredientAmount(text);
    expect(parsed.kind).toBe(expected.kind);
    expect(parsed.amount).toBeCloseTo(expected.amount, 5);
  });

  it("miktar yoksa null döner", () => {
    expect(parseIngredientAmount("Tuz")).toBeNull();
    expect(parseIngredientAmount("Karabiber (isteğe göre)")).toBeNull();
  });

  it("'gr' içeren kelimeleri birim sanmaz", () => {
    expect(parseIngredientAmount("greyfurt suyu")).toBeNull();
  });
});

describe("convertToProductUnit", () => {
  it("kütle/hacmi kg/lt ürüne çevirir", () => {
    expect(convertToProductUnit({ kind: "mass", amount: 0.2 }, "kg")).toBe(0.2);
    expect(convertToProductUnit({ kind: "volume", amount: 0.2 }, "lt")).toBe(0.2);
  });

  it("adet ürün için yalnızca adet kabul eder", () => {
    expect(convertToProductUnit({ kind: "count", amount: 2 }, "adet")).toBe(2);
    expect(convertToProductUnit({ kind: "mass", amount: 0.1 }, "adet")).toBeNull();
  });

  it("kg ürün için adet çevrilemez", () => {
    expect(convertToProductUnit({ kind: "count", amount: 2 }, "kg")).toBeNull();
  });
});

describe("matchRecipeToPantry", () => {
  const products = [
    { _id: "a", name: "L Boy 15'li Yumurta", quantity: 15, unit: "adet", effectiveExpireDate: new Date("2027-01-01") },
    { _id: "b", name: "Pınar Yarım Yağlı Süt", quantity: 1, unit: "lt", effectiveExpireDate: new Date("2027-01-02") },
    { _id: "c", name: "Piliç Bonfile", quantity: 0.5, unit: "kg", effectiveExpireDate: new Date("2027-01-03") },
    { _id: "d", name: "Domates", quantity: 6, unit: "adet", effectiveExpireDate: new Date("2027-01-04") },
  ];

  it("malzemeleri ürünlerle eşleştirip önerilen miktarı hesaplar", () => {
    const matches = matchRecipeToPantry(
      { ingredients: ["3 adet yumurta", "2 su bardağı süt", "Piliç (800 g)", "Tuz", "Domates (100 g)"] },
      products
    );
    const byId = Object.fromEntries(matches.map((m) => [m.productId, m]));

    expect(byId.a.suggestedQuantity).toBe(3);
    expect(byId.b.suggestedQuantity).toBe(0.4);
    // Kilerdekinden fazlası istenirse eldeki kadarı önerilir.
    expect(byId.c.suggestedQuantity).toBe(0.5);
    // Adet tutulan ürün için gram çevrilemez -> kullanıcı seçer.
    expect(byId.d.suggestedQuantity).toBeNull();
    expect(matches).toHaveLength(4);
  });

  it("aynı ürünü iki malzemeye birden bağlamaz, tarihi yakın partiyi seçer", () => {
    const twoBatches = [
      { _id: "old", name: "Süt", quantity: 0.5, unit: "lt", effectiveExpireDate: new Date("2027-01-01") },
      { _id: "new", name: "Süt", quantity: 1, unit: "lt", effectiveExpireDate: new Date("2027-01-09") },
    ];
    const matches = matchRecipeToPantry({ ingredients: ["200 ml süt", "100 ml süt"] }, twoBatches);
    expect(matches.map((m) => m.productId)).toEqual(["old", "new"]);
  });
});
