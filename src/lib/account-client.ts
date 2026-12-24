import {
  EmailAuthProvider,
  reauthenticateWithCredential,
  updatePassword,
  type User,
} from "firebase/auth";
import type { Fulfillment, OrderLine, OrderStatus } from "./types";
export { formatCountForLang } from "./format";

export interface CustomerProfile {
  uid: string;
  email: string | null;
  displayName: string;
  phone: string | null;
  emailVerified: boolean;
}

export interface CustomerAddress {
  id: string;
  label: string;
  city: string;
  area: string;
  street: string;
  notes?: string;
  isDefault: boolean;
}

export interface DeletionRequest {
  status: "pending" | string;
  requestedAt?: string;
}

export interface DeletionRequestResponse {
  deletionRequest?: DeletionRequest;
  status?: string;
  requestedAt?: string;
}

export interface DeleteAddressResponse {
  deleted: boolean;
  defaultAddressId: string | null;
}

export interface AddressDraft {
  label: string;
  area: string;
  street: string;
  notes: string;
  isDefault: boolean;
}

export type AccountFieldError =
  | "REQUIRED"
  | "INVALID_EMAIL"
  | "PASSWORD_TOO_SHORT"
  | "PASSWORDS_MISMATCH"
  | "SAME_AS_OLD_PASSWORD"
  | "INVALID_PHONE"
  | "TOO_LONG";

export const MAX_ADDRESSES = 10;
export const MIN_PASSWORD_LENGTH = 8;
export const MALLAWI_CITY_EN = "Mallawi";
export const MALLAWI_CITY_AR = "ملوي";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EGYPT_MOBILE_RE = /^01[0125]\d{8}$/;

export class AccountApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export function normalizeEgyptPhone(raw: string): string | null {
  const compact = raw.trim().replace(/[\s()-]/g, "");
  if (!compact) return null;
  if (compact.startsWith("+20")) return "0" + compact.slice(3);
  if (compact.startsWith("0020")) return "0" + compact.slice(4);
  if (compact.startsWith("20") && compact.length === 12) return "0" + compact.slice(2);
  return compact;
}

export function validateEmail(email: string): AccountFieldError | null {
  const trimmed = email.trim();
  if (!trimmed) return "REQUIRED";
  if (trimmed.length > 200 || !EMAIL_RE.test(trimmed)) return "INVALID_EMAIL";
  return null;
}

export function validatePassword(password: string, enforceMinLength: boolean): AccountFieldError | null {
  if (!password) return "REQUIRED";
  if (enforceMinLength && password.length < MIN_PASSWORD_LENGTH) return "PASSWORD_TOO_SHORT";
  return null;
}

export function validateChangePassword(
  currentPassword: string,
  newPassword: string,
  confirmNewPassword: string,
): Partial<Record<"current" | "next" | "confirm", AccountFieldError>> {
  const errors: Partial<Record<"current" | "next" | "confirm", AccountFieldError>> = {};
  const currentErr = validatePassword(currentPassword, false);
  const nextErr = validatePassword(newPassword, true);
  if (currentErr) errors.current = currentErr;
  if (nextErr) errors.next = nextErr;
  else if (currentPassword && newPassword === currentPassword) errors.next = "SAME_AS_OLD_PASSWORD";
  if (!errors.next && confirmNewPassword !== newPassword) errors.confirm = "PASSWORDS_MISMATCH";
  return errors;
}

export async function reauthenticateAndChangePassword(
  user: User,
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  if (!user.email) {
    throw Object.assign(new Error("Missing user email"), { code: "auth/user-not-found" });
  }
  const credential = EmailAuthProvider.credential(user.email, currentPassword);
  await reauthenticateWithCredential(user, credential);
  await updatePassword(user, newPassword);
}

export function validateDisplayName(name: string): AccountFieldError | null {
  const trimmed = name.trim();
  if (!trimmed) return "REQUIRED";
  if (trimmed.length > 80) return "TOO_LONG";
  return null;
}

export function validatePhone(phone: string, required = false): AccountFieldError | null {
  const normalized = normalizeEgyptPhone(phone);
  if (!normalized) return required ? "REQUIRED" : null;
  if (!EGYPT_MOBILE_RE.test(normalized)) return "INVALID_PHONE";
  return null;
}

