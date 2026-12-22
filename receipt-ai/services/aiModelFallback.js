const OpenAI = require("openai");

// Ücretsiz katmanda her modelin kendi (genelde düşük) günlük istek kotası
// var — "en yeni" model takma adı (ör. gemini-flash-latest) en düşük kotalı
// olma eğiliminde. Bir model kotası dolduğunda (429) ya da geçici olarak
// aşırı yüklendiğinde (503) TÜM özelliğin çökmesi yerine, config.js >
// AI_MODEL_CHAIN'de tanımlı sıradaki modele geçilir. Model adı geçersiz/
// artık sunulmuyorsa (404) o da atlanır. Bir modelin isteği kendi zaman
// aşımı süresine kadar hiç yanıt vermemesi de (APIConnectionTimeoutError/
// APIConnectionError) aynı şekilde ele alınır — bir modelin yavaş/erişilemez
// olması diğerlerinin de öyle olacağı anlamına gelmez, zincirin orada
// tamamen ölmesindense bir sonraki model denenir.
//
// SADECE bu hata türlerinde bir sonrakine geçilir. Diğer hatalar (kimlik
// doğrulama, geçersiz istek gövdesi vb.) farklı bir modelle de aynı şekilde
// başarısız olur — hemen fırlatılır, zincir boşuna tüketilmez.
function isRetryableWithAnotherModel(error) {
  return (
    error instanceof OpenAI.RateLimitError ||
    error instanceof OpenAI.InternalServerError ||
    error instanceof OpenAI.NotFoundError ||
    error instanceof OpenAI.APIConnectionTimeoutError ||
    error instanceof OpenAI.APIConnectionError
  );
}

// Süreç belleğinde (process.memory) tutulan basit bir "kota tükendi" hafızası
// — sunucu her yeniden başladığında sıfırlanır, kalıcı bir depoya (DB/Redis)
// gerek yok, amacı sadece AYNI sunucu çalışırken art arda gelen isteklerin
// zaten o gün kotası dolduğu bilinen bir modeli tekrar tekrar boşuna
// denememesi. 429 (RateLimitError = kota/hız sınırı) SADECE bu türde
// kaydediliyor — 503 (geçici aşırı yüklenme) birkaç saniye içinde
// kendiliğinden düzelebileceği için cooldown'a alınmıyor, her istekte
// yeniden denenmeye değer.
//
// Gerçek bir kullanıcı raporuyla bulundu: kotası dolu bir model her istekte
// yine de en baştan deneniyordu (5-10 sn boşa gidiyordu) — özellikle bir
// sunum/demo sırasında butona birkaç kez basıldığında bu, her seferinde
// tekrarlanan gereksiz bir gecikmeydi.
const QUOTA_COOLDOWN_MS = 60 * 60 * 1000; // 1 saat

// Yanıtı hangi sağlayıcının/modelin verdiği — uygulamada küçük bir not
// olarak gösteriliyor. SDK'nın yanıt nesnesini değiştirmemek için yanıta
// bağlı bir WeakMap'te tutulur; bkz. getAiSource.
const answeredBy = new WeakMap();

function getAiSource(response) {
  return (response && typeof response === "object" && answeredBy.get(response)) || null;
}

const PROVIDER_LABELS = { gemini: "Google Gemini", groq: "Groq", openai: "OpenAI" };

// Kullanıcıya gösterilecek kısa etiket: "gemini-3.6-flash · Google Gemini",
// "gpt-oss-120b · Groq". Groq model adlarındaki "openai/" gibi geliştirici
// öneki atılır (sağlayıcı adı zaten yanında).
function formatAiSource(source) {
  if (!source || !source.model) return null;
  const model = source.model.includes("/") ? source.model.split("/").pop() : source.model;
  const provider = PROVIDER_LABELS[source.provider] || source.provider;
  return provider ? `${model} · ${provider}` : model;
}

function remember(result, source) {
  if (result && typeof result === "object") answeredBy.set(result, source);
  return result;
}
const quotaCooldownUntil = new Map();

