import { useSyncExternalStore } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { isServerWaking, subscribeServerWaking } from "@/lib/serverWake";

// Sunucu uykudan uyanırken (ilk istek birkaç saniyeyi geçince) ekranın
// üstünde görünen küçük not. Dokunmaları engellemez; istek bitince kaybolur.
export function ServerWakingNotice() {
  const waking = useSyncExternalStore(subscribeServerWaking, isServerWaking, isServerWaking);
  const insets = useSafeAreaInsets();

  if (!waking) return null;

  return (
    <View
      pointerEvents="none"
      style={{ position: "absolute", top: insets.top + 8, left: 16, right: 16, alignItems: "center" }}
    >
      <View className="flex-row items-center rounded-full bg-slate-900/90 dark:bg-slate-700/95 px-4 py-2.5">
        <ActivityIndicator size="small" color="#34D399" />
        <Text className="text-white text-[13px] ml-2.5">
          Sunucu uyanıyor, bu ilk seferde biraz sürebilir…
        </Text>
      </View>
    </View>
  );
}
