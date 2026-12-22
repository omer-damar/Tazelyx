// NOTE: recipeAi.js constructs an OpenAI client at MODULE LOAD time, so simply
// requiring it throws "Missing credentials" when no key is configured. That is
// a design smell in its own right (see AUDIT_BACKEND.md, Quality #Q1); here we
// set a dummy key before the require so the genuinely pure export below can be
// tested. No network call is made by filterRecipesToAvailableIngredients.
process.env.GEMINI_API_KEY = process.env.GEMINI_API_KEY || "test-key-not-used";

const {
  coreIngredientName,
  missingIngredientLabel,
  filterRecipesToAvailableIngredients,
  ingredientMatchesProduct,
} = require("../services/recipeAi");
const { normalizeProductName } = require("../services/shelfLife");

/** Minimal recipe shaped like the validated AI payload. */
const recipe = (title, ingredients) => ({
  title,
  description: "",
  category: "Ana Yemek",
  servings: "2 kişilik",
  ingredients,
  steps: ["adım"],
  estimatedTime: "20 dk",
  tip: "",
});

const filter = (recipes, pantry) =>
  filterRecipesToAvailableIngredients({ recipes }, pantry).recipes;

describe("filterRecipesToAvailableIngredients - core behaviour", () => {
  it("keeps a recipe whose every ingredient is in the pantry", () => {
    const r = recipe("Menemen", ["3 adet domates", "2 adet biber", "2 adet yumurta"]);
    expect(filter([r], ["domates", "biber", "yumurta"])).toHaveLength(1);
  });

  it("drops a recipe that reaches for an ingredient the user does not have", () => {
    const r = recipe("Limonlu Tavuk", ["500 g tavuk", "1 adet limon"]);
    expect(filter([r], ["tavuk"])).toHaveLength(0);
  });

  it("drops the offending recipe only, keeping the compliant ones", () => {
    const ok = recipe("Domates Salatası", ["2 adet domates"]);
    const bad = recipe("Elmalı Turta", ["3 adet elma", "200 g tereyağı"]);
    expect(filter([ok, bad], ["domates", "elma"]).map((x) => x.title)).toEqual([
      "Domates Salatası",
    ]);
  });

  it("allows the configured basic staples even when not in the pantry", () => {
    const r = recipe("Haşlanmış Patates", [
      "1 kg patates",
      "1 tatlı kaşığı tuz",
      "bir tutam karabiber",
    ]);
    expect(filter([r], ["patates"])).toHaveLength(1);
  });

  it("matches across Turkish/ASCII spelling differences", () => {
    // Pantry name carries Turkish letters, the AI wrote it differently.
    const r = recipe("Soğanlı Yemek", ["2 adet sogan"]);
    expect(filter([r], ["soğan"])).toHaveLength(1);
  });

  it("matches an ingredient line that wraps the pantry name in quantities", () => {
    const r = recipe("Sütlaç", ["1 lt süt"]);
    expect(filter([r], ["süt"])).toHaveLength(1);
  });

  it("returns an empty list when the pantry is empty and staples are not enough", () => {
    const r = recipe("Bir Şey", ["1 adet elma"]);
    expect(filter([r], [])).toHaveLength(0);
  });

  it("keeps a recipe made purely of staples even with an empty pantry", () => {
    const r = recipe("Tuzlu Su", ["1 lt su", "1 çay kaşığı tuz"]);
    expect(filter([r], [])).toHaveLength(1);
  });

  it("handles an empty ingredient array (vacuously compliant)", () => {
    expect(filter([recipe("Boş", [])], ["domates"])).toHaveLength(1);
  });
});

// --- Regression coverage for AUDIT_BACKEND.md Correctness #C7 -------------
// ingredientIsAvailable() now requires the staple/pantry name to appear as a
// WHOLE WORD, not merely a substring — the two-letter staple "su" (water) no
// longer waves through unrelated words that merely contain those two letters.
describe("word-boundary staple matching rejects unrelated ingredients", () => {
  it.each([
    ["200 g sucuk", "sausage"],
    ["1 yemek kaşığı susam", "sesame"],
    ["2 adet sumak", "sumac"],
  ])("rejects %s (%s) with a completely empty pantry", (ingredient) => {
    expect(filter([recipe("X", [ingredient])], [])).toHaveLength(0);
  });

  it("still correctly authorises 'su' when it genuinely IS the ingredient", () => {
    expect(filter([recipe("Bardak Suyu", ["1 bardak su"])], [])).toHaveLength(1);
  });

  it("still correctly rejects an ingredient without those letters", () => {
    expect(filter([recipe("X", ["1 adet limon"])], [])).toHaveLength(0);
  });

  it("KNOWN LIMITATION: 'su bardağı' as a measuring unit still reads as the 'su' staple", () => {
    // "su bardağı" (~200ml) is an extremely common Turkish recipe unit, and
    // "su" genuinely appears as its own word inside it — word-boundary
    // matching can't tell "su" the unit from "su" the ingredient without
    // deeper unit-phrase parsing, which is out of scope here. Documenting
    // this as accepted behaviour rather than silently regressing on it.
    const r = recipe("X", ["1 su bardağı portakal suyu"]);
    expect(filter([r], [])).toHaveLength(1);
  });
});

