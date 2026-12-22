const OpenAI = require("openai");
const {
  createChatCompletionWithFallback,
  createChatCompletionAcrossProviders,
  getAiSource,
  formatAiSource,
  setAiUsageRecorder,
} = require("../services/aiModelFallback");

function fakeClientThatFailsThenSucceeds(failuresByModel) {
  return {
    chat: {
      completions: {
        create: jest.fn(async ({ model }) => {
          const failure = failuresByModel[model];
          if (failure) throw failure;
          return { model, ok: true };
        }),
      },
    },
  };
}

// aiModelFallback.js, hangi modelin kota nedeniyle (429) yakın zamanda
// başarısız olduğunu SÜREÇ belleğinde (modül seviyesinde, testler arası
// paylaşılan) hatırlıyor — bu yüzden burada HER testte, başka bir testin
// bıraktığı bir cooldown'a yanlışlıkla takılmamak için benzersiz model
// adları kullanılıyor (aynı "a"/"b" adı iki testte kullanılırsa, birinci
// testte "a" 429 alırsa ikinci testte "a" sessizce atlanır).
describe("createChatCompletionWithFallback", () => {
  it("uses the first model when it succeeds, without touching the rest of the chain", async () => {
    const client = fakeClientThatFailsThenSucceeds({});
    const result = await createChatCompletionWithFallback(client, ["t1-a", "t1-b", "t1-c"], {});
    expect(result).toEqual({ model: "t1-a", ok: true });
    expect(client.chat.completions.create).toHaveBeenCalledTimes(1);
  });

  it("falls back to the next model on a quota error (429)", async () => {
    const client = fakeClientThatFailsThenSucceeds({
      "t2-a": new OpenAI.RateLimitError(429, undefined, "quota exceeded", undefined),
    });
    const result = await createChatCompletionWithFallback(client, ["t2-a", "t2-b"], {});
    expect(result).toEqual({ model: "t2-b", ok: true });
  });

  it("falls back to the next model when the provider is overloaded (5xx)", async () => {
    const client = fakeClientThatFailsThenSucceeds({
      "t3-a": new OpenAI.InternalServerError(503, undefined, undefined, undefined),
    });
    const result = await createChatCompletionWithFallback(client, ["t3-a", "t3-b"], {});
    expect(result).toEqual({ model: "t3-b", ok: true });
  });

  it("falls back to the next model when a model name is unknown/unavailable (404)", async () => {
    const client = fakeClientThatFailsThenSucceeds({
      "t4-a": new OpenAI.NotFoundError(404, undefined, "model not found", undefined),
    });
    const result = await createChatCompletionWithFallback(client, ["t4-a", "t4-b"], {});
    expect(result).toEqual({ model: "t4-b", ok: true });
  });

  it("does NOT fall back on errors unrelated to model availability", async () => {
    const authError = new OpenAI.AuthenticationError(401, undefined, "bad key", undefined);
    const client = fakeClientThatFailsThenSucceeds({ "t5-a": authError });
    await expect(
      createChatCompletionWithFallback(client, ["t5-a", "t5-b"], {})
    ).rejects.toBe(authError);
    expect(client.chat.completions.create).toHaveBeenCalledTimes(1);
  });

  it("throws the last error when every model in the chain is exhausted", async () => {
    const lastError = new OpenAI.RateLimitError(429, undefined, "quota exceeded", undefined);
    const client = fakeClientThatFailsThenSucceeds({
      "t6-a": new OpenAI.RateLimitError(429, undefined, "quota exceeded", undefined),
      "t6-b": lastError,
    });
    await expect(
      createChatCompletionWithFallback(client, ["t6-a", "t6-b"], {})
    ).rejects.toBe(lastError);
  });

  it("passes the rest of the request options through unchanged", async () => {
    const client = fakeClientThatFailsThenSucceeds({});
    await createChatCompletionWithFallback(client, ["t7-a"], {
      messages: [{ role: "user", content: "merhaba" }],
      temperature: 0.5,
    });
    expect(client.chat.completions.create).toHaveBeenCalledWith({
      model: "t7-a",
      messages: [{ role: "user", content: "merhaba" }],
      temperature: 0.5,
    });
  });

  describe("quota cooldown (429'dan sonra bir modeli bir süre atlama)", () => {
    it("REGRESSION: bir model kota nedeniyle (429) başarısız olduktan sonra, aynı süreçteki bir sonraki çağrı o modeli hiç DENEMEDEN atlar", async () => {
      // Gerçek kullanıcı raporu: kotası dolu bir model her istekte yine de
      // en baştan deneniyordu (5-10 sn boşa gidiyordu) — özellikle bir
      // sunum sırasında butona birkaç kez basıldığında bu tekrarlanıyordu.
      const client = fakeClientThatFailsThenSucceeds({
        "cooldown-1": new OpenAI.RateLimitError(429, undefined, "quota exceeded", undefined),
      });

      await createChatCompletionWithFallback(client, ["cooldown-1", "cooldown-2"], {});
      expect(client.chat.completions.create).toHaveBeenCalledTimes(2);

      client.chat.completions.create.mockClear();
      await createChatCompletionWithFallback(client, ["cooldown-1", "cooldown-2"], {});
      // "cooldown-1" hiç çağrılmadı (cooldown'da), sadece "cooldown-2" denendi.
      expect(client.chat.completions.create).toHaveBeenCalledTimes(1);
      expect(client.chat.completions.create).toHaveBeenCalledWith(
        expect.objectContaining({ model: "cooldown-2" })
      );
    });

    it("geçici aşırı yüklenme (503) bir modeli cooldown'a ALMAZ — bir sonraki çağrıda yine denenir", async () => {
      const client = fakeClientThatFailsThenSucceeds({
        "no-cooldown-1": new OpenAI.InternalServerError(503, undefined, undefined, undefined),
      });

      await createChatCompletionWithFallback(client, ["no-cooldown-1", "no-cooldown-2"], {});
      client.chat.completions.create.mockClear();

      await createChatCompletionWithFallback(client, ["no-cooldown-1", "no-cooldown-2"], {});
      // "no-cooldown-1" yine denendi (503 cooldown'a almaz), sadece o
      // yeniden başarısız olduğu için "no-cooldown-2"ye geçildi.
      expect(client.chat.completions.create).toHaveBeenCalledTimes(2);
      expect(client.chat.completions.create.mock.calls[0][0]).toEqual(
        expect.objectContaining({ model: "no-cooldown-1" })
      );
    });

    it("cooldown süresi dolunca model tekrar denenir ve başarılı olursa kaydı temizlenir", async () => {
      jest.useFakeTimers();
      try {
        const client = fakeClientThatFailsThenSucceeds({
          "expires-1": new OpenAI.RateLimitError(429, undefined, "quota exceeded", undefined),
        });
        await createChatCompletionWithFallback(client, ["expires-1", "expires-2"], {});

        // Cooldown süresi (1 saat) + biraz fazlası kadar ileri sar.
        jest.advanceTimersByTime(61 * 60 * 1000);

        // Artık "expires-1" başarılı olsun.
        client.chat.completions.create = jest.fn(async ({ model }) => ({ model, ok: true }));
        const result = await createChatCompletionWithFallback(
          client,
          ["expires-1", "expires-2"],
          {}
        );
        expect(result).toEqual({ model: "expires-1", ok: true });
      } finally {
        jest.useRealTimers();
      }
    });
  });

  describe("zincirin toplam süre bütçesi (deadlineMs)", () => {
    function timeoutError() {
      return new OpenAI.APIConnectionTimeoutError({ message: "Request timed out." });
    }

    it("REGRESSION: bütçe dolunca kalan modeller denenmez ve son gerçek hata fırlatılır", async () => {
      // Gerçek kullanıcı raporu (Android emülatör, 21.12.2026): üç model art
      // arda zaman aşımına düşünce toplam süre istemcinin 90 sn'sini aştı.
      jest.useFakeTimers();
      try {
        const lastError = timeoutError();
        const create = jest.fn(async () => {
          jest.advanceTimersByTime(60 * 1000); // her deneme 60 sn sürüp düşüyor
          throw create.mock.calls.length === 1 ? lastError : timeoutError();
        });
        const client = { timeout: 45 * 1000, chat: { completions: { create } } };

        await expect(
          createChatCompletionWithFallback(client, ["dl-a", "dl-b", "dl-c"], {}, { deadlineMs: 62 * 1000 })
        ).rejects.toBe(lastError);
        expect(create).toHaveBeenCalledTimes(1);
      } finally {
        jest.useRealTimers();
      }
    });

    it("her denemeye yalnızca kalan süre kadar zaman aşımı verir, istemci süresini aşmaz", async () => {
      jest.useFakeTimers();
      try {
        const create = jest.fn(async ({ model }) => {
          if (model === "dl2-a") {
            jest.advanceTimersByTime(40 * 1000);
            throw timeoutError();
          }
          return { model, ok: true };
        });
        const client = { timeout: 45 * 1000, chat: { completions: { create } } };

        const result = await createChatCompletionWithFallback(
          client,
          ["dl2-a", "dl2-b"],
          {},
          { deadlineMs: 75 * 1000 }
        );

        expect(result).toEqual({ model: "dl2-b", ok: true });
        expect(create.mock.calls[0][1]).toEqual({ timeout: 45 * 1000 });
        expect(create.mock.calls[1][1]).toEqual({ timeout: 35 * 1000 });
      } finally {
        jest.useRealTimers();
      }
    });

    it("REGRESSION: asılı kalan modeller bütçeyi bitirmeden sonraki modele süre bırakılır", async () => {
      // Gerçek olay (22.12.2026, bulut): iki model yanıt vermeden asılı kalıp
      // 75 sn'lik bütçenin tamamını tüketti, çalışan üçüncü model hiç denenmedi.
      jest.useFakeTimers();
      try {
        const create = jest.fn(async ({ model }, { timeout }) => {
          if (model !== "dl4-c") {
            jest.advanceTimersByTime(timeout); // zaman aşımına kadar asılı kalır
            throw timeoutError();
          }
          return { model, ok: true };
        });
        const client = { timeout: 45 * 1000, chat: { completions: { create } } };

        const result = await createChatCompletionWithFallback(
          client,
          ["dl4-a", "dl4-b", "dl4-c"],
          {},
          { deadlineMs: 75 * 1000 }
        );

        expect(result).toEqual({ model: "dl4-c", ok: true });
        expect(create.mock.calls.map((call) => call[1].timeout)).toEqual([45 * 1000, 15 * 1000, 15 * 1000]);
      } finally {
        jest.useRealTimers();
      }
    });

    it("bütçe verilmezse eski davranış sürer: tüm zincir denenir, ek seçenek gönderilmez", async () => {
      const client = fakeClientThatFailsThenSucceeds({
        "dl3-a": timeoutError(),
        "dl3-b": timeoutError(),
      });
      const result = await createChatCompletionWithFallback(client, ["dl3-a", "dl3-b", "dl3-c"], {});
      expect(result).toEqual({ model: "dl3-c", ok: true });
      expect(client.chat.completions.create.mock.calls[0]).toHaveLength(1);
    });
  });
});

