import { File } from "expo-file-system";

import { getApiBaseUrl } from "./config";
import { recipeOptionsQuery, type RecipeOptions } from "./recipeOptions";
import {
  COLD_START_TIMEOUT_MS,
  isCloudAddress,
  isServerAwake,
  markServerResponded,
  timeoutFor,
  trackRequest,
} from "./serverWake";

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

// JWT'ler 7 gün sonra süresi doluyor (bkz. receipt-ai/services/auth.js >
// JWT_EXPIRES_IN). SecureStore'da bir token bulunması tek başına "giriş
// yapılmış" anlamına gelmez — süresi dolmuş bir token'la her istek 401
// "Geçersiz veya süresi dolmuş token" döner. AuthContext, uygulama
// açılışında bu handler'ı kaydedip token'ı temizleyerek kullanıcıyı otomatik
// giriş ekranına düşürür.
// Sunucu oturumu bir sebeple kapattıysa (ör. hesap askıya alındı) code ve
// message handler'a iletilir; giriş ekranı süresi dolmuş oturumdan ayırt
// edebilsin.
export type UnauthorizedInfo = { code?: string; message?: string };

let onUnauthorized: ((info: UnauthorizedInfo) => void) | null = null;

export function setUnauthorizedHandler(handler: ((info: UnauthorizedInfo) => void) | null) {
  onUnauthorized = handler;
}

// Yanlış Wi-Fi ağındaki bir kullanıcı için (hardcoded LAN IP hiç yanıt
// vermez) fetch'in platform varsayılan zaman aşımı çok uzun (genelde 60 sn+)
// — bu süre boyunca ekranda "yükleniyor" dönüp durur, iptal etme veya "bağlantını
// kontrol et" gibi bir geri bildirim yok. 15 sn sonra isteği kendimiz iptal
// edip anlaşılır bir hata mesajı veriyoruz.
const REQUEST_TIMEOUT_MS = 15000;

// /recipes/suggest bir AI çağrısı (backend'de artık bir model kotası dolarsa
// sırayla bir sonrakine geçen bir zincir var, bkz. services/aiModelFallback.js
// — her deneme birkaç saniye sürebiliyor, zincirdeki birden fazla model
// denenirse üst üste eklenir) + ardından her tarif için ayrı bir gerçek-tarif
// arama isteği (services/recipeSearch.js) yapıyor — sıradan bir CRUD
// isteğinden çok daha uzun sürebiliyor. Genel 15 sn'lik zaman aşımı bu uçta
// gerçek kullanımda sürekli tetikleniyordu (bkz. kullanıcı raporu, "Bağlantı
// zaman aşımına uğradı"). Zayıf/yavaş ağlarda (ör. telefon hotspot'u, bir
// tez sunumu provası sırasında ölçüldü) BAŞARILI tek bir model çağrısının
// bile 25-30 sn sürdüğü görüldü — backend tarafındaki model-başı zaman
// aşımı da buna göre 45 sn'ye çıkarıldı (bkz. services/recipeAi.js). İki
// model denenirse (biri başarısız, biri başarılı) + arama adımı toplamda
// 60 sn'yi de aşabildiği için pay 90 sn'ye çıkarıldı.
const AI_REQUEST_TIMEOUT_MS = 90000;

