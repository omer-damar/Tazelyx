import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, Switch, Text, TextInput, View } from "react-native";

import {
  ApiError,
  refreshDemoAccount,
  undoDemoRefresh,
  updateAdminSettings,
  type AdminSettings,
  type AnnouncementTone,
  type DemoRefreshInfo,
} from "@/lib/api";

const ANNOUNCEMENT_MAX_LENGTH = 280;

function errorMessage(error: unknown, fallback: string) {
  return error instanceof ApiError ? error.message : fallback;
}

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString("tr-TR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function Card({ title, icon, children }: { title: string; icon: keyof typeof Ionicons.glyphMap; children: React.ReactNode }) {
  return (
    <View className="bg-white dark:bg-[#151F2E] rounded-2xl border border-slate-100/80 dark:border-white/10 px-4 py-3 mb-3">
      <View className="flex-row items-center gap-1.5 mb-2">
        <Ionicons name={icon} size={16} color="#047857" />
        <Text className="text-ink dark:text-white text-sm font-semibold">{title}</Text>
      </View>
      {children}
    </View>
  );
}

function Button({
  label,
  onPress,
  tone = "primary",
  disabled,
  busy,
}: {
  label: string;
  onPress: () => void;
  tone?: "primary" | "secondary" | "danger";
  disabled?: boolean;
  busy?: boolean;
}) {
  const box =
    tone === "primary"
      ? "bg-brand-green"
      : tone === "danger"
        ? "bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-400/20"
        : "border border-slate-200 dark:border-white/15";
  const text = tone === "primary" ? "text-white" : tone === "danger" ? "text-red-600 dark:text-red-300" : "text-ink dark:text-white";
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || busy}
      accessibilityRole="button"
      className={`flex-1 h-11 rounded-xl items-center justify-center active:opacity-70 ${box} ${disabled ? "opacity-40" : ""}`}>
      {busy ? <ActivityIndicator color={tone === "primary" ? "#fff" : "#047857"} /> : <Text className={`font-semibold text-sm ${text}`}>{label}</Text>}
    </Pressable>
  );
}

function AiSwitchCard({ token, settings, onChange }: { token: string; settings: AdminSettings; onChange: (next: AdminSettings) => void }) {
  const [busy, setBusy] = useState(false);

  async function apply(aiEnabled: boolean) {
    setBusy(true);
    try {
      onChange({ ...settings, ...(await updateAdminSettings(token, { aiEnabled })) });
    } catch (error) {
      Alert.alert("Kaydedilemedi", errorMessage(error, "Ayar değiştirilemedi."));
    } finally {
      setBusy(false);
    }
  }

  function toggle(next: boolean) {
    if (next) return apply(true);
    Alert.alert(
      "AI özellikleri kapatılsın mı?",
      "Tarif önerisi tüm kullanıcılar için kapanır; fiş okuma kural tabanlı okuyucuya, raf ömrü tahmini varsayılan süreye düşer.",
      [
        { text: "Vazgeç", style: "cancel" },
        { text: "Kapat", style: "destructive", onPress: () => apply(false) },
      ]
    );
  }

  return (
    <Card title="AI özellikleri" icon="flash-outline">
      <View className="flex-row items-center">
        <Text className="flex-1 text-ink-muted dark:text-slate-300 text-sm pr-3">
          {settings.aiEnabled
            ? "Açık. Kota ya da maliyet sorunu olursa buradan anında kapatabilirsin."
            : "Kapalı: tarif önerisi devre dışı, fiş ve raf ömrü yedek yöntemle çalışıyor."}
        </Text>
        {busy ? (
          <ActivityIndicator color="#047857" />
        ) : (
          <Switch
            value={settings.aiEnabled}
            onValueChange={toggle}
            trackColor={{ true: "#047857", false: "#E11D48" }}
            thumbColor="#FFFFFF"
            accessibilityLabel="AI özelliklerini aç ya da kapat"
          />
        )}
      </View>
    </Card>
  );
}