// --- Regression coverage for AUDIT_BACKEND.md Correctness #C7 (2nd half) --
// The pantry comparison is bidirectional (product-in-ingredient OR
// ingredient-in-product), each side checked as a whole word (with a small
// suffix tolerance for Turkish inflection, see SUFFIX_TOLERANCE). A same-day
// follow-up session had briefly dropped the reverse direction entirely to
// chase a theoretical false-positive, but that made the filter reject real,
// in-stock recipes far more often than before (confirmed by a live bug
// report: "Panel > Tarifler" started returning "no compliant recipe" for
// pantries that plainly had the ingredient, just under a more specific
// name) — the word-boundary tightening was the real fix; dropping the
// direction entirely was not, so it's restored here.
describe("bidirectional, whole-word (+ suffix-tolerant) pantry matching", () => {
  it("no longer lets the pantry item 'un' (flour) authorise unrelated words that contain it", () => {
    const r = recipe("X", ["1 somun ekmek", "1 salkım üzüm kurusu"]);
    expect(filter([r], ["un"])).toHaveLength(0);
  });

  it("accepts a bare, generic ingredient word via a more specific pantry item (reverse direction)", () => {
    // "domates salçası" (a specific pantry product) satisfies the AI's
    // more generic "salça" — this is the real-world common case, since
    // pantry names tend to come from receipt OCR (specific/branded) while
    // AI-written ingredients tend to be generic.
    const r = recipe("X", ["salça"]);
    expect(filter([r], ["domates salçası"])).toHaveLength(1);
  });

  it("still authorises the exact pantry name appearing as a whole word", () => {
    const r = recipe("X", ["2 adet domates"]);
    expect(filter([r], ["domates"])).toHaveLength(1);
  });
});

describe("filterRecipesToAvailableIngredients - 'birkaç eksik olabilir' modu", () => {
  const flexible = (recipes, pantry) =>
    filterRecipesToAvailableIngredients({ recipes }, pantry, { allowMissing: true, maxMissing: 3 }).recipes;

  it("varsayılan modda eksik malzemeli tarifi yine eler ve eksik listesini boşaltır", () => {
    const ok = { ...recipe("Menemen", ["2 adet domates", "2 adet yumurta"]), missingIngredients: ["biber"] };
    const result = filter([ok], ["domates", "yumurta"]);
    expect(result).toHaveLength(1);
    expect(result[0].missingIngredients).toEqual([]);
  });

  it("en fazla 3 eksiğe izin verir ve eksikleri modelin kısa adıyla yazar", () => {
    const r = {
      ...recipe("Limonlu Tavuk", ["500 g tavuk", "1 adet limon", "1 tutam kekik"]),
      missingIngredients: ["limon", "kekik"],
    };
    const [kept] = flexible([r], ["tavuk"]);
    expect(kept.missingIngredients).toEqual(["limon", "kekik"]);
  });

  it("modelin bildirmediği eksik malzemeyi de kendisi bulur", () => {
    const r = { ...recipe("Limonlu Tavuk", ["500 g tavuk", "1 adet limon"]), missingIngredients: [] };
    const [kept] = flexible([r], ["tavuk"]);
    expect(kept.missingIngredients).toEqual(["limon"]);
  });

  it("kilerde olan bir malzemeyi eksik diye göstermez", () => {
    const r = { ...recipe("Omlet", ["3 adet yumurta"]), missingIngredients: ["yumurta"] };
    const [kept] = flexible([r], ["yumurta"]);
    expect(kept.missingIngredients).toEqual([]);
  });

  it("REGRESSION: modelin yalnızca eksik listesine yazdığı malzeme, malzemelere eklenip eksik gösterilir", () => {
    const r = { ...recipe("Tavuk Sote", ["400 g tavuk", "2 adet havuç"]), missingIngredients: ["soya sos"] };
    const [kept] = flexible([r], ["tavuk", "havuç"]);
    expect(kept.ingredients).toContain("soya sos");
    expect(kept.missingIngredients).toEqual(["soya sos"]);
  });

  it("3'ten fazla eksik malzemesi olan tarifi eler", () => {
    const r = recipe("Paella", ["pirinç", "karides", "midye", "safran", "bezelye"]);
    expect(flexible([r], ["pirinç"])).toHaveLength(0);
  });
});

