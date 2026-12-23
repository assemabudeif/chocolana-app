import { afterEach, describe, expect, it, vi } from "vitest";
import { EmailAuthProvider, reauthenticateWithCredential, updatePassword, type User } from "firebase/auth";
import {
  AccountApiError,
  MALLAWI_CITY_EN,
  createAddress,
  fetchDeletionRequest,
  formatCountForLang,
  mapAccountApiErrorCode,
  mapFirebaseAuthError,
  normalizeEgyptPhone,
  patchProfile,
  reauthenticateAndChangePassword,
  submitDeletionRequest,
  validateAddressDraft,
  validateChangePassword,
  validateDisplayName,
  validateEmail,
  validatePassword,
  validatePhone,
} from "@/lib/account-client";

vi.mock("firebase/auth", async () => {
  const actual = await vi.importActual<typeof import("firebase/auth")>("firebase/auth");
  return {
    ...actual,
    EmailAuthProvider: { credential: vi.fn((email: string, pass: string) => ({ providerId: "password", email, pass })) },
    reauthenticateWithCredential: vi.fn(),
    updatePassword: vi.fn(),
  };
});

describe("account-client validation and error mapping", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("validates email, 8-char password, displayName, and Egypt 010/011/012/015 numbers", () => {
    expect(validateEmail("")).toBe("REQUIRED");
    expect(validateEmail("not-an-email")).toBe("INVALID_EMAIL");
    expect(validateEmail("customer@chocolana.app")).toBeNull();

    expect(validatePassword("", true)).toBe("REQUIRED");
    expect(validatePassword("1234567", true)).toBe("PASSWORD_TOO_SHORT");
    expect(validatePassword("12345678", true)).toBeNull();

    expect(validateDisplayName("   ")).toBe("REQUIRED");
    expect(validateDisplayName("Assem")).toBeNull();

    expect(normalizeEgyptPhone("+20 101 234 5678")).toBe("01012345678");
    expect(validatePhone("", true)).toBe("REQUIRED");
    expect(validatePhone("", false)).toBeNull();
    expect(validatePhone("01912345678", false)).toBe("INVALID_PHONE");
    expect(validatePhone("+201012345678", true)).toBeNull();
    expect(validatePhone("01512345678", true)).toBeNull();
  });

  it("validates Mallawi address drafts with #315 field lengths", () => {
    expect(validateAddressDraft({ label: "", area: "", street: "", notes: "", isDefault: false })).toEqual({
      label: "REQUIRED",
      area: "REQUIRED",
      street: "REQUIRED",
    });
    expect(
      validateAddressDraft({
        label: "Home",
        area: "Al-Gomhoria",
        street: "12 Nile St",
        notes: "",
        isDefault: true,
      }),
    ).toEqual({});
  });

  it("maps Firebase auth and API error codes cleanly", () => {
    expect(mapFirebaseAuthError({ code: "auth/user-not-found" })).toBe("INVALID_CREDENTIALS");
    expect(mapFirebaseAuthError({ code: "auth/wrong-password" })).toBe("INVALID_CREDENTIALS");
    expect(mapFirebaseAuthError({ code: "auth/email-already-in-use" })).toBe("EMAIL_IN_USE");
    expect(mapFirebaseAuthError({ code: "auth/weak-password" })).toBe("WEAK_PASSWORD");
    expect(mapFirebaseAuthError({ code: "auth/too-many-requests" })).toBe("TOO_MANY_REQUESTS");
    expect(mapFirebaseAuthError(new Error("unknown"))).toBe("GENERIC_AUTH");

    expect(mapAccountApiErrorCode("UNAUTHORIZED")).toBe("UNAUTHORIZED");
    expect(mapAccountApiErrorCode("VALIDATION")).toBe("VALIDATION");
    expect(mapAccountApiErrorCode("ADDRESS_NOT_FOUND")).toBe("ADDRESS_NOT_FOUND");
    expect(mapAccountApiErrorCode("DELIVERY_CITY_NOT_SUPPORTED")).toBe("OUTSIDE_SERVICE_AREA");
  });

  it("sends only displayName and normalized phone (or null) on PATCH /api/account/profile and retries once on 401", async () => {
    const getIdToken = vi.fn(async (force?: boolean) => (force ? "fresh-token" : "stale-token"));
    const fakeUser = { getIdToken } as unknown as User;

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { code: "UNAUTHORIZED", message: "Expired" } }), { status: 401 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            profile: { uid: "u1", email: "u@example.com", displayName: "Nour", phone: "01012345678", emailVerified: true },
          }),
          { status: 200 },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    const profile = await patchProfile(fakeUser, { displayName: " Nour ", phone: "+201012345678" });
    expect(profile.displayName).toBe("Nour");
    expect(getIdToken).toHaveBeenNthCalledWith(1, false);
    expect(getIdToken).toHaveBeenNthCalledWith(2, true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [, secondInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(JSON.parse(String(secondInit.body))).toEqual({ displayName: "Nour", phone: "01012345678" });
    expect(secondInit.headers).toMatchObject({ Authorization: "Bearer fresh-token" });
  });

  it("enforces Mallawi city on POST /api/account/addresses and throws AccountApiError on failure", async () => {
    const fakeUser = { getIdToken: vi.fn(async () => "token-1") } as unknown as User;
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { code: "ADDRESS_LIMIT", message: "Max 10 addresses" } }), { status: 400 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      createAddress(fakeUser, { label: "Work", area: "Center", street: "10 Main", notes: "", isDefault: false }),
    ).rejects.toBeInstanceOf(AccountApiError);

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toMatchObject({ city: MALLAWI_CITY_EN });
  });

  it("validates change-password inputs and rejects same-as-old or mismatched passwords", () => {
    expect(validateChangePassword("", "1234567", "different")).toEqual({
      current: "REQUIRED",
      next: "PASSWORD_TOO_SHORT",
    });
    expect(validateChangePassword("OldPass123", "OldPass123", "OldPass123")).toEqual({
      next: "SAME_AS_OLD_PASSWORD",
    });
    expect(validateChangePassword("OldPass123", "NewPass123", "Mismatch123")).toEqual({
      confirm: "PASSWORDS_MISMATCH",
    });
    expect(validateChangePassword("OldPass123", "NewPass123", "NewPass123")).toEqual({});
  });

  it("reauthenticates with current password before calling updatePassword and stops on wrong current password", async () => {
    const fakeUser = { email: "cust@chocolana.app" } as unknown as User;
    vi.mocked(reauthenticateWithCredential).mockRejectedValueOnce({ code: "auth/wrong-password" });

    await expect(reauthenticateAndChangePassword(fakeUser, "WrongPass", "NewPass123")).rejects.toMatchObject({
      code: "auth/wrong-password",
    });
    expect(updatePassword).not.toHaveBeenCalled();

    vi.mocked(reauthenticateWithCredential).mockResolvedValueOnce({} as never);
    vi.mocked(updatePassword).mockResolvedValueOnce(undefined);
    await reauthenticateAndChangePassword(fakeUser, "OldPass123", "NewPass123");
    expect(EmailAuthProvider.credential).toHaveBeenCalledWith("cust@chocolana.app", "OldPass123");
    expect(reauthenticateWithCredential).toHaveBeenCalledTimes(2);
    expect(updatePassword).toHaveBeenCalledWith(fakeUser, "NewPass123");
  });

  it("sends empty {} on POST deletion-request and fetches current deletion status via GET", async () => {
    const fakeUser = { getIdToken: vi.fn(async () => "token-del") } as unknown as User;
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ deletionRequest: { status: "pending", requestedAt: "2026-12-23T11:50:00Z" } }), {
          status: 201,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ deletionRequest: { status: "pending", requestedAt: "2026-12-23T11:50:00Z" } }), {
          status: 200,
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const posted = await submitDeletionRequest(fakeUser);
    expect(posted.deletionRequest?.status).toBe("pending");
    const [, postInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(postInit.method).toBe("POST");
    expect(JSON.parse(String(postInit.body))).toEqual({});

    const fetched = await fetchDeletionRequest(fakeUser);
    expect(fetched?.status).toBe("pending");
    const [getUrl, getInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(getUrl).toBe("/api/account/deletion-request");
    expect(getInit.method).toBe("GET");
  });

  it("formats numeric counters using Arabic-Indic numerals in ar and ASCII digits in en", () => {
    expect(formatCountForLang(0, "ar")).toBe("٠");
    expect(formatCountForLang(2, "ar")).toBe("٢");
    expect(formatCountForLang(10, "ar")).toBe("١٠");
    expect(formatCountForLang(0, "en")).toBe("0");
    expect(formatCountForLang(10, "en")).toBe("10");
  });
});
