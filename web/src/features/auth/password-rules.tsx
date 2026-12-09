import { passwordRules } from "@/lib/validation/password";

export function PasswordRules({ id }: { id?: string }) {
  return (
    <ul id={id} className="list-disc space-y-0.5 pl-5 text-xs text-text-muted">
      {passwordRules.map((rule) => (
        <li key={rule}>{rule}</li>
      ))}
    </ul>
  );
}