async function apiRequest<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    // multipart/form-data gövdesi (fiş yükleme). Verilirse JSON yerine bu
    // gönderilir ve Content-Type başlığı BİLEREK eklenmez: fetch, çok parçalı
    // gövde için gereken "boundary" değerini kendisi üretip ekler; elle
    // application/json yazmak isteği bozar.
    formData?: FormData;
    token?: string;
    timeoutMs?: number;
  } = {}
): Promise<T> {
  const { method = "GET", body, formData, token, timeoutMs = REQUEST_TIMEOUT_MS } = options;

  // AbortSignal.timeout() bir statik factory — Hermes'in bazı sürümlerinde
  // henüz yok, ve varsa/yoksa Jest (Node üzerinde çalışıyor, orada zaten var)
  // bu farkı hiç yakalayamaz. AbortController + setTimeout ikisinde de var
  // olan daha eski/temel API, bu yüzden ona geri dönüyoruz.
  const controller = new AbortController();
  // Bulut sunucusu uykudaysa (Render ücretsiz katmanı) uyanması ~1 dakika
  // sürer; o sırada zaman aşımı uzatılır (bkz. lib/serverWake.ts). Yerel ağ
  // adresinde uzatılmaz: yanlış Wi-Fi'deki kullanıcı hatayı yine hızlı görür.
  const baseUrl = getApiBaseUrl();
  const cloud = isCloudAddress(baseUrl);
  const timeoutId = setTimeout(
    () => controller.abort(),
    cloud ? timeoutFor(timeoutMs) : timeoutMs
  );
  const finishTracking = cloud ? trackRequest() : () => {};

  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        ...(formData ? {} : { "Content-Type": "application/json" }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: formData ?? (body ? JSON.stringify(body) : undefined),
      signal: controller.signal,
    });
    markServerResponded();
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new ApiError("Bağlantı zaman aşımına uğradı. İnternet/Wi-Fi bağlantını kontrol et.", 0);
    }
    throw new ApiError("Sunucuya ulaşılamadı. İnternet/Wi-Fi bağlantını kontrol et.", 0);
  } finally {
    clearTimeout(timeoutId);
    finishTracking();
  }

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    // Yalnızca token gönderilmiş bir istek 401 aldığında tetiklenir — login/
    // register gibi token'sız (herkese açık) uç noktalarda yanlış şifre de
    // 401 dönebilir, bu durumla karıştırılmamalı (o ekranların kendi hata
    // gösterimi zaten var, oturum sonlandırma akışını tetiklememeli).
    if (response.status === 401 && token) {
      onUnauthorized?.({ code: data.code, message: data.message });
    }
    throw new ApiError(data.message || "Bir şeyler ters gitti.", response.status);
  }

  return data as T;
}

// Sunucu adresi ekranı: verilen adresin gerçekten Tazelyx backend'i olduğunu
// /health ucunun yanıtındaki servis adıyla doğrular. Yanlış bir adres
// kaydedilmesin ve oturum bilgileri başka bir sunucuya gitmesin diye adres
// ancak bu kontrol geçerse kaydedilir.
// Yerel ağdaki bir adres ya hemen yanıt verir ya hiç vermez (6 sn yeter);
// https ile başlayan bir bulut adresi ise uykudan uyanıyor olabilir.
export async function checkServer(
  apiBaseUrl: string,
  timeoutMs = isCloudAddress(apiBaseUrl) ? COLD_START_TIMEOUT_MS : 6000
): Promise<boolean> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  const finishTracking = isCloudAddress(apiBaseUrl) ? trackRequest() : () => {};
  try {
    const response = await fetch(`${apiBaseUrl}/health`, { signal: controller.signal });
    if (!response.ok) return false;
    const data = await response.json().catch(() => ({}));
    return data?.service === "akilli-kiler-api";
  } catch {
    return false;
  } finally {
    clearTimeout(timeoutId);
    finishTracking();
  }
}

// Uygulama açılınca (ve uzun süre arka planda kaldıktan sonra öne gelince)
// sunucuyu arka planda uyandırır: kullanıcı giriş bilgilerini yazarken sunucu
// büyük ihtimalle uyanmış olur. Sonucu beklenmez, hata verirse sessizce geçer.
let wakeInFlight: Promise<void> | null = null;

export function wakeServer(): Promise<void> {
  const baseUrl = getApiBaseUrl();
  // Yerel ağdaki geliştirme sunucusu uyumaz; uyandırmaya gerek yok.
  if (!isCloudAddress(baseUrl) || isServerAwake()) return Promise.resolve();
  if (wakeInFlight) return wakeInFlight;

  wakeInFlight = (async () => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), COLD_START_TIMEOUT_MS);
    const finishTracking = trackRequest();
    try {
      await fetch(`${baseUrl}/health`, { signal: controller.signal });
      markServerResponded();
    } catch {
      // Ağ yoksa ya da sunucu yanıt vermediyse asıl istek kendi hatasını gösterir.
    } finally {
      clearTimeout(timeoutId);
      finishTracking();
      wakeInFlight = null;
    }
  })();
  return wakeInFlight;
}

