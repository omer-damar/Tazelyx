import * as SecureStore from "expo-secure-store";
import { router } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Pressable, Text, TextInput, View } from "react-native";

import { AuthBackground } from "@/components/AuthBackground";
import { SERVER_URL_KEY } from "@/context/AuthContext";
import { checkServer } from "@/lib/api";
import {
  DEFAULT_API_BASE_URL,
  getApiBaseUrl,
  getApiBaseUrlOverride,
  setApiBaseUrlOverride,
} from "@/lib/config";
import { describeServerAddress, normalizeServerAddress } from "@/lib/serverAddress";

// Kurulu uygulamada (APK / sideload edilmiş iOS sürümü) backend adresini
// yeniden derlemeden değiştirmeyi sağlar. Adres yalnızca cihazda saklanır,
// kaynak koda veya depoya hiçbir IP yazılmaz. Bu ekrana yalnızca giriş
// ekranından (oturum kapalıyken) gelinir; böylece adres değişince eski
// sunucunun oturum anahtarı yeni sunucuya hiç gönderilmez.
export default function ServerAddressScreen() {
  const [address, setAddress] = useState(() => describeServerAddress(getApiBaseUrl()));
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const hasOverride = getApiBaseUrlOverride() !== null;

  async function handleSave() {
    setStatusMessage(null);

    const apiBaseUrl = normalizeServerAddress(address);
    if (!apiBaseUrl) {
      setStatusMessage("Geçerli bir adres yaz: bilgisayarın IP adresi, istersen sonuna :port ekleyerek.");
      return;
    }

    setIsChecking(true);
    try {
      const ok = await checkServer(apiBaseUrl);
      if (!ok) {
        setStatusMessage(
          "Bu adreste Tazelyx sunucusu bulunamadı. Sunucunun açık olduğunu ve telefonla aynı ağda olduğunu kontrol et."
        );
        return;
      }

      await SecureStore.setItemAsync(SERVER_URL_KEY, apiBaseUrl);
      setApiBaseUrlOverride(apiBaseUrl);
      router.back();
    } finally {
      setIsChecking(false);
    }
  }

  async function handleReset() {
    await SecureStore.deleteItemAsync(SERVER_URL_KEY);
    setApiBaseUrlOverride(null);
    router.back();
  }

  return (
    <AuthBackground>
      <View className="gap-4">
        <Text className="text-xl font-semibold text-center text-slate-900">Sunucu adresi</Text>
        <Text className="text-slate-600 text-center leading-6">
          Tazelyx sunucusunun çalıştığı bilgisayarın adresini yaz. Port yazmazsan 4000
          kullanılır.
        </Text>

        <TextInput
          value={address}
          onChangeText={(text) => {
            setAddress(text);
            setStatusMessage(null);
          }}
          placeholder="Bilgisayarın IP adresi"
          placeholderTextColor="#7c9189"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          returnKeyType="done"
          onSubmitEditing={handleSave}
          accessibilityLabel="Sunucu adresi"
          className="border border-white/40 rounded-xl px-4 text-base text-slate-900 bg-white/30"
          style={{ height: 56, paddingVertical: 0 }}
        />

        {statusMessage ? (
          <Text className="text-red-600 dark:text-red-400 text-sm text-center">{statusMessage}</Text>
        ) : null}

        <Pressable
          onPress={handleSave}
          disabled={isChecking}
          className="bg-brand-green rounded-xl py-4 items-center mt-2 active:opacity-80 disabled:opacity-60">
          {isChecking ? (
            <ActivityIndicator color="white" />
          ) : (
            <Text className="text-white text-base font-semibold">Bağlantıyı Dene ve Kaydet</Text>
          )}
        </Pressable>

        {hasOverride ? (
          <Pressable onPress={handleReset} className="rounded-xl py-3 items-center">
            <Text className="text-brand-teal">
              Varsayılana dön ({describeServerAddress(DEFAULT_API_BASE_URL)})
            </Text>
          </Pressable>
        ) : null}

        <Pressable onPress={() => router.back()} className="rounded-xl py-3 items-center">
          <Text className="text-slate-500">Vazgeç</Text>
        </Pressable>
      </View>
    </AuthBackground>
  );
}
