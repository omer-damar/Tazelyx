process.env.GEMINI_API_KEY = process.env.GEMINI_API_KEY || "test-key-not-used";
const { pickRelatedResult } = require("../services/recipeSearch");

// Gerçek Tavily sonuçları (23.12.2026), aramanın döndürdüğü sırayla.
const site = "https://www.nefisyemektarifleri.com/";
const results = (...titles) =>
  titles.map((title, i) => ({ title: `${title} - Nefis Yemek Tarifleri`, url: `${site}sonuc-${i}` }));
const pickedTitle = (recipeTitle, list) => pickRelatedResult(recipeTitle, list)?.title.split(" - ")[0] ?? null;

describe("pickRelatedResult", () => {
  it("yalnızca pişirme yeri ortak olan ilk sonucu atlar", () => {
    // Uygulamada görülen hata: ilk sonuç olan mücver gösteriliyordu.
    expect(pickRelatedResult("Fırında Piliç ve Havuç", results("Parmak Yedirten Karışık Mücver (Fırında)"))).toBeNull();
    const list = results(
      "Parmak Yedirten Karışık Mücver (Fırında)",
      "Fırında Soslu Piliç Pirzola ve Patates",
      "Diyet İçin Fırında Havuç"
    );
    expect(pickedTitle("Fırında Piliç ve Havuç", list)).toBe("Diyet İçin Fırında Havuç");
  });

  it("yemeğin yalın hâlini kabul eder, kalori sayfası gibi sonuçları almaz", () => {
    const makarna = results("Fırında Kaşarlı Mantar Tarifi - #808033", "Fırında Makarna - #285271");
    expect(pickedTitle("Fırında Kaşarlı Makarna", makarna)).toBe("Fırında Makarna");
    const ayran = results("Ayran Kaç Kalori? Hazır, Sodalı, Ev Yapımı Ayran Kalori Değerleri", "Ayran Tarifi");
    expect(pickedTitle("Ev Yapımı Sarımsaksız Ayran", ayran)).toBe("Ayran Tarifi");
  });

  it("ilk sonuç ilgisizse sonraki ilgili sonucu seçer", () => {
    const list = results(
      "Yoğurt Soslu Fırın Tavuk (Mühürleme Taktiği İle)",
      "Közlenmiş Kırmızı Biber Kavurması Sarımsaklı Yoğurtla Cevizli Maydanozlu",
      "Domatesli Biber Kavurması Tarifi"
    );
    expect(pickedTitle("Ev Yapımı Yoğurt Soslu Biber Kavurması", list)).toBe(
      "Közlenmiş Kırmızı Biber Kavurması Sarımsaklı Yoğurtla Cevizli Maydanozlu"
    );
  });

  it("asıl yemek kelimesi (son kelime) eşleşen sonucu öne alır", () => {
    const list = results(
      "Kıymalı Kaşarlı Gözleme - #11910110",
      "Kıymalı Kaşarlı Kabak Yemeği",
      "Kaşarlı Sosisli Omlet"
    );
    expect(pickedTitle("Kaşarlı ve Kıymalı Sahur Omleti", list)).toBe("Kaşarlı Sosisli Omlet");
  });

  it("en çok kelime paylaşan sonucu seçer", () => {
    const list = results("Salamlı Sosisli Kaşarlı Pişi", "Kaşarlı Sosisli Omlet", "Kaşarlı Sosis Tava");
    expect(pickedTitle("Kaşarlı Piliç Sosis Tava", list)).toBe("Kaşarlı Sosis Tava");
  });

  it("eşitlikte tarif adında olmayan kelimesi az olanı seçer", () => {
    const list = results("Sucuklu,Sosisli, Mantar Sote", "Sebzeli Sucuk Sote");
    expect(pickedTitle("Tavada Piliç Sucuklu Sote", list)).toBe("Sebzeli Sucuk Sote");
  });

  it("tek ortak kelime yetmez, ilgili sonuç yoksa bağlantı vermez", () => {
    expect(pickRelatedResult("Fırında Piliç ve Havuç", results("Parmak Yedirten Karışık Mücver (Fırında)"))).toBeNull();
    expect(pickRelatedResult("Tavuk Sote", results("Mantar Sote", "Kahvaltılık Sucuk Sote"))).toBeNull();
  });

  it("tarif adı tek anlamlı kelimeyse o kelimenin eşleşmesi yeter", () => {
    expect(pickedTitle("Menemen", results("Soğanlı Menemen"))).toBe("Soğanlı Menemen");
  });

  it("bağlantının başlığını ve adresini olduğu gibi döner", () => {
    expect(pickRelatedResult("Domatesli Tavuk Sote", results("Tavuk Sote"))).toEqual({
      title: "Tavuk Sote - Nefis Yemek Tarifleri",
      url: `${site}sonuc-0`,
    });
  });

  it("bozuk sonuçları ve boş listeyi sorunsuz geçer", () => {
    expect(pickRelatedResult("Tavuk Sote", [])).toBeNull();
    expect(pickRelatedResult("Tavuk Sote", [null, { title: 5 }, { title: "Tavuk Sote" }])).toBeNull();
  });
});
