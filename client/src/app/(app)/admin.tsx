import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { AdminControls } from "@/components/AdminControls";
import { EXPIRING_SOON_DAYS } from "@/components/ExpireBadge";
import { useAuth } from "@/context/AuthContext";
import {
  ApiError,
  getAdminActions,
  getAdminAiUsage,
  getAdminErrors,
  getAdminOverview,
  getAdminSettings,
  type AdminAction,
  type AdminActionType,
  type AdminAiUsage,
  type AdminSettings,
  type AdminOverview,
  type AdminServerError,
} from "@/lib/api";

const SERVICE_LABELS: Record<string, string> = {
  receipt: "Fiş okuma",
  recipes: "Tarif önerisi",
  shelfLife: "Raf ömrü tahmini",
  receiptUpload: "Fiş okuma",
  recipeSuggest: "Tarif önerisi",
  shelfLifeAi: "Raf ömrü tahmini",
};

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

function formatSeconds(ms: number | null) {
  return ms === null ? "—" : `${formatDecimal(Math.round(ms / 100) / 10)} sn`;
}

function formatClock(iso: string) {
  return new Date(iso).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
}

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString("tr-TR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View className="bg-white dark:bg-[#151F2E] rounded-2xl border border-slate-100/80 dark:border-white/10 px-4 py-3 mb-3">
      <Text className="text-ink dark:text-white text-sm font-semibold mb-2">{title}</Text>
      {children}
    </View>
  );
}

function Row({ left, right, tone }: { left: string; right: string; tone?: "warn" | "muted" }) {
  const rightClass =
    tone === "warn" ? "text-red-500" : tone === "muted" ? "text-slate-400 dark:text-slate-500" : "text-ink dark:text-white";
  return (
    <View className="flex-row justify-between items-center py-1">
      <Text className="text-ink-muted dark:text-slate-300 text-sm flex-1 pr-2" numberOfLines={1}>
        {left}
      </Text>
      <Text className={`text-sm font-medium ${rightClass}`}>{right}</Text>
    </View>
  );
}

function AiSection({ ai }: { ai: AdminAiUsage }) {
  const totalForModels = ai.byModel.reduce((sum, item) => sum + item.count, 0);
  return (
    <>
      <View className="flex-row flex-wrap justify-between">
        <Stat label={`AI çağrısı (${ai.windowDays} gün)`} value={ai.calls} icon="sparkles-outline" color="#7C3AED" />
        <Stat
          label="Başarısız"
          value={ai.failureRate === null ? "—" : `%${formatDecimal(ai.failureRate)}`}
          hint={`${ai.failed} çağrı yanıtsız kaldı`}
          icon="alert-circle-outline"
          color="#E11D48"
        />
        <Stat label="Ortalama süre" value={formatSeconds(ai.avgMs)} hint="başarılı çağrılar" icon="timer-outline" color="#0284C7" />
        <Stat
          label="Yedeğe düşme"
          value={ai.backupRate === null ? "—" : `%${formatDecimal(ai.backupRate)}`}
          hint="ilk model yanıt vermedi"
          icon="swap-horizontal-outline"
          color="#D97706"
        />
      </View>

      <Card title="Servislere göre">
        {ai.byService.map((item) => (
          <Row
            key={item.service}
            left={SERVICE_LABELS[item.service] ?? item.service}
            right={
              item.calls === 0
                ? "çağrı yok"
                : `${item.calls} çağrı · ${formatSeconds(item.avgMs)}${item.failed ? ` · ${item.failed} hata` : ""}`
            }
            tone={item.calls === 0 ? "muted" : undefined}
          />
        ))}
      </Card>

      <Card title="Yanıtı veren model">
        {ai.byModel.length === 0 ? (
          <Text className="text-ink-muted dark:text-slate-400 text-sm">Henüz başarılı çağrı yok.</Text>
        ) : (
          ai.byModel.map((item) => (
            <Row
              key={item.label}
              left={item.label}
              right={`${item.count} · %${formatDecimal(Math.round((item.count / totalForModels) * 1000) / 10)}`}
            />
          ))
        )}
      </Card>

      <Card title="Bugünkü günlük sınırlar">
        {ai.dailyQuotas.length === 0 ? (
          <Text className="text-ink-muted dark:text-slate-400 text-sm">Sunucu açıldığından beri kullanılmadı.</Text>
        ) : (
          ai.dailyQuotas.map((quota) => (
            <Row
              key={quota.name}
              left={SERVICE_LABELS[quota.name] ?? quota.name}
              right={`${quota.used} / ${quota.max}`}
              tone={quota.remaining === 0 ? "warn" : undefined}
            />
          ))
        )}
        <Text className="text-slate-400 dark:text-slate-500 text-[11px] mt-1">
          Sayaçlar her gece Türkiye saatiyle 00:00'da sıfırlanır.
        </Text>
      </Card>

      {ai.cooldowns.length > 0 ? (
        <Card title="Kota nedeniyle bekleyen modeller">
          {ai.cooldowns.map((item) => (
            <Row key={item.model} left={item.model} right={`${formatClock(item.until)}'e kadar`} tone="warn" />
          ))}
        </Card>
      ) : null}
    </>
  );
}

