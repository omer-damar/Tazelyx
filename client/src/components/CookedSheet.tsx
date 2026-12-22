import { Ionicons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { ActivityIndicator, Modal, Pressable, ScrollView, Text, View } from "react-native";

import { daysUntil, EXPIRING_SOON_DAYS } from "@/components/ExpireBadge";
import {
  ApiError,
  applyCookedRecipe,
  previewCookedRecipe,
  type CookedMatch,
  type CookedResult,
  type Recipe,
} from "@/lib/api";
import { formatQuantity, initialQuantity, stepQuantity } from "@/lib/cooking";

type Row = CookedMatch & { selected: boolean; quantity: number };

// "Bu tarifi yaptım" penceresi: tarifte geçen ve kilerde bulunan ürünleri,
// önerilen miktarlarıyla listeler. Kullanıcı satırları seçip miktarları
// düzelttikten sonra onaylar; ancak o zaman kilerden düşülür.
export function CookedSheet({
  visible,
  recipe,
  token,
  onClose,
  onDone,
}: {
  visible: boolean;
  recipe: Recipe | null;
  token: string | null;
  onClose: () => void;
  onDone: (result: CookedResult) => void;
}) {
  const [rows, setRows] = useState<Row[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!visible || !recipe || !token) return;
    let cancelled = false;
    setRows([]);
    setErrorMessage(null);
    setIsLoading(true);
    previewCookedRecipe(token, recipe.ingredients)
      .then(({ matches }) => {
        if (cancelled) return;
        setRows(matches.map((match) => ({ ...match, selected: true, quantity: initialQuantity(match) })));
      })
      .catch((error) => {
        if (!cancelled) {
          setErrorMessage(error instanceof ApiError ? error.message : "Kiler bilgisi alınamadı.");
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [visible, recipe, token]);

  function updateRow(productId: string, change: (row: Row) => Partial<Row>) {
    setRows((current) => current.map((row) => (row.productId === productId ? { ...row, ...change(row) } : row)));
  }

  const chosen = rows.filter((row) => row.selected && row.quantity > 0);

  async function handleConfirm() {
    if (!token || chosen.length === 0) return;
    setIsSaving(true);
    setErrorMessage(null);
    try {
      const result = await applyCookedRecipe(
        token,
        chosen.map((row) => ({ productId: row.productId, quantity: row.quantity }))
      );
      onDone(result);
    } catch (error) {
      setErrorMessage(error instanceof ApiError ? error.message : "Kiler güncellenemedi.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable className="flex-1 bg-black/40" onPress={onClose} accessibilityLabel="Kapat" />
      <View className="bg-white dark:bg-[#151F2E] rounded-t-3xl px-5 pt-4 pb-8" style={{ maxHeight: "80%" }}>
        <View className="w-10 h-1 rounded-full bg-slate-200 dark:bg-white/20 self-center mb-3" />
        <Text className="text-ink dark:text-white font-semibold text-lg">Afiyet olsun! 🍳</Text>
        <Text className="text-ink-muted dark:text-slate-400 text-sm mt-1 mb-3" numberOfLines={2}>
          "{recipe?.title}" için kilerinden ne kadar kullandın? Miktarları düzeltebilirsin.
        </Text>

        {isLoading ? (
          <ActivityIndicator color="#047857" style={{ marginVertical: 24 }} />
        ) : rows.length === 0 ? (
          <Text className="text-ink-muted dark:text-slate-400 text-sm my-6 text-center">
            {errorMessage ?? "Bu tarifteki malzemelerden hiçbiri kilerinde bulunamadı."}
          </Text>
        ) : (
          <ScrollView style={{ flexGrow: 0 }}>
            {rows.map((row) => {
              const days = daysUntil(row.effectiveExpireDate);
              const isUrgent = days !== null && days >= 0 && days <= EXPIRING_SOON_DAYS;
              return (
                <View
                  key={row.productId}
                  className={`flex-row items-center gap-3 py-3 border-b border-slate-100 dark:border-white/10 ${row.selected ? "" : "opacity-40"}`}>
                  <Pressable
                    onPress={() => updateRow(row.productId, (r) => ({ selected: !r.selected }))}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: row.selected }}
                    accessibilityLabel={row.name}
                    hitSlop={8}>
                    <Ionicons
                      name={row.selected ? "checkbox" : "square-outline"}
                      size={24}
                      color={row.selected ? "#047857" : "#94A3B8"}
                    />
                  </Pressable>
                  <View className="flex-1">
                    <Text className="text-ink dark:text-white font-medium capitalize" numberOfLines={1}>
                      {row.name}
                    </Text>
                    <Text className="text-ink-muted dark:text-slate-400 text-xs" numberOfLines={1}>
                      Kilerde {formatQuantity(row.available, row.unit)}
                      {isUrgent ? " · ⏰ tarihi yaklaşıyor" : ""}
                    </Text>
                  </View>
                  <View className="flex-row items-center gap-2">
                    <Pressable
                      onPress={() => updateRow(row.productId, (r) => ({ quantity: stepQuantity(r.quantity, r.unit, -1, r.available) }))}
                      disabled={!row.selected}
                      accessibilityLabel={`${row.name} miktarını azalt`}
                      className="w-8 h-8 rounded-full bg-slate-100 dark:bg-white/10 items-center justify-center active:opacity-60">
                      <Ionicons name="remove" size={18} color="#047857" />
                    </Pressable>
                    <Text className="text-ink dark:text-white font-semibold text-sm text-center" style={{ minWidth: 64 }}>
                      {formatQuantity(row.quantity, row.unit)}
                    </Text>
                    <Pressable
                      onPress={() => updateRow(row.productId, (r) => ({ quantity: stepQuantity(r.quantity, r.unit, 1, r.available) }))}
                      disabled={!row.selected}
                      accessibilityLabel={`${row.name} miktarını artır`}
                      className="w-8 h-8 rounded-full bg-slate-100 dark:bg-white/10 items-center justify-center active:opacity-60">
                      <Ionicons name="add" size={18} color="#047857" />
                    </Pressable>
                  </View>
                </View>
              );
            })}
          </ScrollView>
        )}

        {errorMessage && rows.length > 0 ? (
          <Text className="text-rose-600 text-sm mt-3">{errorMessage}</Text>
        ) : null}

        <View className="flex-row gap-3 mt-4">
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            className="flex-1 border border-slate-200 dark:border-white/20 rounded-xl py-3 items-center active:opacity-70">
            <Text className="text-ink dark:text-white font-semibold">Vazgeç</Text>
          </Pressable>
          <Pressable
            onPress={handleConfirm}
            disabled={isSaving || chosen.length === 0}
            accessibilityRole="button"
            className="flex-1 bg-brand-green rounded-xl py-3 items-center active:opacity-80 disabled:opacity-40">
            {isSaving ? (
              <ActivityIndicator color="white" />
            ) : (
              <Text className="text-white font-semibold">Kilerden düş</Text>
            )}
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}
