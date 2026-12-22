import {
  AWAKE_WINDOW_MS,
  COLD_START_TIMEOUT_MS,
  WAKE_HINT_DELAY_MS,
  isCloudAddress,
  isServerAwake,
  isServerWaking,
  markServerResponded,
  resetServerAwake,
  subscribeServerWaking,
  timeoutFor,
  trackRequest,
} from "../serverWake";

describe("serverWake", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    resetServerAwake();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("yalnızca https adresleri bulut sunucusu sayılır", () => {
    expect(isCloudAddress("https://ornek.onrender.com/api")).toBe(true);
    expect(isCloudAddress("http://192.0.2.10:4000/api")).toBe(false);
  });

  it("hiç yanıt alınmadıysa sunucu uyanık sayılmaz ve zaman aşımı uzar", () => {
    expect(isServerAwake()).toBe(false);
    expect(timeoutFor(15000)).toBe(COLD_START_TIMEOUT_MS);
    // Zaten daha uzun bekleyen istekler (AI) kısaltılmaz.
    expect(timeoutFor(90000)).toBe(90000);
  });

  it("yanıt geldikten sonra 14 dakika uyanık sayılır, sonra yeniden uyumuş kabul edilir", () => {
    const now = 1_000_000;
    markServerResponded(now);
    expect(isServerAwake(now + 60_000)).toBe(true);
    expect(timeoutFor(15000, now + 60_000)).toBe(15000);
    expect(isServerAwake(now + AWAKE_WINDOW_MS + 1)).toBe(false);
  });

  it("uyanık olmayan sunucuya giden istek birkaç saniyeyi geçince 'uyanıyor' durumu açılır", () => {
    const listener = jest.fn();
    const unsubscribe = subscribeServerWaking(listener);

    const finish = trackRequest();
    jest.advanceTimersByTime(WAKE_HINT_DELAY_MS - 1);
    expect(isServerWaking()).toBe(false);

    jest.advanceTimersByTime(1);
    expect(isServerWaking()).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);

    finish();
    expect(isServerWaking()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
  });

  it("hızlı biten istekte not hiç görünmez", () => {
    const finish = trackRequest();
    jest.advanceTimersByTime(1000);
    finish();
    jest.advanceTimersByTime(WAKE_HINT_DELAY_MS);
    expect(isServerWaking()).toBe(false);
  });

  it("sunucu uyanıkken istekler not göstermez", () => {
    markServerResponded();
    const finish = trackRequest();
    jest.advanceTimersByTime(WAKE_HINT_DELAY_MS * 2);
    expect(isServerWaking()).toBe(false);
    finish();
  });

  it("aynı anda iki uzun istekte not, ikisi de bitene kadar açık kalır", () => {
    const first = trackRequest();
    const second = trackRequest();
    jest.advanceTimersByTime(WAKE_HINT_DELAY_MS);
    first();
    expect(isServerWaking()).toBe(true);
    second();
    expect(isServerWaking()).toBe(false);
  });
});
