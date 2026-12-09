// src/api/apiClient.js
import { trackRequestStart, trackRequestEnd } from "../utils/requestTracker";

// The backend runs on port 5099 of the same machine that serves this page, so opening the admin site from
// another computer on the LAN (http://192.168.x.x:5173) still reaches the API. VITE_API_URL overrides it.
export const API_ORIGIN = (import.meta.env?.VITE_API_URL ||
  (typeof window !== "undefined" && window.location?.hostname
    ? `${window.location.protocol}//${window.location.hostname}:5099`
    : "http://localhost:5099")).replace(/\/$/, "");
const BASE_URL = `${API_ORIGIN}/api`;
const USER_ID_STORAGE_KEY = "currentUserId";
const AUTH_TOKEN_KEY = "auth_token";
const AUTH_REFRESH_KEY = "auth_refresh_token";

export const LOGIN_NOTICE_KEY = "login_notice";

let cachedAuthToken = null;
let onUnauthorizedCallback = null;
let cachedUserId = null;

function getCurrentUserId() {
  if (cachedUserId) return cachedUserId;

  if (typeof window !== "undefined") {
    const stored = window.localStorage.getItem(USER_ID_STORAGE_KEY);
    if (stored) {
      cachedUserId = stored;
      return cachedUserId;
    }
  }

  return null;
}

function setCurrentUserId(id) {
  cachedUserId = String(id);
  if (typeof window !== "undefined") {
    window.localStorage.setItem(USER_ID_STORAGE_KEY, cachedUserId);
  }
}

/** ---------- Auth token helpers ---------- */
function setAuthToken(token, { persist = true } = {}) {
  cachedAuthToken = token;
  if (persist && typeof window !== "undefined") {
    window.localStorage.setItem(AUTH_TOKEN_KEY, token);
  }
}

function getAuthToken() {
  if (cachedAuthToken) {
    if (isTokenExpired(cachedAuthToken)) {
      clearAuthToken();
      return null;
    }
    return cachedAuthToken;
  }

  if (typeof window !== "undefined") {
    const t = window.localStorage.getItem(AUTH_TOKEN_KEY);
    if (t) {
      if (isTokenExpired(t)) {
        clearAuthToken();
        return null;
      }
      cachedAuthToken = t;
      return t;
    }
  }
  return null;
}

function clearAuthToken() {
  cachedAuthToken = null;
  if (typeof window !== "undefined") {
    window.localStorage.removeItem(AUTH_TOKEN_KEY);
    window.localStorage.removeItem(AUTH_REFRESH_KEY);
  }
}

function isTokenExpired(token) {
  if (!token) return true;

  try {
    const base64Url = token.split(".")[1];
    const base64 = base64Url.replace(/-/g, "+").replace(/_/g, "/");
    const jsonPayload = decodeURIComponent(
      atob(base64)
        .split("")
        .map((c) => "%" + ("00" + c.charCodeAt(0).toString(16)).slice(-2))
        .join("")
    );
    const decoded = JSON.parse(jsonPayload);

    // exp is in seconds, Date.now() is in milliseconds
    if (decoded.exp && decoded.exp * 1000 < Date.now()) {
      console.log("⏰ Token expired");
      return true;
    }
    return false;
  } catch (error) {
    console.error("❌ Token decode error:", error);
    return true;
  }
}

/** optional: register a callback when server returns 401 (unauthorized) */
function onUnauthorized(cb) {
  onUnauthorizedCallback = cb;
}


export function setRefreshToken(token) {
  if (typeof window !== "undefined") {
    window.localStorage.setItem(AUTH_REFRESH_KEY, token);
  }
}