export type AuthUser = {
  id: string;
  email: string;
  name: string;
  // Eski sürümde kaydedilmiş oturumlarda yok; yetki kontrolü her istekte
  // sunucuda yapılır, bu alan yalnızca "Yönetim paneli" girişini gösterir.
  role?: "user" | "admin";
};

export function getMe(token: string) {
  return apiRequest<{ user: AuthUser }>("/auth/me", { token });
}

export function registerUser(email: string, password: string, name: string) {
  return apiRequest<{ message: string; user: AuthUser }>("/auth/register", {
    method: "POST",
    body: { email, password, name },
  });
}

export function loginUser(email: string, password: string) {
  return apiRequest<{ message: string; token: string; user: AuthUser }>(
    "/auth/login",
    { method: "POST", body: { email, password } }
  );
}

export function resendVerificationEmail(email: string) {
  return apiRequest<{ message: string }>("/auth/resend-verification", {
    method: "POST",
    body: { email },
  });
}

export function requestPasswordReset(email: string) {
  return apiRequest<{ message: string }>("/auth/forgot-password", {
    method: "POST",
    body: { email },
  });
}

export function resetPassword(token: string, newPassword: string) {
  return apiRequest<{ message: string }>("/auth/reset-password", {
    method: "POST",
    body: { token, newPassword },
  });
}

export function deleteAccount(token: string) {
  return apiRequest<{ message: string }>("/auth/account", {
    method: "DELETE",
    token,
  });
}

export type Product = {
  _id: string;
  name: string;
  quantity: number;
  unit: string;
  source: string;
  estimatedShelfLifeDays: number;
  estimatedExpireDate: string | null;
  manualExpireDate: string | null;
  effectiveExpireDate: string | null;
  expireDateSource: "estimated" | "manual";
  createdAt: string;
};

export function getProducts(token: string) {
  return apiRequest<{ message: string; count: number; products: Product[] }>(
    "/products",
    { token }
  );
}

export function getProduct(token: string, id: string) {
  return apiRequest<{ message: string; product: Product }>(`/products/${id}`, { token });
}

export function createProduct(
  token: string,
  input: { name: string; quantity: number; unit: string; manualExpireDate?: string }
) {
  return apiRequest<{ message: string; product: Product }>("/products", {
    method: "POST",
    token,
    body: input,
  });
}

export function updateProduct(
  token: string,
  id: string,
  input: Partial<{ name: string; quantity: number; unit: string; manualExpireDate: string | null }>
) {
  return apiRequest<{ message: string; product: Product }>(`/products/${id}`, {
    method: "PATCH",
    token,
    body: input,
  });
}

export function deleteProduct(token: string, id: string, reason?: "consumed" | "expired") {
  const query = reason ? `?reason=${reason}` : "";
  return apiRequest<{ message: string; product: Product }>(`/products/${id}${query}`, {
    method: "DELETE",
    token,
  });
}

export type DashboardSummary = {
  totalProducts: number;
  expiringSoon: number;
  manualExpire: number;
  estimatedExpire: number;
  runningLow: number;
};

export function getDashboardSummary(token: string) {
  return apiRequest<DashboardSummary>("/dashboard/summary", { token });
}

export function getExpiringSoonProducts(token: string, days?: number) {
  const query = days ? `?days=${days}` : "";
  return apiRequest<{ message: string; count: number; products: Product[] }>(
    `/products/expiring-soon${query}`,
    { token }
  );
}

// 1 porsiyon için yapay zekâ tahmini; sunucu tutarsız tahminleri null yapar.
export type Nutrition = { calories: number; protein: number; carbs: number; fat: number };

export type Recipe = {
  title: string;
  description: string;
  category: string;
  servings: string;
  ingredients: string[];
  steps: string[];
  estimatedTime: string;
  tip: string;
  // "Birkaç eksik olabilir" modunda kilerde olmayan malzemeler; diğer modlarda boş.
  missingIngredients?: string[];
  nutrition?: Nutrition | null;
  sourceLink: { title: string; url: string } | null;
};

export type PrioritizedProduct = {
  name: string;
  quantity: number;
  unit: string;
  effectiveExpireDate: string | null;
  expireDateSource: "estimated" | "manual";
};

