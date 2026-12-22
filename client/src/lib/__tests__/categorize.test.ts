import { categorizeProduct } from "../categorize";

describe("categorizeProduct", () => {
  it("maps well-known products to their category", () => {
    expect(categorizeProduct("Süt")).toBe("Süt Ürünleri");
    expect(categorizeProduct("Domates")).toBe("Meyve & Sebze");
    expect(categorizeProduct("Tavuk")).toBe("Et & Tavuk");
    expect(categorizeProduct("Mercimek")).toBe("Bakliyat & Tahıl");
    expect(categorizeProduct("Çikolata")).toBe("Atıştırmalık");
    expect(categorizeProduct("Kahve")).toBe("İçecek");
  });

  it("is case- and diacritic-insensitive (fiş isimleri hep BÜYÜK harf gelir)", () => {
    expect(categorizeProduct("YOĞURT")).toBe("Süt Ürünleri");
    expect(categorizeProduct("yogurt")).toBe("Süt Ürünleri");
    expect(categorizeProduct("PATLICAN")).toBe("Meyve & Sebze");
    expect(categorizeProduct("Pirinç")).toBe("Bakliyat & Tahıl");
    expect(categorizeProduct("PİRİNÇ")).toBe("Bakliyat & Tahıl");
  });

  it("matches keywords inside longer receipt-style product names", () => {
    expect(categorizeProduct("Tam Yağlı Süt 1L")).toBe("Süt Ürünleri");
    expect(categorizeProduct("Beyaz Peynir 500 g")).toBe("Süt Ürünleri");
    expect(categorizeProduct("Tavuk Göğsü Kg")).toBe("Et & Tavuk");
  });

  it("falls back to 'Diğer' for unknown products and empty input", () => {
    expect(categorizeProduct("Mini Çöp Torbası")).toBe("Diğer");
    expect(categorizeProduct("")).toBe("Diğer");
    expect(categorizeProduct("   ")).toBe("Diğer");
  });

  it("resolves multi-category matches by keyword-list order, not by best match", () => {
    // "sucuk", İçecek'in "su" anahtarına uymaz ("cuk" 2 harflik ek
    // toleransını aşar); İçecek Et & Tavuk'tan önce gelse de doğru sonuç.
    expect(categorizeProduct("Sucuk")).toBe("Et & Tavuk");
    // "tereyağı" da hem Süt Ürünleri'nin "tereyag"ına hem Et & Tavuk'un
    // "et"ine uyar — Süt Ürünleri önce tanımlı olduğu için o kazanır.
    expect(categorizeProduct("Tereyağı")).toBe("Süt Ürünleri");
  });

  // --- Aşağıdakiler, AUDIT_FRONTEND.md'de bulunup düzeltilen iki kusurun
  // regresyon testleridir (önceden "KNOWN BUG" olarak mevcut hatalı
  // davranışı sabitliyordu; artık doğru davranışı doğruluyor).
  it("word-boundary matching no longer misfires on short keywords inside unrelated words", () => {
    // "et" anahtarı artık sadece TAM kelime olarak eşleşiyor; "deterjan" ve
    // "peçete" içindeki alt-dizge olarak eşleşmiyor.
    expect(categorizeProduct("Deterjan")).toBe("Diğer");
    expect(categorizeProduct("Peçete")).toBe("Diğer");
    // "un" anahtarı da aynı şekilde: "sabun" artık yanlışlıkla Bakliyat &
    // Tahıl'a düşmüyor.
    expect(categorizeProduct("Sabun")).toBe("Diğer");
    // "su" anahtarı: "susam" artık yanlışlıkla İçecek'e düşmüyor.
    expect(categorizeProduct("Susam")).toBe("Diğer");
  });

  it("the 'bisküvi' keyword now matches after being ascii-folded at load time", () => {
    expect(categorizeProduct("Bisküvi")).toBe("Atıştırmalık");
    expect(categorizeProduct("BISKUVI")).toBe("Atıştırmalık");
  });

  // Yerel veritabanındaki ve demo verisindeki gerçek ürün adlarından
  // (23.12.2026'da 118 adın 44'ü "Diğer"e düşüyordu).
  it("recognises products that used to fall into 'Diğer'", () => {
    expect(categorizeProduct("L Boy 15'Li Yumurta")).toBe("Kahvaltılık");
    expect(categorizeProduct("Bal")).toBe("Kahvaltılık");
    expect(categorizeProduct("Reçel")).toBe("Kahvaltılık");
    expect(categorizeProduct("Zeytin")).toBe("Kahvaltılık");
    expect(categorizeProduct("Sade Helva")).toBe("Kahvaltılık");
    expect(categorizeProduct("Mısır Gevreği")).toBe("Kahvaltılık");
    expect(categorizeProduct("Poşetli Bütün Piliç")).toBe("Et & Tavuk");
    expect(categorizeProduct("Dana Kuşbaşı")).toBe("Et & Tavuk");
    expect(categorizeProduct("Köfte")).toBe("Et & Tavuk");
    expect(categorizeProduct("Hindi Füme")).toBe("Et & Tavuk");
    expect(categorizeProduct("Armut")).toBe("Meyve & Sebze");
    expect(categorizeProduct("Ispanak")).toBe("Meyve & Sebze");
    expect(categorizeProduct("Dondurulmuş Bezelye")).toBe("Meyve & Sebze");
    expect(categorizeProduct("Ekmek")).toBe("Fırın & Unlu");
    expect(categorizeProduct("El Açması Yufka")).toBe("Fırın & Unlu");
    expect(categorizeProduct("Sıvı Yağ")).toBe("Yağ, Sos & Baharat");
    expect(categorizeProduct("Zeytinyağı")).toBe("Yağ, Sos & Baharat");
    expect(categorizeProduct("Salça")).toBe("Yağ, Sos & Baharat");
    expect(categorizeProduct("Tuz")).toBe("Yağ, Sos & Baharat");
    expect(categorizeProduct("Ceviz")).toBe("Atıştırmalık");
    expect(categorizeProduct("Ayçekirdeği")).toBe("Atıştırmalık");
    expect(categorizeProduct("Labne")).toBe("Süt Ürünleri");
  });

  it("handles k -> ğ softening before a vowel suffix", () => {
    expect(categorizeProduct("Ton Balığı")).toBe("Et & Tavuk");
    expect(categorizeProduct("Köy Ekmeği")).toBe("Fırın & Unlu");
    expect(categorizeProduct("Tavuğu")).toBe("Et & Tavuk");
  });

  it("does not treat '-lı/-li/-lu/-lü' (flavoured / containing) as the product itself", () => {
    expect(categorizeProduct("Nutmaster Muzlu")).toBe("Diğer");
    expect(categorizeProduct("Tuzlu Kraker")).toBe("Atıştırmalık");
    expect(categorizeProduct("Pınar Yarım Yağlı Süt")).toBe("Süt Ürünleri");
    expect(categorizeProduct("Etli Ekmek")).toBe("Fırın & Unlu");
  });

  it("keeps products out of the wrong category because of a shared word", () => {
    // "Eti" bir bisküvi markası, "et" anahtarına uyar.
    expect(categorizeProduct("Eti Gong Ballı")).toBe("Atıştırmalık");
    expect(categorizeProduct("Eti Nero")).toBe("Atıştırmalık");
    // "patates" sebze, ama cips atıştırmalık.
    expect(categorizeProduct("Samba Tırtıklı Patates Cipsi")).toBe("Atıştırmalık");
    expect(categorizeProduct("Popkek Limon")).toBe("Atıştırmalık");
    // Baharatlar, içindeki sebze/kuruyemiş adına düşmez.
    expect(categorizeProduct("Pul Biber Baharatı")).toBe("Yağ, Sos & Baharat");
    expect(categorizeProduct("Hindistan Cevizi Baharatı")).toBe("Yağ, Sos & Baharat");
    // Aromalı içecekler meyveye düşmez.
    expect(categorizeProduct("Maden Suyu Karpuz Avokado")).toBe("İçecek");
    expect(categorizeProduct("Buzlu Çay Şeftali Lipton")).toBe("İçecek");
    // "balık", Kahvaltılık'ın "bal" anahtarına da uyar; Et & Tavuk önce gelir.
    expect(categorizeProduct("Balık")).toBe("Et & Tavuk");
  });
});
