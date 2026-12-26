import { configure } from "@testing-library/react-native";

// Screen tests render the whole app; give findBy/waitFor time on slower machines and CI.
configure({ asyncUtilTimeout: 5000 });

// AsyncStorage has no native module in Jest; use the in-memory mock it ships.
jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);

// The phone's encrypted storage, as an in-memory map for tests.
jest.mock("expo-secure-store", () => {
  const store = new Map<string, string>();
  return {
    __store: store,
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    setItemAsync: jest.fn(async (key: string, value: string) => {
      store.set(key, value);
    }),
    deleteItemAsync: jest.fn(async (key: string) => {
      store.delete(key);
    }),
  };
});
