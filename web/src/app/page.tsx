import { ApiStatus } from "./api-status";

// Temporary start page for the project setup (KAN-44). KAN-32 (role-based
// routing) replaces it with a redirect to /login or the user's role area.
export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center gap-6 p-6">
      <h1 className="text-2xl font-semibold">Secure Vision AI</h1>
      <p className="text-sm text-gray-600 dark:text-gray-400">
        Residential security surveillance and incident management.
      </p>
      <ApiStatus />
    </main>
  );
}