export function getRecipeSuggestions(token: string, options?: RecipeOptions) {
  const query = options ? `?${recipeOptionsQuery(options)}` : "";
  return apiRequest<{
    message: string;
    prioritizedProducts: PrioritizedProduct[];
    recipes: { recipes: Recipe[] };
    // Tarifleri üreten model (ör. "gpt-oss-120b · Groq"); eski sunucularda yok.
    aiModel?: string | null;
  }>(`/recipes/suggest${query}`, { token, timeoutMs: AI_REQUEST_TIMEOUT_MS });
}

export type ParsedProduct = { name: string; quantity: number; unit: string };

export type UploadReceiptResult = {
  message: string;
  parsedProducts: ParsedProduct[];
  // Fişi ayrıştıran AI modelinin etiketi, AI kullanılamadıysa "rules"
  // (kural tabanlı ayrıştırıcı). Eski sunucularda yok.
  parsedBy?: string;
};

// Fiş yükleme JSON değil multipart/form-data gönderiyor: apiRequest() gövdeyi
// FormData olarak alır ve Content-Type'ı bilerek eklemez (boundary'yi fetch
// üretir; elle "application/json" yazmak isteği bozar).
export async function uploadReceipt(
  token: string,
  file: { uri: string; name: string; mimeType: string }
) {
  // SDK 58'de global fetch (expo/fetch) çok parçalı gövdede React Native'in eski
  // `{ uri, name, type }` dosya nesnesini kabul etmiyor ("Unsupported
  // FormDataPart implementation"); bayt okuyabilen (bytes()) Blob benzeri bir
  // parça gerekiyor. Baytları expo-file-system'in File sınıfı okur; dosya adı ve
  // MIME türünü (sunucudaki tür denetimi için) biz veriyoruz.
  const formData = new FormData();
  formData.append("receipt", {
    name: file.name,
    type: file.mimeType,
    bytes: () => new File(file.uri).bytes(),
  } as unknown as Blob);

  // Fiş yükleme de ortak apiRequest yolundan geçer: OCR + yapay zekâ ayrıştırma
  // (zincirde birden fazla model denenebilir) uzun sürebildiği için AI
  // zaman aşımı (90 sn) kullanılır; 401 gelirse oturum sonlandırılır.
  return apiRequest<UploadReceiptResult>("/upload", {
    method: "POST",
    token,
    formData,
    timeoutMs: AI_REQUEST_TIMEOUT_MS,
  });
}

export type UploadedReceiptRecord = {
  _id: string;
  originalFilename: string;
  createdAt: string;
};

export function getUploadHistory(token: string) {
  return apiRequest<{ message: string; count: number; receipts: UploadedReceiptRecord[] }>(
    "/upload/history",
    { token }
  );
}

export type WasteScoreRange = "week" | "month" | "year" | "all";

export type WasteScoreEvent = {
  productName: string;
  reason: "consumed" | "expired";
  wasRescue: boolean;
  createdAt: string;
};

export type WasteScore = {
  range: WasteScoreRange;
  score: number | null;
  eventCount: number;
  consumedCount: number;
  expiredCount: number;
  rescueBonus: number;
  totalRescueCount: number;
  events: WasteScoreEvent[];
};

export function getWasteScore(token: string, range?: WasteScoreRange) {
  const query = range ? `?range=${range}` : "";
  return apiRequest<WasteScore>(`/waste-score${query}`, { token });
}

export function createProductsBulk(
  token: string,
  products: { name: string; quantity: number; unit: string; manualExpireDate?: string }[]
) {
  // Her ürün için (manuel tarih girilmemişse) sunucu tarafında ayrı bir AI
  // raf-ömrü tahmini yapılıyor (bkz. routes/products.js > mapWithConcurrency,
  // en fazla 5 eşzamanlı) — kalabalık bir fişte bu, tek bir CRUD isteğinden
  // çok daha uzun sürebiliyor.
  return apiRequest<{ message: string; count: number; products: Product[] }>(
    "/products/bulk",
    { method: "POST", token, body: { products }, timeoutMs: AI_REQUEST_TIMEOUT_MS }
  );
}

export type RunningLowProduct = {
  productId: string;
  name: string;
  quantity: number;
  unit: string;
  dailyRate: number;
  predictedDaysRemaining: number;
};

