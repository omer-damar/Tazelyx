import { Ionicons } from "@expo/vector-icons";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { EXPIRING_SOON_DAYS } from "@/components/ExpireBadge";
import { useAuth } from "@/context/AuthContext";
import { ApiError, getAdminOverview, type AdminOverview } from "@/lib/api";

type StatProps = {
  label: string;
  value: string | number;
  hint?: string;
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
};

function Stat({ label, value, hint, icon, color }: StatProps) {
  return (
    <View className="w-[48%] bg-white dark:bg-[#151F2E] rounded-2xl border border-slate-100/80 dark:border-white/10 px-4 py-3 mb-3">
      <View className="flex-row items-center gap-1.5 mb-1">
        <Ionicons name={icon} size={15} color={color} />
        <Text className="text-ink-muted dark:text-slate-400 text-xs flex-1" numberOfLines={1}>
          {label}
        </Text>
      </View>
      <Text className="text-ink dark:text-white text-2xl font-bold">{value}</Text>
      {hint ? <Text className="text-slate-400 dark:text-slate-500 text-[11px] mt-0.5">{hint}</Text> : null}
    </View>
  );
}

// Ondalıkları Türkçedeki gibi virgülle göster ("84.6" → "84,6").
function formatDecimal(value: number) {
  return String(value).replace(".", ",");
}

function SectionTitle({ children }: { children: string }) {
  return (
    <Text className="text-ink-muted dark:text-slate-400 text-xs font-semibold uppercase mb-2 mt-4">
      {children}
    </Text>
  );
}

// Son 14 günün kayıtları için basit sütun grafik.
function SignupChart({ days }: { days: AdminOverview["users"]["signupsByDay"] }) {
  const max = Math.max(1, ...days.map((day) => day.count));
  const first = days[0]?.date.slice(5).split("-").reverse().join(".");
  const last = days[days.length - 1]?.date.slice(5).split("-").reverse().join(".");
  const total = days.reduce((sum, day) => sum + day.count, 0);

  return (
    <View className="bg-white dark:bg-[#151F2E] rounded-2xl border border-slate-100/80 dark:border-white/10 px-4 py-3 mb-3">
      <Text className="text-ink dark:text-white text-sm font-semibold mb-3">Son 14 günde yeni kayıtlar</Text>
      {total === 0 ? (
        <Text className="text-ink-muted dark:text-slate-400 text-sm text-center py-6">
          Bu dönemde yeni kayıt yok.
        </Text>
      ) : (
        <View className="flex-row items-end h-20 gap-1">
          {days.map((day) => (
            <View key={day.date} className="flex-1 items-center justify-end h-full">
              {day.count > 0 ? (
                <Text className="text-ink-muted dark:text-slate-400 text-[10px] mb-0.5">{day.count}</Text>
              ) : null}
              <View
                className="w-full rounded-t bg-brand-green"
                style={{
                  height: `${Math.max((day.count / max) * 80, day.count > 0 ? 8 : 2)}%`,
                  opacity: day.count > 0 ? 1 : 0.25,
                }}
              />
            </View>
          ))}
        </View>
      )}
      <View className="flex-row justify-between mt-1">
        <Text className="text-slate-400 dark:text-slate-500 text-[11px]">{first}</Text>
        <Text className="text-slate-400 dark:text-slate-500 text-[11px]">{last}</Text>
      </View>
    </View>
  );
}

export default function AdminScreen() {
  const { token } = useAuth();
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      setOverview(await getAdminOverview(token));
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Yönetim verisi alınamadı.");
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  async function refresh() {
    setIsRefreshing(true);
    await load();
    setIsRefreshing(false);
  }

  if (!overview && !error) {
    return (
      <View className="flex-1 items-center justify-center bg-surface dark:bg-[#0B1220]">
        <ActivityIndicator color="#047857" />
      </View>
    );
  }

  const users = overview?.users;
  const impact = overview?.impact;
  const updatedAt = overview
    ? new Date(overview.generatedAt).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })
    : null;

  return (
    <SafeAreaView edges={["bottom"]} className="flex-1 bg-surface dark:bg-[#0B1220]">
      <ScrollView
        className="flex-1 px-4"
        contentContainerStyle={{ paddingTop: 12, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={refresh} tintColor="#047857" />}>
        <View className="flex-row items-start gap-2 bg-emerald-50 dark:bg-emerald-500/10 rounded-xl px-3 py-2.5">
          <Ionicons name="lock-closed-outline" size={16} color="#047857" />
          <Text className="text-emerald-800 dark:text-emerald-200 text-xs flex-1">
            Yalnızca toplam sayılar gösterilir; kullanıcıların e-postaları, kilerleri ve tarifleri
            bu ekranda yer almaz.
          </Text>
        </View>

        {error ? (
          <Text className="text-red-500 text-sm text-center mt-6">{error}</Text>
        ) : null}

        {users && impact ? (
          <>
            <SectionTitle>Kullanıcılar</SectionTitle>
            <View className="flex-row flex-wrap justify-between">
              <Stat label="Toplam hesap" value={users.total} icon="people-outline" color="#047857" />
              <Stat
                label="Etkin (7 gün)"
                value={users.activeLast7Days}
                hint="ürün ekleyen, tüketen ya da tarif kaydeden"
                icon="pulse-outline"
                color="#0284C7"
              />
              <Stat label="Yeni (7 gün)" value={users.newLast7Days} icon="person-add-outline" color="#7C3AED" />
              <Stat label="Yeni (30 gün)" value={users.newLast30Days} icon="calendar-outline" color="#7C3AED" />
              <Stat
                label="E-postası doğrulanmamış"
                value={users.unverified}
                icon="mail-unread-outline"
                color="#D97706"
              />
              <Stat label="Doğrulanmış" value={users.verified} icon="checkmark-done-outline" color="#047857" />
            </View>
            <SignupChart days={users.signupsByDay} />

            <SectionTitle>İsraf etkisi (tüm kullanıcılar)</SectionTitle>
            <View className="flex-row flex-wrap justify-between">
              <Stat
                label="Kurtarılan ürün"
                value={impact.rescued}
                hint="tarihi geçmeden son günlerde tüketilen"
                icon="leaf-outline"
                color="#047857"
              />
              <Stat
                label="Ortalama İsraf Skoru"
                value={impact.averageWasteScore === null ? "—" : formatDecimal(impact.averageWasteScore)}
                hint={`${impact.usersWithScore} kullanıcının skoru`}
                icon="speedometer-outline"
                color="#0284C7"
              />
              <Stat label="Tüketilen" value={impact.consumed} icon="restaurant-outline" color="#047857" />
              <Stat label="Bozulan" value={impact.expired} icon="trash-outline" color="#E11D48" />
              <Stat
                label="Tüketim oranı"
                value={impact.consumedRatio === null ? "—" : `%${formatDecimal(impact.consumedRatio)}`}
                hint="tüketilen / (tüketilen + bozulan)"
                icon="pie-chart-outline"
                color="#D97706"
              />
              <Stat
                label="Kilerlerdeki ürün"
                value={impact.productsInPantries}
                hint={`${impact.expiringSoon} tanesi ${EXPIRING_SOON_DAYS} gün içinde bozulacak`}
                icon="cube-outline"
                color="#6E7A8D"
              />
            </View>

            <Text className="text-slate-400 dark:text-slate-500 text-xs text-center mt-2">
              Güncellendi: {updatedAt} · yenilemek için aşağı çek
            </Text>
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}