describe("markalı/uzun kiler adlarıyla eşleşme (miktar kısmı ayıklanarak)", () => {
  it.each([
    ["2 adet yumurta", "yumurta"],
    ["1 yemek kaşığı tereyağı", "tereyagi"],
    ["200 g un, elenmiş", "un"],
    ["1 adet muz (içinden bir dilim)", "muz"],
    ["yarım su bardağı süt", "sut"],
    ["1,5 kg orta boy patates", "patates"],
  ])("%s -> %s", (line, core) => {
    expect(coreIngredientName(line)).toBe(core);
  });

  it("REGRESSION: kilerde 'L Boy 15'Li Yumurta' varken '2 adet yumurta' eksik sayılmaz", () => {
    const r = recipe("Menemen", ["2 adet yumurta", "1 adet domates"]);
    expect(filter([r], ["L Boy 15'Li Yumurta", "Salkım Domates"])).toHaveLength(1);
  });

  it("miktar ayıklama yeni yanlış eşleşme yaratmaz: 'un' somun ekmekte bulunmaz", () => {
    const r = recipe("Kek", ["200 g un"]);
    expect(filter([r], ["somun ekmek"])).toHaveLength(0);
  });
});


describe("missingIngredientLabel", () => {
  it.each([
    ["Pul biber - 1 çay kaşığı", "Pul biber"],
    ["2 yemek kaşığı bal", "bal"],
    ["1,5 kg orta boy patates", "patates"],
    ["Soya sosu (isteğe göre)", "Soya sosu"],
    ["Taze nane, ince kıyılmış", "Taze nane"],
  ])("%s -> %s", (text, expected) => {
    expect(missingIngredientLabel(text)).toBe(expected);
  });

  it("esnek modda bildirilmemiş eksik malzeme okunur adla listelenir", () => {
    const result = filterRecipesToAvailableIngredients(
      { recipes: [{ title: "Sucuklu yumurta", ingredients: ["L boy 15'li yumurta - 3 adet", "Pul biber - 1 çay kaşığı", "Tuz"] }] },
      ["L Boy 15'li Yumurta"],
      { allowMissing: true }
    );
    expect(result.recipes[0].missingIngredients).toEqual(["Pul biber"]);
  });
});

describe("bir ürünün parçası olan malzemeler ve eş anlamlı adlar", () => {
  it.each([
    ["1 adet yumurta sarısı (l boy)", "L Boy 15'Li Yumurta"],
    ["2 yumurta akı", "L Boy 15'Li Yumurta"],
    ["Yarım limonun suyu", "Limon"],
    ["1 çay kaşığı portakal kabuğu rendesi", "Portakal"],
    ["2 diş sarımsak", "Sarımsak"],
    ["300 g tavuk göğsü", "Poşetli Bütün Piliç"],
    ["300 g kuşbaşı tavuk", "Poşetli Bütün Piliç"],
    ["4 adet piliç baget", "Tavuk Baget"],
  ])("'%s' kilerdeki '%s' ile karşılanır", (line, product) => {
    expect(filter([recipe("Tarif", [line])], [product])).toHaveLength(1);
  });

  it("REGRESSION: terbiyeli çorbada yumurta sarısı eksik gösterilmez", () => {
    const r = recipe("Terbiyeli Tavuk Çorbası", [
      "0.5 kg poşetli bütün piliç (haşlanmış ve didiklenmiş)",
      "1 adet yumurta sarısı (l boy)",
      "1 yemek kaşığı un",
    ]);
    r.missingIngredients = ["yumurta sarısı", "un"];
    const [result] = filterRecipesToAvailableIngredients(
      { recipes: [r] },
      ["Poşetli Bütün Piliç", "L Boy 15'Li Yumurta"],
      { allowMissing: true, maxMissing: 3 }
    ).recipes;
    expect(result.missingIngredients).toEqual(["un"]);
  });

  it("parça kelimesi atılınca kalan ad kilerde yoksa yine eksik sayılır", () => {
    expect(filter([recipe("Tarif", ["200 ml maden suyu"])], ["Limon"])).toHaveLength(0);
    expect(filter([recipe("Tarif", ["2 yumurta sarısı"])], ["Limon"])).toHaveLength(0);
  });
});

describe("ters yönde yalnızca iyelik eki (su ↔ süt olayı)", () => {
  const match = (ingredient, product) =>
    ingredientMatchesProduct(ingredient, normalizeProductName(product));

  it("kısa malzeme adı, ürün adında başka bir kelimenin başı olarak eşleşmez", () => {
    expect(match("Su", "süt")).toBe(false);
    expect(match("1 su bardağı su", "Pınar yarım yağlı süt")).toBe(false);
    expect(match("Tuz", "tuzlu fıstık")).toBe(false);
    expect(match("un", "unlu mamul")).toBe(false);
  });

  it("iyelik ekli ürün adları ve markalı ürünler eşleşmeye devam eder", () => {
    expect(match("2 yemek kaşığı salça", "domates salçası")).toBe(true);
    expect(match("200 ml maden suyu", "maden suyu")).toBe(true);
    expect(match("1 su bardağı süt", "Pınar yarım yağlı süt")).toBe(true);
    expect(match("1 limonun suyu", "limon")).toBe(true);
  });
});