function AnnouncementCard({ token, settings, onChange }: { token: string; settings: AdminSettings; onChange: (next: AdminSettings) => void }) {
  const current = settings.announcement;
  const [text, setText] = useState(current.text);
  const [tone, setTone] = useState<AnnouncementTone>(current.tone);
  const [busy, setBusy] = useState<"publish" | "remove" | null>(null);

  useEffect(() => {
    setText(current.text);
    setTone(current.tone);
  }, [current.text, current.tone]);

  async function save(active: boolean) {
    setBusy(active ? "publish" : "remove");
    try {
      onChange({ ...settings, ...(await updateAdminSettings(token, { announcement: { text, tone, active } })) });
    } catch (error) {
      Alert.alert("Kaydedilemedi", errorMessage(error, "Duyuru kaydedilemedi."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card title="Uygulama içi duyuru" icon="megaphone-outline">
      <Text className="text-ink-muted dark:text-slate-400 text-xs mb-2">
        {current.active
          ? `Yayında · ${current.updatedAt ? formatDateTime(current.updatedAt) : ""} — herkes Kiler ekranının üstünde görüyor.`
          : "Yayında duyuru yok."}
      </Text>
      <TextInput
        value={text}
        onChangeText={setText}
        placeholder="ör. Bu akşam 22:00'de kısa bir bakım yapılacak."
        placeholderTextColor="#94a3b8"
        multiline
        maxLength={ANNOUNCEMENT_MAX_LENGTH}
        accessibilityLabel="Duyuru metni"
        className="border border-slate-200 dark:border-white/10 rounded-xl px-3 py-2 text-sm text-ink dark:text-white bg-slate-50 dark:bg-white/5"
        style={{ minHeight: 72, textAlignVertical: "top" }}
      />
      <View className="flex-row items-center justify-between mt-2 mb-3">
        <View className="flex-row gap-2">
          {(["info", "warning"] as const).map((option) => (
            <Pressable
              key={option}
              onPress={() => setTone(option)}
              accessibilityRole="radio"
              accessibilityState={{ selected: tone === option }}
              className={`px-3 py-1.5 rounded-full border ${
                tone === option ? "bg-brand-green border-brand-green" : "border-slate-200 dark:border-white/15"
              }`}>
              <Text className={`text-xs font-medium ${tone === option ? "text-white" : "text-ink dark:text-slate-200"}`}>
                {option === "info" ? "Bilgi" : "Uyarı"}
              </Text>
            </Pressable>
          ))}
        </View>
        <Text className="text-slate-400 dark:text-slate-500 text-[11px]">
          {text.length}/{ANNOUNCEMENT_MAX_LENGTH}
        </Text>
      </View>
      <View className="flex-row gap-2">
        <Button
          label={current.active ? "Güncelle" : "Yayınla"}
          onPress={() => save(true)}
          disabled={!text.trim()}
          busy={busy === "publish"}
        />
        {current.active ? (
          <Button label="Yayından kaldır" tone="secondary" onPress={() => save(false)} busy={busy === "remove"} />
        ) : null}
      </View>
    </Card>
  );
}

function describeRefresh(info: DemoRefreshInfo) {
  const { summary } = info;
  const base = `${summary.insertedProducts} ürün, ${summary.insertedLogs} geçmiş kaydı eklendi; ${summary.deletedProducts} tarihi geçmiş ürün silindi.`;
  return info.undoneAt
    ? `${formatDateTime(info.createdAt)} yenilemesi ${formatDateTime(info.undoneAt)}'de geri alındı.`
    : `Son yenileme ${formatDateTime(info.createdAt)}: ${base}`;
}

function DemoCard({ token, settings, onChange }: { token: string; settings: AdminSettings; onChange: (next: AdminSettings) => void }) {
  const demo = settings.demo;
  const [busy, setBusy] = useState<"refresh" | "undo" | null>(null);

  async function run(kind: "refresh" | "undo") {
    setBusy(kind);
    try {
      const { lastRefresh } = kind === "refresh" ? await refreshDemoAccount(token) : await undoDemoRefresh(token);
      onChange({ ...settings, demo: { configured: true, accountFound: true, lastRefresh } });
    } catch (error) {
      Alert.alert(kind === "refresh" ? "Yenilenemedi" : "Geri alınamadı", errorMessage(error, "İşlem tamamlanamadı."));
    } finally {
      setBusy(null);
    }
  }

  function confirmRefresh() {
    Alert.alert(
      "Demo hesabı yenilensin mi?",
      "Tarihi geçmiş ürünler silinir, taze ürünler ve son günlerin tüketim geçmişi eklenir. Bu yenilemeyi daha sonra geri alabilirsin.",
      [
        { text: "Vazgeç", style: "cancel" },
        { text: "Yenile", onPress: () => run("refresh") },
      ]
    );
  }

  function confirmUndo() {
    Alert.alert("Son yenileme geri alınsın mı?", "Eklenen ürünler ve kayıtlar silinir, silinen ürünler geri gelir.", [
      { text: "Vazgeç", style: "cancel" },
      { text: "Geri al", style: "destructive", onPress: () => run("undo") },
    ]);
  }

  let status: string;
  if (!demo?.configured) status = "Demo hesabı tanımlı değil. Sunucuda DEMO_ACCOUNT_EMAIL ortam değişkenini ayarlaman gerekiyor.";
  else if (!demo.accountFound) status = "DEMO_ACCOUNT_EMAIL ile kayıtlı bir hesap bulunamadı.";
  else if (!demo.lastRefresh) status = "Bu panelden henüz yenilenmedi.";
  else status = describeRefresh(demo.lastRefresh);

  const ready = Boolean(demo?.configured && demo.accountFound);
  const canUndo = Boolean(ready && demo?.lastRefresh && !demo.lastRefresh.undoneAt);

  return (
    <Card title="Demo hesabı" icon="sparkles-outline">
      <Text className="text-ink-muted dark:text-slate-400 text-xs mb-3">{status}</Text>
      <View className="flex-row gap-2">
        <Button label="Demo hesabını yenile" onPress={confirmRefresh} disabled={!ready || busy === "undo"} busy={busy === "refresh"} />
        {canUndo ? <Button label="Geri al" tone="secondary" onPress={confirmUndo} disabled={busy === "refresh"} busy={busy === "undo"} /> : null}
      </View>
    </Card>
  );
}

export function AdminControls({
  token,
  settings,
  onChange,
}: {
  token: string;
  settings: AdminSettings;
  onChange: (next: AdminSettings) => void;
}) {
  return (
    <>
      <AiSwitchCard token={token} settings={settings} onChange={onChange} />
      <AnnouncementCard token={token} settings={settings} onChange={onChange} />
      <DemoCard token={token} settings={settings} onChange={onChange} />
      <Pressable
        onPress={() => router.push("/(app)/admin-users")}
        accessibilityRole="button"
        className="flex-row items-center bg-white dark:bg-[#151F2E] rounded-2xl border border-slate-100/80 dark:border-white/10 px-4 py-3.5 mb-3 active:opacity-70">
        <Ionicons name="people-outline" size={18} color="#047857" />
        <View className="flex-1 ml-2">
          <Text className="text-ink dark:text-white text-sm font-semibold">Hesapları yönet</Text>
          <Text className="text-ink-muted dark:text-slate-400 text-xs">Askıya al, doğrulama e-postası gönder, sil</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color="#94a3b8" />
      </Pressable>
    </>
  );
}
