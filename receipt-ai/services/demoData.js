// Demo hesabı yenilemesinin verisi (bkz. services/demoAccount.js): eklenecek
// ürünler, "tükenmek üzere" kayıtları ve rastgele geçmiş için ürün havuzu.

// ---- Yeni aktif ürünler (SKT'ye kalan gün, manuel = ambalajdaki basılı tarih) ----
const NEW_PRODUCTS = [
  // Süt Ürünleri
  { name: "süt", quantity: 1.5, unit: "lt", daysLeft: 5, manual: true },
  { name: "yoğurt", quantity: 0.9, unit: "kg", daysLeft: 3, manual: true },
  { name: "peynir", quantity: 0.5, unit: "kg", daysLeft: 14, manual: true },
  { name: "ayran", quantity: 1, unit: "lt", daysLeft: 6, manual: true },
  { name: "tereyağı", quantity: 0.5, unit: "kg", daysLeft: 45 },
  { name: "krema", quantity: 0.2, unit: "lt", daysLeft: 12 },
  // "Tükenmek üzere" demosu: eski kayıtlarda HİÇ geçmeyen isimler + son 3 gün yoğun kullanım
  { name: "kefir", quantity: 0.25, unit: "lt", daysLeft: 4, manual: true },
  { name: "kaşar peyniri", quantity: 0.06, unit: "kg", daysLeft: 15 },
  { name: "zeytin", quantity: 0.07, unit: "kg", daysLeft: 60 },
  // Meyve & Sebze
  { name: "domates", quantity: 1.5, unit: "kg", daysLeft: 5 },
  { name: "salatalık", quantity: 1, unit: "kg", daysLeft: 4 },
  { name: "biber", quantity: 0.5, unit: "kg", daysLeft: 4 },
  { name: "patlıcan", quantity: 1, unit: "kg", daysLeft: 6 },
  { name: "soğan", quantity: 2.5, unit: "kg", daysLeft: 30 },
  { name: "patates", quantity: 4, unit: "kg", daysLeft: 28 },
  { name: "havuç", quantity: 1, unit: "kg", daysLeft: 16 },
  { name: "sarımsak", quantity: 0.2, unit: "kg", daysLeft: 35 },
  { name: "limon", quantity: 0.5, unit: "kg", daysLeft: 15 },
  { name: "elma", quantity: 1.5, unit: "kg", daysLeft: 20 },
  { name: "portakal", quantity: 2, unit: "kg", daysLeft: 12 },
  { name: "muz", quantity: 1, unit: "kg", daysLeft: 2 },
  { name: "marul", quantity: 2, unit: "adet", daysLeft: 5 },
  // Et & Tavuk
  { name: "tavuk göğsü", quantity: 0.8, unit: "kg", daysLeft: 2, manual: true },
  { name: "kıyma", quantity: 0.5, unit: "kg", daysLeft: 3, manual: true },
  { name: "balık", quantity: 0.6, unit: "kg", daysLeft: 1 },
  { name: "sucuk", quantity: 0.3, unit: "kg", daysLeft: 25, manual: true },
  { name: "sosis", quantity: 0.4, unit: "kg", daysLeft: 18, manual: true },
  // Bakliyat & Tahıl (nohut, mercimek, pirinç, makarna, un zaten kilerde)
  { name: "fasulye", quantity: 1, unit: "kg", daysLeft: 300 },
  { name: "bulgur", quantity: 1, unit: "kg", daysLeft: 300 },
  // Atıştırmalık
  { name: "kraker", quantity: 3, unit: "adet", daysLeft: 100, manual: true },
  { name: "kek", quantity: 2, unit: "adet", daysLeft: 25, manual: true },
  { name: "şeker", quantity: 1, unit: "kg", daysLeft: 365 },
  // İçecek
  { name: "kahve", quantity: 0.25, unit: "kg", daysLeft: 200, manual: true },
  { name: "meyve suyu", quantity: 2, unit: "lt", daysLeft: 90, manual: true },
  // Diğer
  { name: "yumurta", quantity: 30, unit: "adet", daysLeft: 20, manual: true },
  { name: "sıvı yağ", quantity: 2, unit: "lt", daysLeft: 300, manual: true },
  { name: "salça", quantity: 0.7, unit: "kg", daysLeft: 200 },
  { name: "bal", quantity: 0.5, unit: "kg", daysLeft: 700 },
  // ---- Zenginleştirme (22 Kasım): her kategoriden daha fazla ürün ----
  // Süt ürünleri / kahvaltılık
  { name: "labne", quantity: 0.2, unit: "kg", daysLeft: 9, manual: true },
  { name: "lor peyniri", quantity: 0.25, unit: "kg", daysLeft: 6, manual: true },
  { name: "reçel", quantity: 0.4, unit: "kg", daysLeft: 300 },
  { name: "tahin", quantity: 0.3, unit: "kg", daysLeft: 250 },
  { name: "pekmez", quantity: 0.5, unit: "kg", daysLeft: 280 },
  { name: "zeytinyağı", quantity: 1, unit: "lt", daysLeft: 420, manual: true },
  // Sebze
  { name: "kabak", quantity: 1, unit: "kg", daysLeft: 7 },
  { name: "brokoli", quantity: 0.6, unit: "kg", daysLeft: 5 },
  { name: "karnabahar", quantity: 1, unit: "kg", daysLeft: 6 },
  { name: "ıspanak", quantity: 0.5, unit: "kg", daysLeft: 4 },
  { name: "maydanoz", quantity: 2, unit: "adet", daysLeft: 4 },
  { name: "mantar", quantity: 0.4, unit: "kg", daysLeft: 5 },
  { name: "pırasa", quantity: 1, unit: "kg", daysLeft: 9 },
  // Meyve
  { name: "mandalina", quantity: 2, unit: "kg", daysLeft: 12 },
  { name: "nar", quantity: 3, unit: "adet", daysLeft: 20 },
  { name: "armut", quantity: 1.2, unit: "kg", daysLeft: 10 },
  { name: "üzüm", quantity: 0.8, unit: "kg", daysLeft: 6 },
  { name: "kivi", quantity: 0.6, unit: "kg", daysLeft: 9 },
  // Et ürünleri
  { name: "dana kuşbaşı", quantity: 0.8, unit: "kg", daysLeft: 3, manual: true },
  { name: "köfte", quantity: 0.6, unit: "kg", daysLeft: 3, manual: true },
  { name: "hindi füme", quantity: 0.2, unit: "kg", daysLeft: 12, manual: true },
  { name: "ton balığı", quantity: 3, unit: "adet", daysLeft: 700, manual: true },
  // Bakliyat / tahıl / makarna
  { name: "mercimek", quantity: 1.5, unit: "kg", daysLeft: 330 },
  { name: "nohut", quantity: 1.5, unit: "kg", daysLeft: 330 },
  { name: "barbunya", quantity: 1, unit: "kg", daysLeft: 300 },
  { name: "pirinç", quantity: 3, unit: "kg", daysLeft: 400 },
  { name: "makarna", quantity: 2.5, unit: "kg", daysLeft: 360, manual: true },
  { name: "un", quantity: 2, unit: "kg", daysLeft: 200, manual: true },
  { name: "yulaf", quantity: 0.8, unit: "kg", daysLeft: 150 },
  // Atıştırmalık / kuruyemiş
  { name: "çikolata", quantity: 4, unit: "adet", daysLeft: 120, manual: true },
  { name: "bisküvi", quantity: 5, unit: "adet", daysLeft: 90, manual: true },
  { name: "ceviz", quantity: 0.4, unit: "kg", daysLeft: 150 },
  { name: "fındık", quantity: 0.3, unit: "kg", daysLeft: 160 },
  // İçecek / dondurulmuş
  { name: "çay", quantity: 0.5, unit: "kg", daysLeft: 300, manual: true },
  { name: "maden suyu", quantity: 6, unit: "adet", daysLeft: 365, manual: true },
  { name: "dondurulmuş bezelye", quantity: 0.5, unit: "kg", daysLeft: 200, manual: true },
];

