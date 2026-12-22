// config.js, AI sağlayıcı sırasını (birincil + yedekler) ortam
// değişkenlerinden modül yüklenirken kuruyor — her senaryo temiz bir
// modül kopyasıyla denenir.
function loadConfig(env) {
  const saved = { ...process.env };
  for (const key of [
    "AI_PROVIDER", "AI_MODEL", "AI_MODEL_CHAIN", "AI_FALLBACK_PROVIDERS",
    "GEMINI_API_KEY", "GROQ_API_KEY", "OPENAI_API_KEY", "GROQ_MODEL_CHAIN",
  ]) delete process.env[key];
  Object.assign(process.env, env);
  try {
    let config;
    jest.isolateModules(() => {
      config = require("../config");
    });
    return config;
  } finally {
    process.env = saved;
  }
}

describe("AI_PROVIDER_STAGES", () => {
  it("Groq anahtarı yoksa yalnızca Gemini kullanılır (eski davranış)", () => {
    const config = loadConfig({ GEMINI_API_KEY: "g" });
    expect(config.AI_PROVIDER_STAGES.map((s) => s.name)).toEqual(["gemini"]);
  });

  it("Groq anahtarı varsa Gemini'den sonra yedek olarak eklenir", () => {
    const config = loadConfig({ GEMINI_API_KEY: "g", GROQ_API_KEY: "q" });
    expect(config.AI_PROVIDER_STAGES.map((s) => s.name)).toEqual(["gemini", "groq"]);
    expect(config.AI_PROVIDER_STAGES[1].modelChain[0]).toBe("openai/gpt-oss-120b");
  });

  it("AI_MODEL birincile uygulanır, yedeğin modellerini değiştirmez", () => {
    const config = loadConfig({ GEMINI_API_KEY: "g", GROQ_API_KEY: "q", AI_MODEL: "gemini-x" });
    expect(config.AI_PROVIDER_STAGES[0].modelChain).toEqual(["gemini-x"]);
    expect(config.AI_PROVIDER_STAGES[1].modelChain).not.toContain("gemini-x");
  });

  it("AI_FALLBACK_PROVIDERS=none yedeği kapatır", () => {
    const config = loadConfig({ GEMINI_API_KEY: "g", GROQ_API_KEY: "q", AI_FALLBACK_PROVIDERS: "none" });
    expect(config.AI_PROVIDER_STAGES.map((s) => s.name)).toEqual(["gemini"]);
  });

  it("birincil Groq ise kendisi yedek olarak tekrar eklenmez", () => {
    const config = loadConfig({ AI_PROVIDER: "groq", GROQ_API_KEY: "q" });
    expect(config.AI_PROVIDER_STAGES.map((s) => s.name)).toEqual(["groq"]);
  });
});
