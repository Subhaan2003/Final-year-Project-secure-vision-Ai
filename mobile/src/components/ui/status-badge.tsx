import {
  Ban,
  Circle,
  CircleCheck,
  CircleDashed,
  CircleX,
  EyeOff,
  Lock,
  Mail,
  RefreshCw,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react-native";
import { View } from "react-native";
import { useTheme } from "@/theme/theme";
import { radius, space } from "@/theme/tokens";
import { Text } from "./text";

/**
 * The status badge from web/src/components/ui/status-badge.tsx (DESIGN.md 2.2): pill,
 * soft tint of the status colour, a dot or icon, and always a word.
 */
export type StatusKind =
  | "online"
  | "live"
  | "offline"
  | "error"
  | "privacy"
  | "reconnecting"
  | "testing"
  | "untested"
  | "active"
  | "invited"
  | "locked"
  | "deactivated"
  | "twoFactor";
export type Tone = "success" | "neutral" | "danger" | "warning" | "accent";

const styles: Record<StatusKind, { label: string; Icon: LucideIcon; tone: Tone; dot?: boolean }> = {
  online: { label: "Online", Icon: Circle, tone: "success", dot: true },
  live: { label: "Live", Icon: Circle, tone: "success", dot: true },
  offline: { label: "Offline", Icon: Circle, tone: "neutral", dot: true },
  error: { label: "Error", Icon: CircleX, tone: "danger" },
  privacy: { label: "Privacy mode", Icon: EyeOff, tone: "warning" },
  reconnecting: { label: "Reconnecting", Icon: RefreshCw, tone: "warning" },
  testing: { label: "Testing…", Icon: RefreshCw, tone: "accent" },
  untested: { label: "Not tested", Icon: CircleDashed, tone: "neutral" },
  active: { label: "Active", Icon: CircleCheck, tone: "success" },
  invited: { label: "Invited", Icon: Mail, tone: "neutral" },
  locked: { label: "Locked", Icon: Lock, tone: "danger" },
  deactivated: { label: "Deactivated", Icon: Ban, tone: "danger" },
  twoFactor: { label: "2FA", Icon: ShieldCheck, tone: "accent" },
};

/** `#RRGGBB` at the given opacity (the badge tint is about 12%). */
export function withAlpha(hex: string, alpha: number): string {
  const value = Math.round(alpha * 255)
    .toString(16)
    .padStart(2, "0");
  return /^#[0-9a-f]{6}$/i.test(hex) ? `${hex}${value}` : hex;
}

/** `label` replaces the word, e.g. "Connected" for a passed connection test (as on the web). */
export function StatusBadge({ kind, label }: { kind: StatusKind; label?: string }) {
  const s = styles[kind];
  return <ToneBadge tone={s.tone} Icon={s.Icon} label={label ?? s.label} dot={s.dot} />;
}

/** A badge with any tone, icon and word (the web's ToneBadge). */
export function ToneBadge({ tone: toneName, Icon, label, dot = false }: { tone: Tone; Icon: LucideIcon; label: string; dot?: boolean }) {
  const { scheme, color } = useTheme();
  const s = { Icon, label, dot };
  const tone = color[toneName];
  return (
    <View
      accessible
      accessibilityLabel={`Status: ${s.label}`}
      style={{
        flexDirection: "row",
        alignItems: "center",
        alignSelf: "flex-start",
        gap: 6,
        paddingHorizontal: space.sm,
        paddingVertical: 2,
        borderRadius: radius.pill,
        backgroundColor: withAlpha(tone, 0.12),
      }}
    >
      <s.Icon size={12} strokeWidth={s.dot ? 0 : 2} color={tone} fill={s.dot ? tone : "none"} />
      {/* Light mode: text in the main colour (status colours are below 4.5:1 there). */}
      <Text variant="label" style={{ fontSize: 12, lineHeight: 18, color: scheme === "dark" ? tone : color.text }}>
        {s.label}
      </Text>
    </View>
  );
}