// ---- "Tükenmek üzere": son 3 günde yoğun kısmi kullanım (quantity_reduced) ----
const RUNNING_LOW_LOGS = {
  "kefir": { unit: "lt", amounts: [0.35, 0.3, 0.3] },
  "kaşar peyniri": { unit: "kg", amounts: [0.08, 0.07, 0.09] },
  "zeytin": { unit: "kg", amounts: [0.1, 0.1, 0.08] },
};

// ---- Rastgele geçmiş için ürün havuzu (w = ne sıklıkla, perish = israfa düşebilir) ----
// Tükenmek-üzere ürünlerinin isimleri (kefir, kaşar peyniri, zeytin) BİLEREK yok.
const POOL = [
  { n: "süt", u: "lt", q: [0.25, 0.75], w: 7, perish: true },
  { n: "yoğurt", u: "kg", q: [0.15, 0.5], w: 6, perish: true },
  { n: "peynir", u: "kg", q: [0.08, 0.25], w: 5, perish: true },
  { n: "ayran", u: "lt", q: [0.25, 0.5], w: 3, perish: true },
  { n: "tereyağı", u: "kg", q: [0.05, 0.12], w: 2 },
  { n: "domates", u: "kg", q: [0.3, 1], w: 8, perish: true },
  { n: "salatalık", u: "kg", q: [0.2, 0.6], w: 6, perish: true },
  { n: "biber", u: "kg", q: [0.15, 0.4], w: 5, perish: true },
  { n: "patlıcan", u: "kg", q: [0.3, 0.7], w: 3, perish: true },
  { n: "soğan", u: "kg", q: [0.2, 0.5], w: 5 },
  { n: "patates", u: "kg", q: [0.4, 1.2], w: 5 },
  { n: "havuç", u: "kg", q: [0.2, 0.5], w: 3 },
  { n: "elma", u: "kg", q: [0.3, 0.8], w: 5 },
  { n: "muz", u: "kg", q: [0.3, 0.7], w: 5, perish: true },
  { n: "portakal", u: "kg", q: [0.4, 1], w: 3 },
  { n: "limon", u: "kg", q: [0.1, 0.3], w: 2 },
  { n: "marul", u: "adet", q: [1, 1], w: 2, perish: true },
  { n: "tavuk göğsü", u: "kg", q: [0.3, 0.7], w: 6, perish: true },
  { n: "kıyma", u: "kg", q: [0.2, 0.5], w: 5, perish: true },
  { n: "sucuk", u: "kg", q: [0.1, 0.25], w: 2 },
  { n: "sosis", u: "kg", q: [0.1, 0.25], w: 2 },
  { n: "balık", u: "kg", q: [0.3, 0.6], w: 2, perish: true },
  { n: "pirinç", u: "kg", q: [0.15, 0.4], w: 4 },
  { n: "makarna", u: "kg", q: [0.2, 0.5], w: 4 },
  { n: "mercimek", u: "kg", q: [0.15, 0.3], w: 3 },
  { n: "nohut", u: "kg", q: [0.2, 0.4], w: 2 },
  { n: "bulgur", u: "kg", q: [0.15, 0.35], w: 2 },
  { n: "çikolata", u: "adet", q: [1, 2], w: 4 },
  { n: "bisküvi", u: "adet", q: [1, 2], w: 3 },
  { n: "kraker", u: "adet", q: [1, 1], w: 2 },
  { n: "kek", u: "adet", q: [1, 1], w: 2, perish: true },
  { n: "çay", u: "kg", q: [0.02, 0.05], w: 3 },
  { n: "kahve", u: "kg", q: [0.02, 0.04], w: 2 },
  { n: "meyve suyu", u: "lt", q: [0.25, 0.5], w: 2 },
  { n: "ekmek", u: "adet", q: [1, 1], w: 5, perish: true },
  { n: "yumurta", u: "adet", q: [2, 6], w: 5, perish: true },
  { n: "kabak", u: "kg", q: [0.3, 0.6], w: 2, perish: true },
  { n: "brokoli", u: "kg", q: [0.2, 0.4], w: 2, perish: true },
  { n: "ıspanak", u: "kg", q: [0.15, 0.3], w: 2, perish: true },
  { n: "mantar", u: "kg", q: [0.1, 0.25], w: 2, perish: true },
  { n: "maydanoz", u: "adet", q: [1, 1], w: 2, perish: true },
  { n: "mandalina", u: "kg", q: [0.3, 0.7], w: 3 },
  { n: "armut", u: "kg", q: [0.3, 0.6], w: 2 },
  { n: "üzüm", u: "kg", q: [0.2, 0.4], w: 2, perish: true },
  { n: "dana kuşbaşı", u: "kg", q: [0.3, 0.6], w: 3, perish: true },
  { n: "köfte", u: "kg", q: [0.25, 0.5], w: 3, perish: true },
  { n: "labne", u: "kg", q: [0.05, 0.12], w: 2, perish: true },
  { n: "lor peyniri", u: "kg", q: [0.08, 0.2], w: 2, perish: true },
  { n: "un", u: "kg", q: [0.1, 0.3], w: 2 },
  { n: "yulaf", u: "kg", q: [0.05, 0.12], w: 2 },
  { n: "ceviz", u: "kg", q: [0.03, 0.08], w: 2 },
  { n: "maden suyu", u: "adet", q: [1, 2], w: 3 },
];

module.exports = { NEW_PRODUCTS, RUNNING_LOW_LOGS, POOL };