function ErrorList({ errors }: { errors: AdminServerError[] }) {
  return (
    <Card title="Son sunucu hataları">
      {errors.length === 0 ? (
        <Text className="text-ink-muted dark:text-slate-400 text-sm">Kayıtlı hata yok. 🎉</Text>
      ) : (
        errors.map((item, index) => (
          <View key={`${item.createdAt}-${index}`} className="py-1.5 border-b border-slate-100 dark:border-white/5">
            <View className="flex-row justify-between">
              <Text className="text-red-500 text-xs font-semibold">
                {item.status} · {item.method}
              </Text>
              <Text className="text-slate-400 dark:text-slate-500 text-xs">{formatDateTime(item.createdAt)}</Text>
            </View>
            <Text className="text-ink dark:text-slate-200 text-xs mt-0.5" numberOfLines={1}>
              {item.path}
              {item.errorName ? ` — ${item.errorName}` : ""}
            </Text>
          </View>
        ))
      )}
    </Card>
  );
}

const ACTION_LABELS: Record<AdminActionType, { label: string; icon: keyof typeof Ionicons.glyphMap; color: string }> = {
  ai_off: { label: "AI özellikleri kapatıldı", icon: "flash-off-outline", color: "#D97706" },
  ai_on: { label: "AI özellikleri açıldı", icon: "flash-outline", color: "#047857" },
  announcement_publish: { label: "Duyuru yayınlandı", icon: "megaphone-outline", color: "#047857" },
  announcement_unpublish: { label: "Duyuru kaldırıldı", icon: "megaphone-outline", color: "#6E7A8D" },
  user_suspend: { label: "Hesap askıya alındı", icon: "lock-closed-outline", color: "#D97706" },
  user_unsuspend: { label: "Hesabın askısı kaldırıldı", icon: "lock-open-outline", color: "#047857" },
  user_resend_verification: { label: "Doğrulama e-postası gönderildi", icon: "mail-outline", color: "#2563EB" },
  user_delete: { label: "Hesap silindi", icon: "trash-outline", color: "#DC2626" },
  demo_refresh: { label: "Demo hesabı yenilendi", icon: "sparkles-outline", color: "#7C3AED" },
  demo_undo: { label: "Demo yenilemesi geri alındı", icon: "arrow-undo-outline", color: "#6E7A8D" },
};

function describeAction(item: AdminAction): string | null {
  if (item.targetEmail) return item.targetEmail;
  if (item.action === "announcement_publish" && item.details?.text) {
    return `${item.details.tone === "warning" ? "Uyarı" : "Bilgi"}: "${item.details.text}"`;
  }
  if (item.action === "demo_refresh" && item.details) {
    const { insertedProducts = 0, insertedLogs = 0, deletedProducts = 0 } = item.details;
    return `${insertedProducts} ürün, ${insertedLogs} tüketim kaydı eklendi · ${deletedProducts} ürün silindi`;
  }
  return null;
}

