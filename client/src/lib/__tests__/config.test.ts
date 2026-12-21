// API adresi kaynak koda yazılmaz; çalışma anında kaydedilmiş sunucu
// adresinden, ortam değişkeninden veya Metro'nun adresinden türetilir. Bu
// testler dört yolu da sabitler.

type ExpoConfig = { hostUri?: string } | null;
type ConfigModule = typeof import("../config");

function loadConfig(
  expoConfig: ExpoConfig,
  envUrl?: string,
  executionEnvironment?: string
): ConfigModule {
  const previous = process.env.EXPO_PUBLIC_API_URL;
  if (envUrl === undefined) delete process.env.EXPO_PUBLIC_API_URL;
  else process.env.EXPO_PUBLIC_API_URL = envUrl;

  let result: ConfigModule | undefined;
  jest.isolateModules(() => {
    jest.doMock("expo-constants", () => ({
      __esModule: true,
      default: { expoConfig, executionEnvironment },
    }));
    result = require("../config");
  });

  if (previous === undefined) delete process.env.EXPO_PUBLIC_API_URL;
  else process.env.EXPO_PUBLIC_API_URL = previous;
  return result!;
}

function loadBaseUrl(expoConfig: ExpoConfig, envUrl?: string): string {
  return loadConfig(expoConfig, envUrl).getApiBaseUrl();
}

describe("API taban adresi", () => {
  it("EXPO_PUBLIC_API_URL tanımlıysa onu kullanır", () => {
    expect(loadBaseUrl({ hostUri: "metro-host:8081" }, "https://api.example.test/api")).toBe(
      "https://api.example.test/api"
    );
  });

  it("tanımlı değilse Metro'nun adresini ve backend portunu kullanır", () => {
    expect(loadBaseUrl({ hostUri: "metro-host:8081" })).toBe("http://metro-host:4000/api");
  });

  it("Metro adresi yoksa localhost'a düşer", () => {
    expect(loadBaseUrl(null)).toBe("http://localhost:4000/api");
    expect(loadBaseUrl({})).toBe("http://localhost:4000/api");
  });
});

describe("kaydedilmiş sunucu adresi", () => {
  it("kaydedilen adres ortam değişkeninin ve Metro'nun önüne geçer", () => {
    const config = loadConfig({ hostUri: "metro-host:8081" }, "https://api.example.test/api");
    config.setApiBaseUrlOverride("http://pc.example.test:4000/api");
    expect(config.getApiBaseUrl()).toBe("http://pc.example.test:4000/api");
  });

  it("kayıt silinince varsayılana döner", () => {
    const config = loadConfig({ hostUri: "metro-host:8081" });
    config.setApiBaseUrlOverride("http://pc.example.test:4000/api");
    config.setApiBaseUrlOverride(null);
    expect(config.getApiBaseUrl()).toBe(config.DEFAULT_API_BASE_URL);
    expect(config.getApiBaseUrl()).toBe("http://metro-host:4000/api");
  });

  it("adres alanı Expo Go'da gizli, kurulu uygulamada açık", () => {
    expect(loadConfig(null, undefined, "storeClient").CAN_EDIT_SERVER_ADDRESS).toBe(false);
    expect(loadConfig(null, undefined, "standalone").CAN_EDIT_SERVER_ADDRESS).toBe(true);
    expect(loadConfig(null, undefined, "bare").CAN_EDIT_SERVER_ADDRESS).toBe(true);
  });
});
