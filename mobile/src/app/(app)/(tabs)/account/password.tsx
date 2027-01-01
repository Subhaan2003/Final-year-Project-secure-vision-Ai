import { Screen } from "@/components/ui/screen";
import { Text } from "@/components/ui/text";
import { ChangePasswordForm } from "@/features/account/change-password-form";

export default function ChangePasswordScreen() {
  return (
    <Screen edges={["left", "right"]}>
      <Text tone="muted">Change the password you use to sign in.</Text>
      <ChangePasswordForm />
    </Screen>
  );
}