export function validateAddressDraft(
  draft: AddressDraft,
): Partial<Record<"label" | "area" | "street" | "notes", AccountFieldError>> {
  const errors: Partial<Record<"label" | "area" | "street" | "notes", AccountFieldError>> = {};
  const label = draft.label.trim();
  const area = draft.area.trim();
  const street = draft.street.trim();
  const notes = draft.notes.trim();

  if (!label) errors.label = "REQUIRED";
  else if (label.length > 40) errors.label = "TOO_LONG";

  if (!area) errors.area = "REQUIRED";
  else if (area.length > 80) errors.area = "TOO_LONG";

  if (!street) errors.street = "REQUIRED";
  else if (street.length > 160) errors.street = "TOO_LONG";

  if (notes.length > 300) errors.notes = "TOO_LONG";
  return errors;
}

export type AuthErrorKey =
  | "INVALID_CREDENTIALS"
  | "EMAIL_IN_USE"
  | "WEAK_PASSWORD"
  | "INVALID_EMAIL"
  | "TOO_MANY_REQUESTS"
  | "NETWORK"
  | "RECENT_LOGIN_REQUIRED"
  | "AUTH_CONFIG"
  | "GENERIC_AUTH";

export function mapFirebaseAuthError(error: unknown): AuthErrorKey {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code?: unknown }).code ?? "")
      : "";
  switch (code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "INVALID_CREDENTIALS";
    case "auth/email-already-in-use":
      return "EMAIL_IN_USE";
    case "auth/weak-password":
      return "WEAK_PASSWORD";
    case "auth/invalid-email":
      return "INVALID_EMAIL";
    case "auth/too-many-requests":
      return "TOO_MANY_REQUESTS";
    case "auth/network-request-failed":
      return "NETWORK";
    case "auth/requires-recent-login":
      return "RECENT_LOGIN_REQUIRED";
    case "auth/invalid-api-key":
    case "auth/configuration-not-found":
      return "AUTH_CONFIG";
    default:
      return "GENERIC_AUTH";
  }
}

export type ApiErrorKey =
  | "UNAUTHORIZED"
  | "VALIDATION"
  | "ADDRESS_NOT_FOUND"
  | "ADDRESS_LIMIT"
  | "OUTSIDE_SERVICE_AREA"
  | "DEFAULT_ADDRESS_REQUIRED"
  | "SERVER";

export function mapAccountApiErrorCode(code: string): ApiErrorKey {
  switch (code) {
    case "UNAUTHORIZED":
    case "UNAUTHENTICATED":
      return "UNAUTHORIZED";
    case "VALIDATION":
    case "VALIDATION_ERROR":
      return "VALIDATION";
    case "ADDRESS_NOT_FOUND":
      return "ADDRESS_NOT_FOUND";
    case "ADDRESS_LIMIT":
    case "MAX_ADDRESSES_REACHED":
      return "ADDRESS_LIMIT";
    case "DELIVERY_CITY_NOT_SUPPORTED":
    case "OUTSIDE_SERVICE_AREA":
      return "OUTSIDE_SERVICE_AREA";
    case "DEFAULT_ADDRESS_REQUIRED":
      return "DEFAULT_ADDRESS_REQUIRED";
    default:
      return "SERVER";
  }
}

