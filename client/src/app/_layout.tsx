import "@/global.css";

import {
  DarkTheme,
  DefaultTheme,
  enableLegacyHeaderAppearance,
  Stack,
  ThemeProvider,
} from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useEffect } from "react";
import { AppState } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";

import { ServerWakingNotice } from "@/components/ServerWakingNotice";

import { AuthProvider, useAuth } from "@/context/AuthContext";
import { AppThemeProvider, useThemePreference } from "@/context/ThemeContext";
import { WasteScoreProvider } from "@/context/WasteScoreContext";
import { wakeServer } from "@/lib/api";

SplashScreen.preventAutoHideAsync();

// SDK 58 (expo-router 58) iOS 26+ cihazlarda başlığı varsayılan olarak şeffaf
// "Liquid Glass" yapıyor: içerik başlığın ALTINDAN başlıyor ve ekranların üst
// kısmı (ör. İsraf Skoru'ndaki dönem seçici) gizleniyor. Bu çağrı, SDK 57'deki
// görünümü geri getirir: opak başlık, içerik başlığın altında. Kök layout
// render olmadan önce çağrılmalı. (Kütüphane bunu ileride kaldıracağını
// belirtiyor; o zaman her ekrana üst boşluk eklenmesi gerekecek.)
enableLegacyHeaderAppearance();

export default function RootLayout() {
  // Ücretsiz bulut sunucusu 15 dakika boşta kalınca uyuyor. Açılışta ve
  // uygulama öne geldiğinde arka planda uyandır; kullanıcı ekrana bakarken
  // sunucu kendine gelsin (bkz. lib/serverWake.ts).
  useEffect(() => {
    wakeServer();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") wakeServer();
    });
    return () => subscription.remove();
  }, []);

  return (
    // Kiler listesindeki kaydırarak silme (swipe-to-delete) jesti için
    // react-native-gesture-handler'ın gerektirdiği kök sarmalayıcı.
    <GestureHandlerRootView style={{ flex: 1 }}>
      <AppThemeProvider>
        <AuthProvider>
          <WasteScoreProvider>
            <NavigationThemeBridge />
            <ServerWakingNotice />
          </WasteScoreProvider>
        </AuthProvider>
      </AppThemeProvider>
    </GestureHandlerRootView>
  );
}

// React Navigation'ın kendi header/durum-çubuğu teması (DarkTheme/DefaultTheme),
// kullanıcının Ayarlar'dan seçtiği tercihe göre değişen `resolvedScheme`'i
// takip ediyor — ham işletim sistemi ayarını değil (bkz. ThemeContext.tsx).
function NavigationThemeBridge() {
  const { resolvedScheme } = useThemePreference();

  return (
    <ThemeProvider value={resolvedScheme === "dark" ? DarkTheme : DefaultTheme}>
      <RootNavigator />
    </ThemeProvider>
  );
}

function RootNavigator() {
  const { token, isLoading } = useAuth();

  // Render gövdesinde (her render'da) değil, bir efekt içinde (sadece
  // isLoading gerçekten değiştiğinde) çalışmalı — React Compiler bunu
  // yan etki olarak işaretliyor. hideAsync() zaten idempotent olduğu için
  // önceki hâli pratikte bozuk değildi, ama bu doğru desen.
  useEffect(() => {
    if (!isLoading) {
      SplashScreen.hideAsync();
    }
  }, [isLoading]);

  if (isLoading) {
    return null;
  }

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={!!token}>
        <Stack.Screen name="(app)" />
      </Stack.Protected>

      <Stack.Protected guard={!token}>
        <Stack.Screen name="(auth)" />
      </Stack.Protected>

      {/* Mail bağlantısı (deep link) oturum açıkken de bu ekrana inebilmeli;
          (auth) grubunda olsaydı guard onu ana ekrana yönlendirirdi. */}
      <Stack.Screen name="reset-password" />
    </Stack>
  );
}
