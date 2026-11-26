import Constants from "expo-constants";
import { Platform } from "react-native";
import { resolveApiUrl } from "../utils/apiConfig";

export const API_URL = resolveApiUrl(
  process.env.EXPO_PUBLIC_API_URL,
  Platform.OS === "web" && typeof window !== "undefined" ? window.location : undefined,
  __DEV__ ? Constants.expoConfig?.hostUri : undefined,
);
export const API_ORIGIN = API_URL.replace(/\/api$/, "");