// Kalan süre bundan azsa yeni bir model denemeye değmez: o kadar kısa
// sürede yanıt vermesi pek olası değil, kullanıcı boşuna bekler.
const MIN_ATTEMPT_MS = 5 * 1000;

// Arkada denenmemiş bir model daha varsa, bir denemenin bütçenin tamamını
// yiyip ona hiç sıra bırakmaması için ayrılan pay. Gerçek bir olay
// (22.12.2026, bulut): iki model art arda yanıt vermeden asılı kalıp 75 sn'nin
// tamamını tüketti; o an çalışan tek model (flash-lite, ~4 sn) hiç denenmedi.
const RESERVE_FOR_NEXT_MS = 15 * 1000;

// Arkada yedek SAĞLAYICI varken tek bir modele verilecek en uzun süre. Gerçek
// olay (22.12.2026, emülatör testi): Gemini'nin son modeli 45 sn yanıtsız
// kaldı, tarif ancak ~70 sn'de Groq'tan geldi. Çalışan Gemini modelleri
// (reasoning_effort=low) 3-10 sn'de, Groq ~5 sn'de yanıt veriyor.
const MAX_ATTEMPT_WITH_BACKUP_MS = 30 * 1000;

// deadlineMs (isteğe bağlı): zincirin TOPLAM süre bütçesi. Verilirse her
// deneme yalnızca kalan süre kadar beklenir ve kalan süre MIN_ATTEMPT_MS'nin
// altına düşünce yeni model denenmez; son gerçek hata fırlatılır (çağıranlar
// zaman aşımı/kota/5xx hatalarını zaten anlamlı mesajlara çeviriyor).
async function createChatCompletionWithFallback(
  client,
  modelChain,
  requestOptions,
  { deadlineMs, maxAttemptMs, trace } = {}
) {
  // trace (isteğe bağlı): yönetim panelindeki AI kullanım kaydı için her
  // denemenin sonucu buraya eklenir (bkz. createChatCompletionAcrossProviders).
  const note = (attempt) => trace?.attempts.push({ provider: trace.provider, ...attempt });
  let lastError;
  const now = Date.now();
  const startedAt = now;

  // İstemcinin kendi zaman aşımı kalan süreden kısaysa o geçerli kalır.
  // Arkada denenecek model varsa kalan süreden RESERVE_FOR_NEXT_MS ona
  // ayrılır; ayrıldıktan sonra MIN_ATTEMPT_MS bile kalmıyorsa ayırmaya
  // değmez, bu deneme kalan sürenin tamamını alır.
  function attemptOptions(hasLaterModel) {
    if (!deadlineMs) return undefined;
    const remaining = deadlineMs - (Date.now() - startedAt);
    let budget = remaining;
    if (hasLaterModel && remaining - RESERVE_FOR_NEXT_MS >= MIN_ATTEMPT_MS) {
      budget = remaining - RESERVE_FOR_NEXT_MS;
    }
    if (maxAttemptMs) budget = Math.min(budget, maxAttemptMs);
    return { timeout: Math.max(1, Math.min(budget, client.timeout ?? budget)) };
  }

  function isCoolingDown(model) {
    const expiresAt = quotaCooldownUntil.get(model);
    return Boolean(expiresAt && expiresAt > now);
  }

  function create(model, hasLaterModel = false) {
    const options = attemptOptions(hasLaterModel);
    const body = { ...requestOptions, model };
    return options
      ? client.chat.completions.create(body, options)
      : client.chat.completions.create(body);
  }

  for (const [index, model] of modelChain.entries()) {
    const cooldownExpiresAt = quotaCooldownUntil.get(model);
    if (cooldownExpiresAt && cooldownExpiresAt > now) {
      const minutesLeft = Math.ceil((cooldownExpiresAt - now) / 60000);
      console.warn(
        `AI modeli "${model}" kota nedeniyle atlanıyor (yaklaşık ${minutesLeft} dk sonra tekrar denenecek)`
      );
      note({ model, outcome: "skipped", status: "cooldown" });
      continue;
    }

    if (lastError && deadlineMs && deadlineMs - (Date.now() - startedAt) < MIN_ATTEMPT_MS) {
      console.warn(
        `AI model zincirinin süre bütçesi (${deadlineMs / 1000} sn) doldu, "${model}" ve sonrası denenmiyor`
      );
      break;
    }

    try {
      const hasLaterModel = modelChain.slice(index + 1).some((m) => !isCoolingDown(m));
      const result = await create(model, hasLaterModel);
      quotaCooldownUntil.delete(model);
      note({ model, outcome: "ok" });
      return remember(result, { model });
    } catch (error) {
      note({ model, outcome: "failed", status: errorStatus(error) });
      if (!isRetryableWithAnotherModel(error)) throw error;

      lastError = error;
      if (error instanceof OpenAI.RateLimitError) {
        quotaCooldownUntil.set(model, now + QUOTA_COOLDOWN_MS);
      }
      console.warn(
        `AI modeli "${model}" kullanılamadı (${error.status}), sıradaki modele geçiliyor...`
      );
    }
  }

  // Zincirdeki HİÇBİR model işe yaramadı (denenenler dahil, cooldown'da
  // atlananlar dahil) — çağıran taraf zaten (recipes.js'te olduğu gibi)
  // RateLimitError/InternalServerError'a göre anlamlı bir mesaj gösteriyor,
  // o yüzden son GERÇEKTEN denenen hatayı olduğu gibi yukarı fırlatmak
  // yeterli. Eğer TÜM modeller cooldown'daysa (lastError hiç set edilmediyse)
  // zincirdeki ilk modelin cooldown'unu yine de bir kez zorla dener —
  // sessizce "hiçbir şey denemeden" başarısız olmamak için.
  if (!lastError) {
    try {
      const result = await create(modelChain[0]);
      note({ model: modelChain[0], outcome: "ok" });
      return remember(result, { model: modelChain[0] });
    } catch (error) {
      note({ model: modelChain[0], outcome: "failed", status: errorStatus(error) });
      throw error;
    }
  }

  throw lastError;
}