describe("createChatCompletionAcrossProviders", () => {
  const overloaded = () => new OpenAI.InternalServerError(503, undefined, undefined, undefined);
  const quota = () => new OpenAI.RateLimitError(429, undefined, "quota", undefined);
  const stage = (name, modelChain, failures = {}, extraParams = {}) => ({
    name,
    modelChain,
    extraParams,
    client: fakeClientThatFailsThenSucceeds(failures),
  });

  it("birincil sağlayıcı çalışıyorsa yedeğe hiç dokunmaz", async () => {
    const primary = stage("gemini", ["xp1-a"]);
    const backup = stage("groq", ["xp1-g"]);
    const result = await createChatCompletionAcrossProviders([primary, backup], {});
    expect(result).toEqual({ model: "xp1-a", ok: true });
    expect(backup.client.chat.completions.create).not.toHaveBeenCalled();
  });

  it("REGRESSION: birincilin TÜM modelleri çökünce yedek sağlayıcıya geçer", async () => {
    // Gerçek olay (22.12.2026): Gemini'nin dört modeli de 429/503 verdi.
    const primary = stage("gemini", ["xp2-a", "xp2-b"], { "xp2-a": quota(), "xp2-b": overloaded() });
    const backup = stage("groq", ["xp2-g"]);
    const result = await createChatCompletionAcrossProviders([primary, backup], {});
    expect(result).toEqual({ model: "xp2-g", ok: true });
    expect(primary.client.chat.completions.create).toHaveBeenCalledTimes(2);
  });

  it("her sağlayıcıya yalnızca kendi ek parametrelerini gönderir", async () => {
    const primary = stage("gemini", ["xp3-a"], { "xp3-a": overloaded() }, { reasoning_effort: "low" });
    const backup = stage("groq", ["xp3-g"], {}, { seed: 1 });
    await createChatCompletionAcrossProviders([primary, backup], { temperature: 0.5 });
    expect(primary.client.chat.completions.create.mock.calls[0][0]).toEqual({
      temperature: 0.5,
      reasoning_effort: "low",
      model: "xp3-a",
    });
    expect(backup.client.chat.completions.create.mock.calls[0][0]).toEqual({
      temperature: 0.5,
      seed: 1,
      model: "xp3-g",
    });
  });

  it("model sorunu olmayan hatalarda (ör. 401) yedeğe geçmez", async () => {
    const authError = new OpenAI.AuthenticationError(401, undefined, "bad key", undefined);
    const primary = stage("gemini", ["xp4-a"], { "xp4-a": authError });
    const backup = stage("groq", ["xp4-g"]);
    await expect(createChatCompletionAcrossProviders([primary, backup], {})).rejects.toBe(authError);
    expect(backup.client.chat.completions.create).not.toHaveBeenCalled();
  });

  it("yedek de çökerse son hatayı fırlatır", async () => {
    const last = overloaded();
    const primary = stage("gemini", ["xp5-a"], { "xp5-a": overloaded() });
    const backup = stage("groq", ["xp5-g"], { "xp5-g": last });
    await expect(createChatCompletionAcrossProviders([primary, backup], {})).rejects.toBe(last);
  });

  it("birincilin bütün modelleri kota cooldown'undaysa onu hiç denemeden yedeğe gider", async () => {
    const first = stage("gemini", ["xp6-a"], { "xp6-a": quota() });
    await createChatCompletionAcrossProviders([first, stage("groq", ["xp6-g"])], {});
    const primary = stage("gemini", ["xp6-a"]);
    const backup = stage("groq", ["xp6-g"]);
    const result = await createChatCompletionAcrossProviders([primary, backup], {});
    expect(result).toEqual({ model: "xp6-g", ok: true });
    expect(primary.client.chat.completions.create).not.toHaveBeenCalled();
  });

  it("tek sağlayıcı varsa eski zincir davranışı aynen sürer", async () => {
    const only = stage("gemini", ["xp7-a", "xp7-b"], { "xp7-a": overloaded() });
    const result = await createChatCompletionAcrossProviders([only], {});
    expect(result).toEqual({ model: "xp7-b", ok: true });
  });

  it("bütçeden yedek sağlayıcıya pay ayırır", async () => {
    jest.useFakeTimers();
    try {
      const hang = jest.fn(async (body, { timeout }) => {
        jest.advanceTimersByTime(timeout);
        throw new OpenAI.APIConnectionTimeoutError({ message: "Request timed out." });
      });
      const primary = { name: "gemini", modelChain: ["xp8-a"], client: { chat: { completions: { create: hang } } } };
      const backup = stage("groq", ["xp8-g"]);
      const result = await createChatCompletionAcrossProviders([primary, backup], {}, { deadlineMs: 75 * 1000 });
      expect(result).toEqual({ model: "xp8-g", ok: true });
      // Yedek sağlayıcı varken tek denemeye en fazla 30 sn; kalan süre yedeğe kalır.
      expect(hang.mock.calls[0][1]).toEqual({ timeout: 30 * 1000 });
      expect(backup.client.chat.completions.create.mock.calls[0][1]).toEqual({ timeout: 45 * 1000 });
    } finally {
      jest.useRealTimers();
    }
  });
});

