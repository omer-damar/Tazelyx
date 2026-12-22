import { Ionicons } from "@expo/vector-icons";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, FlatList, Pressable, RefreshControl, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useAuth } from "@/context/AuthContext";
import {
  ApiError,
  deleteUserAsAdmin,
  getAdminUsers,
  resendUserVerification,
  setUserSuspended,
  type AdminUser,
} from "@/lib/api";

const SEARCH_DELAY_MS = 350;

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function Badge({ label, color }: { label: string; color: "amber" | "red" | "green" | "slate" }) {
  const styles = {
    amber: "bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-300",
    red: "bg-red-50 dark:bg-red-500/10 text-red-600 dark:text-red-300",
    green: "bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    slate: "bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-slate-300",
  }[color];
  return <Text className={`text-[11px] font-medium px-2 py-0.5 rounded-full overflow-hidden ${styles}`}>{label}</Text>;
}

function ActionButton({
  label,
  icon,
  onPress,
  danger,
}: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
  danger?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      className={`flex-row items-center gap-1 px-3 py-2 rounded-lg border active:opacity-70 ${
        danger ? "border-red-200 dark:border-red-400/30" : "border-slate-200 dark:border-white/15"
      }`}>
      <Ionicons name={icon} size={14} color={danger ? "#E11D48" : "#047857"} />
      <Text className={`text-xs font-semibold ${danger ? "text-red-600 dark:text-red-300" : "text-ink dark:text-white"}`}>
        {label}
      </Text>
    </Pressable>
  );
}

