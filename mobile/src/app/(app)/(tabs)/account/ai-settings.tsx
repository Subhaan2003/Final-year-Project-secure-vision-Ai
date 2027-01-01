import { RoleGate } from "@/components/role-gate";
import { AiSettingsScreen } from "@/features/preview/ai-settings";

/** PREVIEW (Sprints 3–4): per-camera AI sensitivity, pipeline status and face-obscured switch, as on the web. */
export default function AiSettings() {
  return (
    <RoleGate role="Homeowner">
      <AiSettingsScreen />
    </RoleGate>
  );
}
