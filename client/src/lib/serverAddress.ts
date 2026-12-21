import { API_PORT } from "./config";

// Kullanıcının giriş ekranında yazdığı sunucu adresini API taban adresine
// çevirir. Kabul edilen biçimler:
//   <IP>                    -> http://<IP>:4000/api
//   <IP>:5000               -> http://<IP>:5000/api
//   http://pc.local:4000/api -> olduğu gibi
//   https://api.ornek.com   -> https://api.ornek.com/api
// (somut örnekler için bkz. lib/__tests__/serverAddress.test.ts)
// Şema verilmezse http ve (port da yoksa) backend portu varsayılır; https
// verilip port verilmezse varsayılan 443 kullanılır. Geçersizse null döner.
//
// URL sınıfı yerine düzenli ifade kullanılıyor: React Native'in URL
// uygulaması hostname/port gibi alanları desteklemiyor.
const ADDRESS_PATTERN =
  /^(?:(https?):\/\/)?([a-z0-9](?:[a-z0-9.-]*[a-z0-9])?|\[[0-9a-f:]+\])(?::(\d{1,5}))?(\/[^\s?#]*)?$/i;

export function normalizeServerAddress(input: string): string | null {
  const match = ADDRESS_PATTERN.exec(input.trim());
  if (!match) return null;

  const [, scheme, host, port, rawPath] = match;
  if (port !== undefined) {
    const portNumber = Number(port);
    if (portNumber < 1 || portNumber > 65535) return null;
  }

  const protocol = (scheme ?? "http").toLowerCase();
  const effectivePort = port ?? (scheme ? undefined : String(API_PORT));
  const path = (rawPath ?? "").replace(/\/+$/, "");
  const apiPath = path.endsWith("/api") ? path : `${path}/api`;

  return `${protocol}://${host.toLowerCase()}${effectivePort ? `:${effectivePort}` : ""}${apiPath}`;
}

// Ekranda gösterim için: "http://<IP>:4000/api" -> "<IP>:4000"
export function describeServerAddress(apiBaseUrl: string): string {
  return apiBaseUrl.replace(/^https?:\/\//, "").replace(/\/api\/?$/, "");
}