function ActionList({ actions }: { actions: AdminAction[] }) {
  return (
    <Card title="Son yönetici işlemleri">
      {actions.length === 0 ? (
        <Text className="text-ink-muted dark:text-slate-400 text-sm">Henüz bir işlem yapılmadı.</Text>
      ) : (
        actions.map((item) => {
          const meta = ACTION_LABELS[item.action] ?? { label: item.action, icon: "ellipse-outline", color: "#6E7A8D" };
          const detail = describeAction(item);
          return (
            <View key={item.id} className="flex-row py-2 border-b border-slate-100 dark:border-white/5">
              <Ionicons name={meta.icon} size={16} color={meta.color} style={{ marginTop: 1 }} />
              <View className="flex-1 ml-2">
                <Text className="text-ink dark:text-slate-100 text-sm font-semibold">{meta.label}</Text>
                {detail ? (
                  <Text className="text-ink-muted dark:text-slate-300 text-xs mt-0.5" numberOfLines={2}>
                    {detail}
                  </Text>
                ) : null}
                <Text className="text-slate-400 dark:text-slate-500 text-[11px] mt-0.5">
                  {item.adminEmail} · {formatDateTime(item.createdAt)}
                </Text>
              </View>
            </View>
          );
        })
      )}
      <Text className="text-slate-400 dark:text-slate-500 text-[11px] mt-1">
        Kayıtlar değiştirilemez; bir yıl sonra kendiliğinden silinir.
      </Text>
    </Card>
  );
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
  const [aiUsage, setAiUsage] = useState<AdminAiUsage | null>(null);
  const [serverErrors, setServerErrors] = useState<AdminServerError[] | null>(null);
  const [settings, setSettings] = useState<AdminSettings | null>(null);
  const [actions, setActions] = useState<AdminAction[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      const [nextOverview, nextAi, nextErrors, nextSettings, nextActions] = await Promise.all([
        getAdminOverview(token),
        getAdminAiUsage(token),
        getAdminErrors(token),
        getAdminSettings(token),
        getAdminActions(token),
      ]);
      setOverview(nextOverview);
      setSettings(nextSettings);
      setAiUsage(nextAi);
      setServerErrors(nextErrors.errors);
      setActions(nextActions.actions);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Yönetim verisi alınamadı.");
    }
  }, [token]);

  // Odaklanınca yenile: "Hesapları yönet" ekranında yapılan işlemler
  // geri dönüldüğünde işlem geçmişinde görünsün.
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  // Kontrol kartlarındaki bir değişiklikten sonra yalnızca işlem geçmişini tazele.
  const handleSettingsChange = useCallback(
    (next: AdminSettings) => {
      setSettings(next);
      if (!token) return;
      getAdminActions(token)
        .then((result) => setActions(result.actions))
        .catch(() => {});
    },
    [token]
  );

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
            Bu ekranda yalnızca toplam sayılar gösterilir; e-postalar yalnızca "Hesapları yönet"
            ekranında görünür, kilerler ve tarifler hiçbir yerde gösterilmez.
          </Text>
        </View>

        {error ? (
          <Text className="text-red-500 text-sm text-center mt-6">{error}</Text>
        ) : null}

        {token && settings ? (
          <>
            <SectionTitle>Kontrol</SectionTitle>
            <AdminControls token={token} settings={settings} onChange={handleSettingsChange} />
          </>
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

            {aiUsage ? (
              <>
                <SectionTitle>Yapay zekâ kullanımı</SectionTitle>
                <AiSection ai={aiUsage} />
              </>
            ) : null}

            {serverErrors ? (
              <>
                <SectionTitle>Hatalar</SectionTitle>
                <ErrorList errors={serverErrors} />
              </>
            ) : null}

            {actions ? (
              <>
                <SectionTitle>İşlem geçmişi</SectionTitle>
                <ActionList actions={actions} />
              </>
            ) : null}

            <Text className="text-slate-400 dark:text-slate-500 text-xs text-center mt-2">
              Güncellendi: {updatedAt} · yenilemek için aşağı çek
            </Text>
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}