export async function accountApi<T>(
  user: User,
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  const method = options.method ?? "GET";
  const send = async (forceRefresh: boolean) => {
    const token = await user.getIdToken(forceRefresh);
    return fetch(`/api/account/${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      cache: "no-store",
    });
  };

  let response = await send(false);
  if (response.status === 401) {
    response = await send(true);
  }

  const data = (await response.json().catch(() => ({}))) as {
    error?: { code?: string; message?: string };
  };

  if (!response.ok) {
    throw new AccountApiError(
      response.status,
      data.error?.code ?? "INTERNAL",
      data.error?.message ?? `Request failed (${response.status})`,
    );
  }
  return data as T;
}

export async function fetchProfile(user: User): Promise<CustomerProfile> {
  const data = await accountApi<{ profile: CustomerProfile }>(user, "profile");
  return data.profile;
}

export async function patchProfile(
  user: User,
  patch: { displayName?: string; phone?: string | null },
): Promise<CustomerProfile> {
  const payload: { displayName?: string; phone?: string | null } = {};
  if (patch.displayName !== undefined) payload.displayName = patch.displayName.trim();
  if (patch.phone !== undefined) {
    payload.phone = patch.phone === null ? null : normalizeEgyptPhone(patch.phone);
  }
  const data = await accountApi<{ profile: CustomerProfile }>(user, "profile", {
    method: "PATCH",
    body: payload,
  });
  return data.profile;
}

export async function fetchAddresses(user: User): Promise<CustomerAddress[]> {
  const data = await accountApi<{ addresses: CustomerAddress[] }>(user, "addresses");
  return data.addresses ?? [];
}

export async function createAddress(
  user: User,
  draft: AddressDraft,
): Promise<{ address?: CustomerAddress; addresses?: CustomerAddress[] }> {
  return accountApi<{ address?: CustomerAddress; addresses?: CustomerAddress[] }>(user, "addresses", {
    method: "POST",
    body: {
      label: draft.label.trim(),
      city: MALLAWI_CITY_EN,
      area: draft.area.trim(),
      street: draft.street.trim(),
      ...(draft.notes.trim() ? { notes: draft.notes.trim() } : {}),
      isDefault: draft.isDefault,
    },
  });
}

export async function updateAddress(
  user: User,
  id: string,
  patch: Partial<{ label: string; area: string; street: string; notes: string; isDefault: boolean }>,
): Promise<{ address?: CustomerAddress; addresses?: CustomerAddress[] }> {
  const body: Record<string, unknown> = {};
  if (patch.label !== undefined) body.label = patch.label.trim();
  if (patch.area !== undefined) body.area = patch.area.trim();
  if (patch.street !== undefined) body.street = patch.street.trim();
  if (patch.notes !== undefined) body.notes = patch.notes.trim();
  if (patch.isDefault !== undefined) body.isDefault = patch.isDefault;
  return accountApi<{ address?: CustomerAddress; addresses?: CustomerAddress[] }>(
    user,
    `addresses/${encodeURIComponent(id)}`,
    { method: "PATCH", body },
  );
}

export async function removeAddress(user: User, id: string): Promise<DeleteAddressResponse> {
  return accountApi<DeleteAddressResponse>(user, `addresses/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export interface CustomerOrderSummary {
  id: string;
  orderNumber: string;
  status: OrderStatus | string;
  fulfillment: Fulfillment | string;
  paymentMethod: "cod" | string;
  itemCount: number;
  subtotalPiasters: number;
  deliveryFeePiasters: number;
  totalPiasters: number;
  currency: "EGP" | string;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerOrderDetail extends CustomerOrderSummary {
  items: OrderLine[];
  address: { city: string; area: string; street: string; notes?: string } | null;
  giftMessage?: string | null;
}

export interface FavoriteRecord {
  productId: string;
  addedAt: string;
  available: boolean;
}

export interface FavoritesListResponse {
  favorites: FavoriteRecord[];
  limit: number;
}

export interface MergeFavoritesResponse extends FavoritesListResponse {
  added: number;
  skipped: number;
}

export async function fetchAccountOrders(
  user: User,
  options: { limit?: number; cursor?: string | null } = {},
): Promise<{ orders: CustomerOrderSummary[]; nextCursor: string | null }> {
  const params = new URLSearchParams();
  if (options.limit !== undefined) params.set("limit", String(options.limit));
  if (options.cursor) params.set("cursor", options.cursor);
  const qs = params.toString();
  return accountApi<{ orders: CustomerOrderSummary[]; nextCursor: string | null }>(
    user,
    `orders${qs ? `?${qs}` : ""}`,
  );
}

export async function fetchAccountOrderDetail(user: User, orderId: string): Promise<CustomerOrderDetail> {
  const data = await accountApi<{ order: CustomerOrderDetail }>(user, `orders/${encodeURIComponent(orderId)}`);
  return data.order;
}

export async function fetchAccountFavorites(user: User): Promise<FavoritesListResponse> {
  return accountApi<FavoritesListResponse>(user, "favorites");
}

export async function putAccountFavorite(
  user: User,
  productId: string,
): Promise<{ favorite: FavoriteRecord; created: boolean }> {
  return accountApi<{ favorite: FavoriteRecord; created: boolean }>(
    user,
    `favorites/${encodeURIComponent(productId)}`,
    { method: "PUT" },
  );
}

export async function deleteAccountFavorite(user: User, productId: string): Promise<{ deleted: boolean }> {
  return accountApi<{ deleted: boolean }>(user, `favorites/${encodeURIComponent(productId)}`, { method: "DELETE" });
}

export async function mergeAccountFavorites(user: User, productIds: string[]): Promise<MergeFavoritesResponse> {
  const unique = Array.from(new Set(productIds.filter((id) => typeof id === "string" && id.trim().length > 0))).slice(0, 100);
  return accountApi<MergeFavoritesResponse>(user, "favorites/merge", {
    method: "POST",
    body: { productIds: unique },
  });
}

export async function fetchDeletionRequest(user: User): Promise<DeletionRequest | null> {
  const data = await accountApi<{ deletionRequest: DeletionRequest | null }>(user, "deletion-request");
  return data.deletionRequest ?? null;
}

export async function submitDeletionRequest(user: User): Promise<DeletionRequestResponse> {
  return accountApi<DeletionRequestResponse>(user, "deletion-request", {
    method: "POST",
    body: {},
  });
}