/** ---------- core request helper ---------- */
export async function request(path, options = {}) {
  const url = `${BASE_URL}${path}`;
  const isLoginPath = path.toLowerCase().startsWith("/auth/login");

  // Build headers
  const isFormData = typeof FormData !== "undefined" && options.body instanceof FormData;
  const defaultHeaders = isFormData ? {} : { "Content-Type": "application/json" };

  const token = getAuthToken();
  if (token && !options.skipAuth) {
    defaultHeaders["Authorization"] = `Bearer ${token}`;
  }

  const currentUserId = getCurrentUserId();
  if (currentUserId) {
    defaultHeaders["X-User-Id"] = currentUserId;
  }

  const headers = {
    ...defaultHeaders,
    ...(options.headers || {}),
  };

  const fetchOptions = {
    ...options,
    headers,
  };

  if (
    fetchOptions.body &&
    typeof fetchOptions.body === "object" &&
    !(typeof FormData !== "undefined" && fetchOptions.body instanceof FormData)
  ) {
    fetchOptions.body = JSON.stringify(fetchOptions.body);
  }

  trackRequestStart();
  try {
    const res = await fetch(url, fetchOptions);

    // Handle 401 explicitly (optionally attempt refresh)
    if (res.status === 401) {
      let displayMessage = isLoginPath
        ? "Sai tài khoản hoặc mật khẩu, vui lòng đăng nhập lại."
        : "Phiên đăng nhập không hợp lệ hoặc đã bị thu hồi. Vui lòng đăng nhập lại.";
      try {
        const errText = await res.text();
        displayMessage = errText || displayMessage;
        const parsed = errText ? JSON.parse(errText) : null;
        if (parsed) {
          if (typeof parsed === "string") {
            displayMessage = parsed;
          } else if (parsed.message) {
            displayMessage = parsed.message;
          }
        }
      } catch {
        // Keep the plain-text response or default message if JSON parsing fails.
      }

      // call optional callback (e.g. redirect to login)

      if (isLoginPath || options.skipAuth) {
        throw new Error(displayMessage);
      }

      clearAuthToken();
      // The login page shows why the user was signed out (account locked, session revoked...).
      if (typeof window !== "undefined") {
        try { window.sessionStorage.setItem(LOGIN_NOTICE_KEY, displayMessage); } catch { /* storage unavailable */ }
      }

      if (typeof onUnauthorizedCallback === "function") {
        onUnauthorizedCallback();
      } else {
        // default behaviour: clear token + local user info
        logout();
      }

      // throw descriptive error
      throw new Error(displayMessage);
    }

    if (!res.ok) {
      const errText = await res.text();
      let displayMessage = errText;
      try {
        const parsed = errText ? JSON.parse(errText) : null;
        if (parsed) {
          if (typeof parsed === "string") {
            displayMessage = parsed;
          } else if (Array.isArray(parsed)) {
            // Some endpoints answer with a list of messages, e.g. ["Tên danh mục đã tồn tại."]
            displayMessage = parsed.filter((item) => typeof item === "string").join(" ") || displayMessage;
          } else if (parsed.message) {
            displayMessage = parsed.message;
          } else if (parsed.errors && typeof parsed.errors === "object") {
            const firstKey = Object.keys(parsed.errors)[0];
            if (firstKey && Array.isArray(parsed.errors[firstKey])) {
              displayMessage = parsed.errors[firstKey][0];
            }
          }
        }
        // eslint-disable-next-line no-unused-vars
      } catch (_) {
        // ignore JSON parse errors, fall back to raw text
      }
      throw Object.assign(new Error(displayMessage || `${res.status} ${res.statusText}`), { status: res.status });
    }

    const contentType = res.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      return res.json();
    }
    return res.text();
  } finally {
    trackRequestEnd();
  }
}

/** ---------- Auth endpoints helpers ---------- */
/**
 * login: calls backend /auth/login
 * On success, setAuthToken(...) is called automatically.
 * Backend expected to return { token, refreshToken?, expiresIn?, userName?, role? }
 */
export async function login(username, password) {
  const data = await request("/auth/login", {
    method: "POST",
    body: { username, password },
    skipAuth: true, // no auth header for login
  });
  // adapt to your backend response shape
  if (data?.token) {
    setAuthToken(data.token, { persist: true });
    if (data.refreshToken) setRefreshToken(data.refreshToken);

    // Prefer explicit userId from backend; fallback to decode token
    if (data.userId) {
      setCurrentUserId(data.userId);
    } else {
      try {
        const base64Url = data.token.split(".")[1];
        const base64 = base64Url.replace(/-/g, "+").replace(/_/g, "/");
        const jsonPayload = decodeURIComponent(
          atob(base64)
            .split("")
            .map((c) => "%" + ("00" + c.charCodeAt(0).toString(16)).slice(-2))
            .join("")
        );
        const decoded = JSON.parse(jsonPayload);
        if (decoded?.uid) setCurrentUserId(decoded.uid);
      } catch {
        // ignore decode errors
      }
    }
  }
  return data;
}

