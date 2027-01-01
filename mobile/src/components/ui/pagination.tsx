import { View } from "react-native";
import { Button } from "./button";
import { Text } from "./text";

/** Previous/next pages with "Page X of Y · N total" (as web/src/components/ui/pagination.tsx). */
export function Pagination({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <View accessibilityLabel="Pagination" style={{ gap: 8 }}>
      <Text variant="small" tone="muted">
        Page {page} of {pages} · {total} total
      </Text>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Button title="Previous" variant="secondary" disabled={page <= 1} onPress={() => onPage(page - 1)} />
        </View>
        <View style={{ flex: 1 }}>
          <Button title="Next" variant="secondary" disabled={page >= pages} onPress={() => onPage(page + 1)} />
        </View>
      </View>
    </View>
  );
}