describe("yanıtı veren modelin kaydı (uygulamadaki küçük not için)", () => {
  const overloaded = () => new OpenAI.InternalServerError(503, undefined, undefined, undefined);

  it("yedek sağlayıcı yanıt verdiyse onun adını ve modelini kaydeder", async () => {
    const primary = { name: "gemini", modelChain: ["src1-a"], client: fakeClientThatFailsThenSucceeds({ "src1-a": overloaded() }) };
    const backup = { name: "groq", modelChain: ["openai/src1-g"], client: fakeClientThatFailsThenSucceeds({}) };
    const result = await createChatCompletionAcrossProviders([primary, backup], {});
    expect(getAiSource(result)).toEqual({ provider: "groq", model: "openai/src1-g" });
    expect(formatAiSource(getAiSource(result))).toBe("src1-g · Groq");
  });

  it("birincilin ikinci modeli yanıt verdiyse o model yazılır", async () => {
    const primary = { name: "gemini", modelChain: ["src2-a", "src2-b"], client: fakeClientThatFailsThenSucceeds({ "src2-a": overloaded() }) };
    const result = await createChatCompletionAcrossProviders([primary], {});
    expect(formatAiSource(getAiSource(result))).toBe("src2-b · Google Gemini");
  });

  it("bilinmeyen yanıt için null döner", () => {
    expect(getAiSource({})).toBeNull();
    expect(formatAiSource(null)).toBeNull();
  });
});