function errorStatus(error) {
  return String(error?.status ?? error?.constructor?.name ?? "Error");
}

// Kota beklemesindeki modeller (panelde "şu an bekleyen modeller").
// Sunucu belleğinde tutulduğu için sunucu yeniden başlayınca sıfırlanır.
function getQuotaCooldowns(now = Date.now()) {
  return [...quotaCooldownUntil.entries()]
    .filter(([, until]) => until > now)
    .map(([model, until]) => ({ model, until: new Date(until).toISOString() }));
}

// Yönetim panelindeki acil durum anahtarı: AI kapalıyken hiçbir sağlayıcıya
// istek gönderilmez, çağıranlar bu hatayı alır (fiş okuma kural tabanlı
// okuyucuya, raf ömrü varsayılan süreye düşer; tarif önerisi 503 döner).
class AiDisabledError extends Error {
  constructor() {
    super("AI özellikleri yönetici tarafından geçici olarak kapatıldı.");
    this.name = "AiDisabledError";
    this.status = 503;
  }
}

// app.js veritabanındaki ayarı okuyan fonksiyonu bağlar; bağlanmamışsa
// (birim testleri) AI her zaman açık sayılır.
let availabilityCheck = null;

function setAiAvailabilityCheck(check) {
  availabilityCheck = check;
}

// AI çağrısı bitince (başarılı ya da değil) çağrılan kayıt fonksiyonu;
// app.js veritabanına yazan sürümü bağlar. Bağlanmamışsa (birim testleri)
// hiçbir şey yapılmaz. Kayıt hatası asla AI çağrısını etkilemez.
let usageRecorder = null;

function setAiUsageRecorder(recorder) {
  usageRecorder = recorder;
}

function reportUsage(entry) {
  if (!usageRecorder) return;
  try {
    Promise.resolve(usageRecorder(entry)).catch(() => {});
  } catch {
    // yoksay
  }
}

function allModelsCoolingDown(modelChain) {
  const now = Date.now();
  return modelChain.every((model) => {
    const expiresAt = quotaCooldownUntil.get(model);
    return Boolean(expiresAt && expiresAt > now);
  });
}