export function getRunningLowProducts(token: string) {
  return apiRequest<{ message: string; count: number; products: RunningLowProduct[] }>(
    "/predictions/running-low",
    { token }
  );
}

export type ShoppingListItem = {
  _id: string;
  name: string;
  quantity: number | null;
  unit: string | null;
  isChecked: boolean;
  source: "manual" | "prediction";
  createdAt: string;
};

export function getShoppingList(token: string) {
  return apiRequest<{ message: string; count: number; items: ShoppingListItem[] }>(
    "/shopping-list",
    { token }
  );
}

export function addShoppingListItem(
  token: string,
  input: { name: string; quantity?: number; unit?: string; source?: "manual" | "prediction" }
) {
  return apiRequest<{ message: string; item: ShoppingListItem }>("/shopping-list", {
    method: "POST",
    token,
    body: input,
  });
}

export function updateShoppingListItem(
  token: string,
  id: string,
  input: Partial<{ name: string; quantity: number | null; unit: string | null; isChecked: boolean }>
) {
  return apiRequest<{ message: string; item: ShoppingListItem }>(`/shopping-list/${id}`, {
    method: "PATCH",
    token,
    body: input,
  });
}

export function deleteShoppingListItem(token: string, id: string) {
  return apiRequest<{ message: string; item: ShoppingListItem }>(`/shopping-list/${id}`, {
    method: "DELETE",
    token,
  });
}

// "Bu tarifi yaptım": tarifin malzemelerinden kilerde olanlar ve önerilen
// düşülecek miktar (çevrilemeyen ölçülerde null — kullanıcı seçer).
export type CookedMatch = {
  productId: string;
  name: string;
  unit: string;
  available: number;
  ingredient: string;
  suggestedQuantity: number | null;
  effectiveExpireDate: string | null;
};

export type CookedResult = {
  message: string;
  finished: string[];
  reduced: { name: string; remaining: number; unit: string }[];
  rescued: string[];
};

export function previewCookedRecipe(token: string, ingredients: string[]) {
  return apiRequest<{ matches: CookedMatch[] }>("/recipes/cooked/preview", {
    method: "POST",
    token,
    body: { ingredients },
  });
}

export function applyCookedRecipe(token: string, items: { productId: string; quantity: number }[]) {
  return apiRequest<CookedResult>("/recipes/cooked", {
    method: "POST",
    token,
    body: { items },
  });
}

export type SavedRecipe = {
  _id: string;
  title: string;
  recipe: Recipe;
  createdAt: string;
};

export function getSavedRecipes(token: string) {
  return apiRequest<{ count: number; items: SavedRecipe[] }>("/recipes/saved", { token });
}

export function saveRecipe(token: string, recipe: Recipe) {
  return apiRequest<{ message: string; item: SavedRecipe }>("/recipes/saved", {
    method: "POST",
    token,
    body: { recipe },
  });
}

export function deleteSavedRecipe(token: string, id: string) {
  return apiRequest<{ message: string; item: SavedRecipe }>(`/recipes/saved/${id}`, {
    method: "DELETE",
    token,
  });
}

// Yönetim paneli (yalnızca rolü "admin" olan hesaplar). Yalnızca toplam
// sayılar döner; hiçbir kullanıcının kişisel verisi yok.
export type AdminOverview = {
  users: {
    total: number;
    verified: number;
    unverified: number;
    newLast7Days: number;
    newLast30Days: number;
    activeLast7Days: number;
    signupsByDay: { date: string; count: number }[];
  };
  impact: {
    consumed: number;
    expired: number;
    rescued: number;
    quantityReduced: number;
    consumedRatio: number | null;
    averageWasteScore: number | null;
    usersWithScore: number;
    productsInPantries: number;
    expiringSoon: number;
  };
  generatedAt: string;
};

export function getAdminOverview(token: string) {
  return apiRequest<AdminOverview>("/admin/overview", { token });
}