describe("AI kullanım kaydı (yönetim paneli için)", () => {
  const stage = (name, modelChain, failures = {}) => ({
    name,
    modelChain,
    client: fakeClientThatFailsThenSucceeds(failures),
  });
  let recorded;

  beforeEach(() => {
    recorded = [];
    setAiUsageRecorder((entry) => recorded.push(entry));
  });
  afterEach(() => setAiUsageRecorder(null));

  it("başarılı çağrıda servis, sağlayıcı, model ve denemeler kaydedilir", async () => {
    const primary = stage("gemini", ["rec1-a"], {
      "rec1-a": new OpenAI.InternalServerError(503, undefined, undefined, undefined),
    });
    const backup = stage("groq", ["rec1-g"]);
    await createChatCompletionAcrossProviders([primary, backup], {}, { service: "recipes" });

    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatchObject({ service: "recipes", ok: true, provider: "groq", model: "rec1-g" });
    expect(recorded[0].attempts).toEqual([
      { provider: "gemini", model: "rec1-a", outcome: "failed", status: "503" },
      { provider: "groq", model: "rec1-g", outcome: "ok" },
    ]);
    expect(typeof recorded[0].durationMs).toBe("number");
  });

  it("başarısız çağrı da hata türüyle kaydedilir", async () => {
    const authError = new OpenAI.AuthenticationError(401, undefined, "bad key", undefined);
    const only = stage("gemini", ["rec2-a"], { "rec2-a": authError });
    await expect(createChatCompletionAcrossProviders([only], {}, { service: "receipt" })).rejects.toBe(authError);

    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatchObject({ service: "receipt", ok: false, errorKind: "401" });
  });

  it("kayıt fonksiyonu hata verse de AI yanıtı etkilenmez", async () => {
    setAiUsageRecorder(() => {
      throw new Error("db down");
    });
    const result = await createChatCompletionAcrossProviders([stage("gemini", ["rec3-a"])], {});
    expect(result).toEqual({ model: "rec3-a", ok: true });
  });
});
