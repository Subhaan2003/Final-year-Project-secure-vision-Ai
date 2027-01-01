import { Screen } from "@/components/ui/screen";
import { ProfileForm } from "@/features/account/profile-form";
import { useAuth } from "@/lib/auth/auth-context";

export default function EditProfileScreen() {
  const { me } = useAuth();
  if (!me) return null;
  return (
    <Screen edges={["left", "right"]}>
      <ProfileForm user={me.user} />
    </Screen>
  );
}
