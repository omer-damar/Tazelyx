// Bulut sunucusunun (Render ücretsiz katmanı) uyku durumunu izler.
//
// Render, 15 dakika istek almayan sunucuyu uyutuyor; gelen ilk istek onu
// yaklaşık bir dakikada uyandırıyor. Normal isteklerin 15 sn'lik zaman aşımı
// bu süreye yetmiyor ve kullanıcı "internetini kontrol et" hatası görüyordu.
// Burada sunucudan en son ne zaman yanıt alındığı tutuluyor:
//   - yakın zamanda yanıt geldiyse sunucu uyanıktır, istekler eskisi gibi,
//   - gelmediyse istekler uyanmaya yetecek kadar uzun bekler ve birkaç
//     saniye sonra ekranda "Sunucu uyanıyor…" notu gösterilir.
// React Native'e bağımlı değil; birim testleriyle sınanabiliyor.

// Render 15 dakikada uyutuyor; bir dakika pay bırakılıyor.
export const AWAKE_WINDOW_MS = 14 * 60 * 1000;
// Uyanma ~1 dakika sürüyor; üstüne biraz pay.
export const COLD_START_TIMEOUT_MS = 70000;
// Bu süreden kısa bekleyişlerde not gösterilmez (sunucu zaten uyanık olabilir).
export const WAKE_HINT_DELAY_MS = 4000;

let lastResponseAt = 0;
let wakingRequests = 0;
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

// Uyku yalnızca bulut sunucusunda var; yerel ağdaki geliştirme sunucusu
// (http://…) ya hemen yanıt verir ya hiç vermez.
export function isCloudAddress(apiBaseUrl: string): boolean {
  return apiBaseUrl.startsWith("https://");
}

export function isServerAwake(now = Date.now()): boolean {
  return now - lastResponseAt < AWAKE_WINDOW_MS;
}

// Sunucudan herhangi bir yanıt (hata kodu dahil) geldiğinde çağrılır:
// yanıt verebildiğine göre uyanıktır.
export function markServerResponded(now = Date.now()) {
  lastResponseAt = now;
}

// Sunucu adresi değişince eski adresin uyanıklığı yeni adres için geçerli değil.
export function resetServerAwake() {
  lastResponseAt = 0;
}

export function timeoutFor(requestedMs: number, now = Date.now()): number {
  return isServerAwake(now) ? requestedMs : Math.max(requestedMs, COLD_START_TIMEOUT_MS);
}

// Bir istek başlarken çağrılır, dönen fonksiyon istek bitince çağrılır.
// Sunucu uyanık değilse ve istek WAKE_HINT_DELAY_MS'den uzun sürerse
// "uyanıyor" durumu açılır.
export function trackRequest(now = Date.now()): () => void {
  if (isServerAwake(now)) return () => {};

  let counted = false;
  const timer = setTimeout(() => {
    counted = true;
    wakingRequests += 1;
    notify();
  }, WAKE_HINT_DELAY_MS);

  return () => {
    clearTimeout(timer);
    if (counted) {
      wakingRequests -= 1;
      notify();
    }
  };
}

export function isServerWaking(): boolean {
  return wakingRequests > 0;
}

// useSyncExternalStore ile kullanılır (bkz. components/ServerWakingNotice.tsx).
export function subscribeServerWaking(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