// Birincil sağlayıcının TÜM model zinciri başarısız olursa sıradaki
// sağlayıcıya (ör. Gemini → Groq) geçer. stages: [{ name, client,
// modelChain, extraParams }] — services/aiProviders.js üretir. Her
// sağlayıcı kendi modelleri arasında yukarıdaki zincir mantığını aynen
// kullanır; extraParams (ör. reasoning_effort) her sağlayıcıya ayrı eklenir.
//
// Gerçek olay (22.12.2026): Gemini'nin dört modeli de aynı anda 429/503/
// yanıtsızdı; tarif önerisi tamamen kullanılamaz hale geldi.
//
// Arkada yedek sağlayıcı varsa toplam bütçeden ona RESERVE_FOR_NEXT_MS
// ayrılır (model zincirindeki aynı gerekçe). Bir sağlayıcının bütün modelleri
// kota cooldown'undaysa ve arkada yedek varsa o sağlayıcı hiç denenmez.
async function createChatCompletionAcrossProviders(
  stages,
  requestOptions,
  { deadlineMs, service = "other" } = {}
) {
  if (availabilityCheck && !(await availabilityCheck())) throw new AiDisabledError();

  const startedAt = Date.now();
  const trace = { provider: null, attempts: [] };
  try {
    const result = await runAcrossProviders(stages, requestOptions, deadlineMs, startedAt, trace);
    const source = getAiSource(result);
    reportUsage({
      service,
      ok: true,
      provider: source?.provider,
      model: source?.model,
      durationMs: Date.now() - startedAt,
      attempts: trace.attempts,
    });
    return result;
  } catch (error) {
    reportUsage({
      service,
      ok: false,
      durationMs: Date.now() - startedAt,
      attempts: trace.attempts,
      errorKind: errorStatus(error),
    });
    throw error;
  }
}

async function runAcrossProviders(stages, requestOptions, deadlineMs, startedAt, trace) {
  let lastError;

  for (const [index, stage] of stages.entries()) {
    const hasLaterStage = stages
      .slice(index + 1)
      .some((later) => !allModelsCoolingDown(later.modelChain));

    if (hasLaterStage && allModelsCoolingDown(stage.modelChain)) {
      console.warn(`AI sağlayıcısı "${stage.name}" kota nedeniyle atlanıyor, yedeğe geçiliyor`);
      trace.attempts.push({ provider: stage.name, outcome: "skipped", status: "cooldown" });
      continue;
    }
    trace.provider = stage.name;

    let stageDeadlineMs;
    if (deadlineMs) {
      const remaining = deadlineMs - (Date.now() - startedAt);
      if (lastError && remaining < MIN_ATTEMPT_MS) break;
      stageDeadlineMs =
        hasLaterStage && remaining - RESERVE_FOR_NEXT_MS >= MIN_ATTEMPT_MS
          ? remaining - RESERVE_FOR_NEXT_MS
          : remaining;
    }

    try {
      const result = await createChatCompletionWithFallback(
        stage.client,
        stage.modelChain,
        { ...requestOptions, ...(stage.extraParams || {}) },
        {
          deadlineMs: stageDeadlineMs,
          maxAttemptMs: hasLaterStage ? MAX_ATTEMPT_WITH_BACKUP_MS : undefined,
          trace,
        }
      );
      return remember(result, { provider: stage.name, model: getAiSource(result)?.model });
    } catch (error) {
      if (!hasLaterStage || !isRetryableWithAnotherModel(error)) throw error;
      lastError = error;
      console.warn(
        `AI sağlayıcısı "${stage.name}" kullanılamadı (${error.status ?? error.constructor.name}), yedek sağlayıcıya geçiliyor...`
      );
    }
  }

  throw lastError;
}

module.exports = {
  createChatCompletionWithFallback,
  createChatCompletionAcrossProviders,
  getAiSource,
  formatAiSource,
  getQuotaCooldowns,
  setAiUsageRecorder,
  setAiAvailabilityCheck,
  AiDisabledError,
  MIN_ATTEMPT_MS,
  RESERVE_FOR_NEXT_MS,
};
