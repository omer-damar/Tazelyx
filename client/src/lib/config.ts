import Constants from "expo-constants";

import { resetServerAwake } from "./serverWake";

// Backend'in dinlediği port (receipt-ai/server.js).
export const API_PORT = 4000;

// Telefon (Expo Go) ile bilgisayar aynı ağda olmalıdır; "localhost" telefondan
// bilgisayara değil telefonun kendisine işaret eder. Bu yüzden adres kaynak
// koda yazılmaz, çalışma anında belirlenir:
//   0. Kullanıcı giriş ekranından bir sunucu adresi kaydettiyse o kullanılır
//      (yalnızca kurulu uygulamada; Expo Go'da bu alan görünmez). Ağ değişince
//      uygulamayı yeniden derlemeden adresi güncellemeyi sağlar.
//   1. EXPO_PUBLIC_API_URL tanımlıysa (client/.env.local veya derleme anında
//      verilen ortam değişkeni) o kullanılır,
//      örn. EXPO_PUBLIC_API_URL=http://<bilgisayarın-yerel-IP'si>:4000/api
//   2. Aksi hâlde Metro'nun telefona verdiği adres (Expo Go'nun QR ile bağlandığı
//      bilgisayar) kullanılır; backend aynı bilgisayarda çalıştığı için ağ
//      değişse bile elle bir şey güncellemek gerekmez.
//   3. Hiçbiri yoksa localhost (yalnızca emülatör/web için anlamlıdır).
function resolveDefaultApiBaseUrl(): string {
  const fromEnv = process.env.EXPO_PUBLIC_API_URL;
  if (fromEnv) return fromEnv;

  const metroHost = Constants.expoConfig?.hostUri?.split(":")[0];
  return `http://${metroHost || "localhost"}:${API_PORT}/api`;
}

export const DEFAULT_API_BASE_URL = resolveDefaultApiBaseUrl();

let apiBaseUrlOverride: string | null = null;

export function setApiBaseUrlOverride(url: string | null) {
  if (url !== apiBaseUrlOverride) resetServerAwake();
  apiBaseUrlOverride = url;
}

export function getApiBaseUrlOverride(): string | null {
  return apiBaseUrlOverride;
}

export function getApiBaseUrl(): string {
  return apiBaseUrlOverride ?? DEFAULT_API_BASE_URL;
}

// Expo Go içinde adres Metro'dan otomatik bulunduğu için sunucu adresi alanı
// yalnızca kurulu (bağımsız) uygulamada gösterilir.
export const CAN_EDIT_SERVER_ADDRESS = Constants.executionEnvironment !== "storeClient";
