import { Ionicons } from "@expo/vector-icons";
import * as SecureStore from "expo-secure-store";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { useAuth } from "@/context/AuthContext";
import { getAnnouncement, type Announcement } from "@/lib/api";

// Kapatılan duyurunun sürümü (updatedAt) saklanır: aynı duyuru bir daha
// gösterilmez, yönetici yeni bir duyuru yayınlarsa yeniden görünür.
const DISMISSED_KEY = "dismissedAnnouncement";

const TONES = {
  info: {
    box: "bg-sky-50 dark:bg-sky-500/10 border-sky-200 dark:border-sky-400/20",
    text: "text-sky-900 dark:text-sky-100",
    icon: "megaphone-outline" as const,
    color: "#0284C7",
  },
  warning: {
    box: "bg-amber-50 dark:bg-amber-500/10 border-amber-200 dark:border-amber-400/20",
    text: "text-amber-900 dark:text-amber-100",
    icon: "warning-outline" as const,
    color: "#D97706",
  },
};

export function AnnouncementBanner() {
  const { token } = useAuth();
  const [announcement, setAnnouncement] = useState<Announcement | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (!token) return;
      let cancelled = false;
      (async () => {
        try {
          const [{ announcement: next }, dismissed] = await Promise.all([
            getAnnouncement(token),
            SecureStore.getItemAsync(DISMISSED_KEY),
          ]);
          if (cancelled) return;
          setAnnouncement(next && next.updatedAt !== dismissed ? next : null);
        } catch {
          // Duyuru alınamazsa ekran duyurusuz devam eder.
        }
      })();
      return () => {
        cancelled = true;
      };
    }, [token])
  );

  if (!announcement) return null;
  const tone = TONES[announcement.tone] ?? TONES.info;

  async function dismiss() {
    setAnnouncement(null);
    if (announcement?.updatedAt) {
      await SecureStore.setItemAsync(DISMISSED_KEY, announcement.updatedAt).catch(() => {});
    }
  }

  return (
    <View className={`flex-row items-start gap-2 rounded-xl border px-3 py-2.5 mb-3 ${tone.box}`}>
      <Ionicons name={tone.icon} size={18} color={tone.color} />
      <Text className={`flex-1 text-sm ${tone.text}`}>{announcement.text}</Text>
      <Pressable onPress={dismiss} hitSlop={10} accessibilityRole="button" accessibilityLabel="Duyuruyu kapat">
        <Ionicons name="close" size={18} color={tone.color} />
      </Pressable>
    </View>
  );
}
