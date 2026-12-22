import * as SecureStore from "expo-secure-store";
import { createContext, useContext, useEffect, useState, type PropsWithChildren } from "react";

import type { AuthUser } from "@/lib/api";
import { getMe, setUnauthorizedHandler } from "@/lib/api";
import { setApiBaseUrlOverride } from "@/lib/config";

const TOKEN_KEY = "tazelyx_auth_token";
const USER_KEY = "tazelyx_auth_user";
// Giriş ekranındaki "Sunucu adresi" alanından kaydedilen API taban adresi
// (bkz. app/(auth)/server.tsx). Oturum bilgisinden önce yüklenir ki ilk
// istek de doğru sunucuya gitsin.
export const SERVER_URL_KEY = "tazelyx_server_url";

type AuthContextValue = {
  token: string | null;
  user: AuthUser | null;
  isLoading: boolean;
  // Token süresi dolduğu için oturum otomatik kapatıldığında dolu — login
  // ekranı bunu okuyup kullanıcıya NEDEN giriş ekranına düştüğünü
  // açıklayabiliyor (bkz. lib/api.ts > setUnauthorizedHandler).
  sessionExpiredMessage: string | null;
  clearSessionExpiredMessage: () => void;
  signIn: (token: string, user: AuthUser) => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) {
    throw new Error("useAuth, bir <AuthProvider> içinde kullanılmalı.");
  }
  return value;
}

export function AuthProvider({ children }: PropsWithChildren) {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [sessionExpiredMessage, setSessionExpiredMessage] = useState<string | null>(null);

  // Uygulama açılışında daha önce girilmiş bir oturum var mı diye
  // cihazın güvenli deposuna (SecureStore) bakıyoruz.
  useEffect(() => {
    (async () => {
      const [storedToken, storedUser, storedServerUrl] = await Promise.all([
        SecureStore.getItemAsync(TOKEN_KEY),
        SecureStore.getItemAsync(USER_KEY),
        SecureStore.getItemAsync(SERVER_URL_KEY),
      ]);

      setApiBaseUrlOverride(storedServerUrl);

      setToken(storedToken);
      setUser(storedUser ? JSON.parse(storedUser) : null);
      setIsLoading(false);

      // Kayıtlı kullanıcı bilgisi eski olabilir (ör. sonradan verilen
      // yönetici rolü); arka planda tazelenir. Ağ hatası oturumu bozmaz.
      if (storedToken) {
        try {
          const { user: fresh } = await getMe(storedToken);
          await SecureStore.setItemAsync(USER_KEY, JSON.stringify(fresh));
          setUser(fresh);
        } catch {
          // Çevrimdışı ya da sunucu ulaşılamıyor: kayıtlı bilgiyle devam.
        }
      }
    })();
  }, []);

  async function signIn(newToken: string, newUser: AuthUser) {
    await Promise.all([
      SecureStore.setItemAsync(TOKEN_KEY, newToken),
      SecureStore.setItemAsync(USER_KEY, JSON.stringify(newUser)),
    ]);
    setToken(newToken);
    setUser(newUser);
  }

  async function signOut() {
    await Promise.all([
      SecureStore.deleteItemAsync(TOKEN_KEY),
      SecureStore.deleteItemAsync(USER_KEY),
    ]);
    setToken(null);
    setUser(null);
  }

  // signOut/setSessionExpiredMessage hiçbir değişen state'i okumuyor (sadece
  // setter'lar + sabit SecureStore çağrıları), bu yüzden bir kere kaydetmek
  // güvenli — her render'da yeniden kaydetmeye gerek yok.
  useEffect(() => {
    setUnauthorizedHandler((info) => {
      setSessionExpiredMessage(
        info.code === "ACCOUNT_SUSPENDED" && info.message
          ? info.message
          : "Oturumun süresi doldu, tekrar giriş yapmalısın."
      );
      signOut();
    });
    return () => setUnauthorizedHandler(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function clearSessionExpiredMessage() {
    setSessionExpiredMessage(null);
  }

  return (
    <AuthContext.Provider
      value={{
        token,
        user,
        isLoading,
        sessionExpiredMessage,
        clearSessionExpiredMessage,
        signIn,
        signOut,
      }}>
      {children}
    </AuthContext.Provider>
  );
}
