// Giriş ekranındaki "Sunucu adresi" alanına yazılanın API taban adresine
// çevrilmesi. Örneklerde gerçek bir ağ adresi yerine belgeleme için ayrılmış
// adresler (RFC 5737: 192.0.2.x) ve example.test alan adı kullanılır.
jest.mock("expo-constants", () => ({ __esModule: true, default: { expoConfig: null } }));

import { describeServerAddress, normalizeServerAddress } from "../serverAddress";

describe("normalizeServerAddress", () => {
  it("yalnızca IP yazılırsa http ve backend portunu ekler", () => {
    expect(normalizeServerAddress("192.0.2.10")).toBe("http://192.0.2.10:4000/api");
  });

  it("baştaki/sondaki boşlukları yok sayar", () => {
    expect(normalizeServerAddress("  192.0.2.10  ")).toBe("http://192.0.2.10:4000/api");
  });

  it("yazılan portu korur", () => {
    expect(normalizeServerAddress("192.0.2.10:5000")).toBe("http://192.0.2.10:5000/api");
  });

  it("tam adres verilirse olduğu gibi kullanır", () => {
    expect(normalizeServerAddress("http://192.0.2.10:4000/api")).toBe("http://192.0.2.10:4000/api");
    expect(normalizeServerAddress("http://192.0.2.10:4000/api/")).toBe("http://192.0.2.10:4000/api");
  });

  it("https ve alan adında port eklemez, /api ekler", () => {
    expect(normalizeServerAddress("https://api.example.test")).toBe("https://api.example.test/api");
    expect(normalizeServerAddress("HTTPS://API.Example.test/")).toBe("https://api.example.test/api");
  });

  it("şemasız alan adına da backend portunu ekler", () => {
    expect(normalizeServerAddress("pc.example.test")).toBe("http://pc.example.test:4000/api");
  });

  it("geçersiz girdileri reddeder", () => {
    expect(normalizeServerAddress("")).toBeNull();
    expect(normalizeServerAddress("   ")).toBeNull();
    expect(normalizeServerAddress("ftp://192.0.2.10")).toBeNull();
    expect(normalizeServerAddress("192.0.2.10:99999")).toBeNull();
    expect(normalizeServerAddress("192.0.2.10:0")).toBeNull();
    expect(normalizeServerAddress("bir adres")).toBeNull();
    expect(normalizeServerAddress("http://192.0.2.10/api?x=1")).toBeNull();
  });
});

describe("describeServerAddress", () => {
  it("şemayı ve /api ekini gizler", () => {
    expect(describeServerAddress("http://192.0.2.10:4000/api")).toBe("192.0.2.10:4000");
    expect(describeServerAddress("https://api.example.test/api")).toBe("api.example.test");
  });
});