export default function AdminUsersScreen() {
  const { token } = useAuth();
  const [query, setQuery] = useState("");
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const load = useCallback(
    async (search: string) => {
      if (!token) return;
      try {
        const result = await getAdminUsers(token, search);
        setUsers(result.users);
        setTotal(result.total);
        setError(null);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Hesaplar alınamadı.");
      }
    },
    [token]
  );

  useEffect(() => {
    const timer = setTimeout(() => load(query), query ? SEARCH_DELAY_MS : 0);
    return () => clearTimeout(timer);
  }, [load, query]);

  async function refresh() {
    setIsRefreshing(true);
    await load(query);
    setIsRefreshing(false);
  }

  async function runAction(user: AdminUser, action: () => Promise<{ message: string }>) {
    setBusyId(user.id);
    try {
      const { message } = await action();
      await load(query);
      Alert.alert("Tamam", message);
    } catch (err) {
      Alert.alert("İşlem yapılamadı", err instanceof ApiError ? err.message : "Bir şeyler ters gitti.");
    } finally {
      setBusyId(null);
    }
  }

  function confirmSuspend(user: AdminUser) {
    if (!token) return;
    const suspend = !user.suspended;
    Alert.alert(
      suspend ? "Hesap askıya alınsın mı?" : "Askı kaldırılsın mı?",
      suspend
        ? `${user.email} giriş yapamaz ve açık oturumu kapanır. Verileri silinmez.`
        : `${user.email} yeniden giriş yapabilir.`,
      [
        { text: "Vazgeç", style: "cancel" },
        {
          text: suspend ? "Askıya al" : "Askıyı kaldır",
          style: suspend ? "destructive" : "default",
          onPress: () => runAction(user, () => setUserSuspended(token, user.id, suspend)),
        },
      ]
    );
  }

  function confirmResend(user: AdminUser) {
    if (!token) return;
    Alert.alert("Doğrulama e-postası gönderilsin mi?", `${user.email} adresine yeni bir onay bağlantısı gider.`, [
      { text: "Vazgeç", style: "cancel" },
      { text: "Gönder", onPress: () => runAction(user, () => resendUserVerification(token, user.id)) },
    ]);
  }

  // İki aşamalı onay: silme geri alınamaz.
  function confirmDelete(user: AdminUser) {
    if (!token) return;
    Alert.alert(
      "Hesap kalıcı olarak silinsin mi?",
      `${user.email} hesabı ve tüm verileri (${user.productCount} ürün, geçmiş, kayıtlı tarifler) silinir. Bu işlem geri alınamaz.`,
      [
        { text: "Vazgeç", style: "cancel" },
        {
          text: "Devam",
          style: "destructive",
          onPress: () =>
            Alert.alert("Son onay", `${user.email} silinecek. Emin misin?`, [
              { text: "Vazgeç", style: "cancel" },
              {
                text: "Kalıcı olarak sil",
                style: "destructive",
                onPress: () => runAction(user, () => deleteUserAsAdmin(token, user.id, user.email)),
              },
            ]),
        },
      ]
    );
  }

  function renderUser({ item }: { item: AdminUser }) {
    const expanded = expandedId === item.id;
    const protectedAccount = item.isSelf || item.role === "admin";
    return (
      <Pressable
        onPress={() => setExpandedId(expanded ? null : item.id)}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        className="bg-white dark:bg-[#151F2E] rounded-2xl border border-slate-100/80 dark:border-white/10 px-4 py-3 mb-2">
        <View className="flex-row items-center">
          <View className="flex-1 pr-2">
            <Text className="text-ink dark:text-white text-sm font-semibold" numberOfLines={1}>
              {item.email}
            </Text>
            <Text className="text-ink-muted dark:text-slate-400 text-xs mt-0.5" numberOfLines={1}>
              {item.name ? `${item.name} · ` : ""}
              {formatDate(item.createdAt)} · {item.productCount} ürün
            </Text>
          </View>
          {busyId === item.id ? (
            <ActivityIndicator color="#047857" />
          ) : (
            <Ionicons name={expanded ? "chevron-up" : "chevron-down"} size={18} color="#94a3b8" />
          )}
        </View>
        <View className="flex-row flex-wrap gap-1.5 mt-2">
          {item.isSelf ? <Badge label="Sen" color="green" /> : null}
          {item.role === "admin" ? <Badge label="Yönetici" color="green" /> : null}
          {item.suspended ? <Badge label="Askıda" color="red" /> : null}
          {!item.emailVerified ? <Badge label="Doğrulanmamış" color="amber" /> : null}
        </View>
        {expanded ? (
          <View className="flex-row flex-wrap gap-2 mt-3 pt-3 border-t border-slate-100 dark:border-white/5">
            {!item.emailVerified ? (
              <ActionButton label="Doğrulama e-postası" icon="mail-outline" onPress={() => confirmResend(item)} />
            ) : null}
            {!protectedAccount ? (
              <>
                <ActionButton
                  label={item.suspended ? "Askıyı kaldır" : "Askıya al"}
                  icon={item.suspended ? "lock-open-outline" : "lock-closed-outline"}
                  onPress={() => confirmSuspend(item)}
                />
                <ActionButton label="Sil" icon="trash-outline" danger onPress={() => confirmDelete(item)} />
              </>
            ) : (
              <Text className="text-ink-muted dark:text-slate-400 text-xs">
                Yönetici hesapları bu panelden askıya alınamaz ya da silinemez.
              </Text>
            )}
          </View>
        ) : null}
      </Pressable>
    );
  }

  return (
    <SafeAreaView edges={["bottom"]} className="flex-1 bg-surface dark:bg-[#0B1220]">
      <View className="px-4 pt-3">
        <View className="flex-row items-start gap-2 bg-amber-50 dark:bg-amber-500/10 rounded-xl px-3 py-2.5 mb-3">
          <Ionicons name="eye-outline" size={16} color="#D97706" />
          <Text className="text-amber-800 dark:text-amber-200 text-xs flex-1">
            Bu ekran kullanıcıların e-posta adreslerini gösterir; yalnızca yöneticiler açabilir. Kilerler ve
            tarifler burada da görünmez.
          </Text>
        </View>
        <View
          className="flex-row items-center border border-slate-200 dark:border-white/10 rounded-xl px-3 bg-white dark:bg-[#151F2E] mb-2"
          style={{ height: 44 }}>
          <Ionicons name="search-outline" size={18} color="#94a3b8" />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="E-postada ara..."
            placeholderTextColor="#94a3b8"
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel="Hesaplarda e-postaya göre ara"
            className="flex-1 ml-2 text-ink dark:text-white"
            style={{ height: 44, paddingVertical: 0 }}
          />
        </View>
        {users ? (
          <Text className="text-ink-muted dark:text-slate-400 text-xs mb-2">
            {total} hesap{total > users.length ? ` · en yeni ${users.length} tanesi gösteriliyor` : ""}
          </Text>
        ) : null}
      </View>

      {error ? (
        <Text className="text-red-500 text-sm text-center mt-6 px-4">{error}</Text>
      ) : !users ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator color="#047857" />
        </View>
      ) : (
        <FlatList
          data={users}
          keyExtractor={(item) => item.id}
          renderItem={renderUser}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 40 }}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={refresh} tintColor="#047857" />}
          ListEmptyComponent={
            <Text className="text-ink-muted dark:text-slate-400 text-sm text-center mt-6">Eşleşen hesap yok.</Text>
          }
        />
      )}
    </SafeAreaView>
  );
}