export async function register(username, password, extra = {}) {
  const body = { username, password, ...extra };
  return request("/auth/register", {
    method: "POST",
    body,
    skipAuth: true,
  });
}

export function logout() {
  clearAuthToken();

  // Xóa refresh token
  if (typeof window !== "undefined") {
    localStorage.removeItem(AUTH_REFRESH_KEY);
  }

  // Xóa user info
  cachedUserId = null;
  if (typeof window !== "undefined") {
    localStorage.removeItem(USER_ID_STORAGE_KEY);
    localStorage.removeItem("user_role");
    localStorage.removeItem("user_name");
  }
}

// Products -------------------------------------------------------------

// export async function getProductsAll() {
//   return request("/products");
// }

export async function getProductsPaginated(
  page = 1,
  pageSize = 10,
  search = "",
  categoryId = null,
  supplierId = null,
  minPrice = null,
  maxPrice = null,
  sortBy = "",
  status = null,
  stockStatus = ""
) {
  const params = new URLSearchParams({
    page: page.toString(),
    pageSize: pageSize.toString(),
    ...(search && { search }),
    ...(categoryId && { categoryId: categoryId.toString() }),
    ...(supplierId && { supplierId: supplierId.toString() }),
    ...(minPrice && { minPrice: minPrice.toString() }),
    ...(maxPrice && { maxPrice: maxPrice.toString() }),
    ...(sortBy && { sortBy }),
    ...(status && { status: status.toString() }),
    ...(stockStatus && { stockStatus }),
  });
  return request(`/products/paginated?${params}`);
}


export async function getProductByBarcode(barcode) {
  return request(`/products/barcode/${encodeURIComponent(barcode)}`);
}

export const getPaginatedProducts = getProductsPaginated;

// Users -------------------------------------------------------------

export async function getUsersPaginated(page = 1, pageSize = 10, { role = "", status = "", search = "" } = {}) {
  const params = new URLSearchParams({ page, pageSize });
  if (role) params.set("role", role);
  if (status) params.set("isActive", status === "active" ? "true" : "false");
  if (search.trim()) params.set("search", search.trim());
  return request(`/users/paginated?${params}`);
}

export async function getRoles() {
  return request("/roles");
}

export async function getEmployees() { return request("/employees"); }
export async function createEmployee(payload) { return request("/employees", { method: "POST", body: payload }); }
export async function updateEmployee(id, payload) { return request(`/employees/${id}`, { method: "PUT", body: payload }); }
export async function deleteEmployee(id) { return request(`/employees/${id}`, { method: "DELETE" }); }

export async function getPermissions() {
  return request("/roles/permissions");
}

export async function updateRole(id, payload) {
  return request(`/roles/${id}`, { method: "PUT", body: payload });
}

export async function getUserById(id) {
  return request(`/users/${id}`);
}

export async function createUser(payload) {
  return request("/users", {
    method: "POST",
    body: payload,
  });
}

export async function updateUser(id, payload) {
  return request(`/users/${id}`, {
    method: "PUT",
    body: payload,
  });
}

export async function deleteUser(id) {
  return request(`/users/${id}`, {
    method: "DELETE",
  });
}

export async function updateUserStatus(id, isActive) {
  return request(`/users/${id}/status?isActive=${isActive}`, {
    method: "PATCH",
  });
}

// Profile -------------------------------------------------------------

export async function getMyProfile() {
  return request("/me");
}

export async function updateMyProfile(payload) {
  return request("/me", {
    method: "PUT",
    body: payload,
  });
}

export async function changeMyPassword(payload) {
  return request("/me/change-password", {
    method: "PUT",
    body: payload,
  });
}

// export { BASE_URL, request, getCurrentUserId };
// export { BASE_URL, getCurrentUserId };
export {
  BASE_URL,
  getCurrentUserId,
  setCurrentUserId,
  getAuthToken,
  setAuthToken,
  clearAuthToken,
  isTokenExpired,
  onUnauthorized,
};