export type AdminAiUsage = {
  windowDays: number;
  calls: number;
  failed: number;
  failureRate: number | null;
  backupRate: number | null;
  avgMs: number | null;
  byService: { service: "receipt" | "recipes" | "shelfLife"; calls: number; failed: number; avgMs: number | null }[];
  byModel: { label: string; count: number }[];
  daily: { date: string; calls: number; failed: number }[];
  cooldowns: { model: string; until: string }[];
  dailyQuotas: { name: string; max: number; used: number; remaining: number }[];
};

export function getAdminAiUsage(token: string) {
  return apiRequest<AdminAiUsage>("/admin/ai-usage", { token });
}

export type AdminServerError = {
  method: string;
  path: string;
  status: number;
  errorName?: string;
  createdAt: string;
};

export function getAdminErrors(token: string) {
  return apiRequest<{ errors: AdminServerError[] }>("/admin/errors", { token });
}

export type AdminActionType =
  | "ai_off"
  | "ai_on"
  | "announcement_publish"
  | "announcement_unpublish"
  | "user_suspend"
  | "user_unsuspend"
  | "user_resend_verification"
  | "user_delete"
  | "demo_refresh"
  | "demo_undo";

export type AdminAction = {
  id: string;
  action: AdminActionType;
  adminEmail: string;
  // Maskelenmiş (ör. "te***@ornek.com")
  targetEmail?: string;
  details?: {
    text?: string;
    tone?: AnnouncementTone;
    deletedProducts?: number;
    insertedProducts?: number;
    insertedLogs?: number;
  };
  createdAt: string;
};

export function getAdminActions(token: string) {
  return apiRequest<{ actions: AdminAction[] }>("/admin/actions", { token });
}

export type AnnouncementTone = "info" | "warning";

export type Announcement = { text: string; tone: AnnouncementTone; updatedAt: string | null };

export type DemoRefreshInfo = {
  createdAt: string;
  undoneAt: string | null;
  summary: { deletedProducts: number; insertedProducts: number; insertedLogs: number };
};

export type AdminSettings = {
  aiEnabled: boolean;
  announcement: Announcement & { active: boolean };
  demo?: { configured: boolean; accountFound: boolean; lastRefresh: DemoRefreshInfo | null };
};

export function getAdminSettings(token: string) {
  return apiRequest<AdminSettings>("/admin/settings", { token });
}

export function updateAdminSettings(
  token: string,
  patch: { aiEnabled?: boolean; announcement?: { text: string; tone: AnnouncementTone; active: boolean } }
) {
  return apiRequest<AdminSettings>("/admin/settings", { method: "PUT", body: patch, token });
}

// Demo yenileme onlarca kayıt yazdığı için varsayılan süreden uzun bekler.
export function refreshDemoAccount(token: string) {
  return apiRequest<{ lastRefresh: DemoRefreshInfo }>("/admin/demo/refresh", {
    method: "POST",
    token,
    timeoutMs: 60000,
  });
}

export function undoDemoRefresh(token: string) {
  return apiRequest<{ lastRefresh: DemoRefreshInfo }>("/admin/demo/undo", {
    method: "POST",
    token,
    timeoutMs: 60000,
  });
}

export type AdminUser = {
  id: string;
  email: string;
  name: string;
  emailVerified: boolean;
  suspended: boolean;
  role: "user" | "admin";
  createdAt: string;
  productCount: number;
  isSelf: boolean;
};

export function getAdminUsers(token: string, query = "") {
  const search = query.trim() ? `?q=${encodeURIComponent(query.trim())}` : "";
  return apiRequest<{ total: number; users: AdminUser[] }>(`/admin/users${search}`, { token });
}

export function setUserSuspended(token: string, userId: string, suspended: boolean) {
  return apiRequest<{ message: string }>(`/admin/users/${userId}/suspend`, {
    method: "POST",
    body: { suspended },
    token,
  });
}

export function resendUserVerification(token: string, userId: string) {
  return apiRequest<{ message: string }>(`/admin/users/${userId}/resend-verification`, {
    method: "POST",
    token,
  });
}

export function deleteUserAsAdmin(token: string, userId: string, confirmEmail: string) {
  return apiRequest<{ message: string }>(`/admin/users/${userId}`, {
    method: "DELETE",
    body: { confirmEmail },
    token,
  });
}

export function getAnnouncement(token: string) {
  return apiRequest<{ announcement: Announcement | null }>("/announcement", { token });
}
