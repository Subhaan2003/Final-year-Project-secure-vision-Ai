import * as SecureStore from "expo-secure-store";

/**
 * The access token is kept in the phone's encrypted storage (Keychain / Keystore),
 * never in AsyncStorage, so reopening the app within 15 minutes keeps the session.
 */
const KEY = "sv.access_token";

export const tokenStorage = {
  load: async (): Promise<string | null> => {
    try {
      return await SecureStore.getItemAsync(KEY);
    } catch {
      return null;
    }
  },
  save: (token: string) => SecureStore.setItemAsync(KEY, token).catch(() => undefined),
  clear: () => SecureStore.deleteItemAsync(KEY).catch(() => undefined),
};
