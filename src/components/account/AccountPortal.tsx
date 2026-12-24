"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  type User,
} from "firebase/auth";
import { clientAuth } from "@/lib/firebase-client";
import {
  AccountApiError,
  MALLAWI_CITY_AR,
  MALLAWI_CITY_EN,
  MAX_ADDRESSES,
  MIN_PASSWORD_LENGTH,
  createAddress,
  fetchAddresses,
  fetchDeletionRequest,
  fetchProfile,
  formatCountForLang,
  mapAccountApiErrorCode,
  mapFirebaseAuthError,
  patchProfile,
  reauthenticateAndChangePassword,
  removeAddress,
  submitDeletionRequest,
  updateAddress,
  validateAddressDraft,
  validateChangePassword,
  validateDisplayName,
  validateEmail,
  validatePassword,
  validatePhone,
  type AccountFieldError,
  type AddressDraft,
  type ApiErrorKey,
  type AuthErrorKey,
  type CustomerAddress,
  type CustomerProfile,
  type DeletionRequestResponse,
} from "@/lib/account-client";
import SiteFooter from "@/components/shared/SiteFooter";
import SiteHeader from "@/components/shared/SiteHeader";
import { precheckAuthRateLimit } from "@/lib/auth-rate-limit-client";
import {
  DEFAULT_FEATURE_FLAGS,
  normalizeFeatureFlags,
  type FeatureFlags,
} from "@/lib/feature-flags-shared";
import { applyLocalizedDocumentTitle, formatLocalizedDocumentTitle, writeStoredLang } from "@/lib/store-client-state";
import {
  resolveAccountFulfillmentCopy,
  type FulfillmentCopyStatus,
  type StoreFulfillmentSettings,
} from "@/lib/store-fulfillment";
import styles from "./Account.module.css";

type Lang = "ar" | "en";
type AuthMode = "login" | "register" | "forgot";

const EMPTY_ADDRESS_DRAFT: AddressDraft = {
  label: "",
  area: "",
  street: "",
  notes: "",
  isDefault: false,
};

const copy = {
  ar: {
    brand: "شيكولانا",
    tagline: "قصر السعادة",
    home: "الرئيسية",
    shop: "المتجر",
    account: "حسابي",
    language: "English",
    eyebrow: "حساب العميل",
    guestTitle: "سجّل الدخول أو اعمل حسابك",
    guestSubtitle: "احفظ بياناتك وعناوينك في ملوي. إنشاء حساب مش شرط للطلب.",
    signedInTitle: "حسابي",
    signedInSubtitle: "بياناتك وعناوينك في مكان واحد.",
    backToShop: "شوف المنتجات",
    guestNoteHeading: "متجر شيكولانا في ملوي",
    guestBullets: [
      "تقدر تطلب كزائر من غير تسجيل دخول لما الطلبات تكون متاحة.",
      "تسجيل الدخول واستعادة كلمة السر بحساب محمي بكلمة سر.",
    ],
    tabLogin: "تسجيل الدخول",
    tabRegister: "اعمل حسابك",
    forgotHeading: "نسيت كلمة السر",
    forgotHint: "اكتب إيميلك وهنبعتلك لينك تعيّن بيه كلمة سر جديدة.",
    backToLogin: "عندك حساب؟ سجّل الدخول",
    forgotLink: "نسيت كلمة السر؟",
    sendReset: "ابعت اللينك",
    sending: "لحظة…",
    saving: "بنحفظ…",
    resetSent: "لو الإيميل ده مسجل عندنا، اللينك في السكة. بص على صندوق الوارد والـSpam.",
    email: "الإيميل",
    password: "كلمة السر",
    confirmPassword: "تأكيد كلمة السر",
    passwordHint: "٨ حروف على الأقل.",
    displayName: "الاسم",
    phone: "رقم الموبايل",
    phoneHint: "١١ رقم، يبدأ ٠١٠ أو ٠١١ أو ٠١٢ أو ٠١٥.",
    phoneOptionalHint: "اختياري عند التسجيل — ١١ رقم، يبدأ ٠١٠ أو ٠١١ أو ٠١٢ أو ٠١٥.",
    showPass: "إظهار",
    hidePass: "إخفاء",
    loginBtn: "دخول",
    registerBtn: "اعمل الحساب",
    logoutBtn: "تسجيل الخروج",
    logoutError: "تعذر تسجيل الخروج. جرّب تاني.",
    loadingAccount: "لحظة…",
    loadAccountError: "حصلت مشكلة عندنا. جرّب تاني بعد شوية.",
    retry: "جرّب تاني",
    verifiedBadge: "إيميلك اتأكد ✅",
    unverifiedBadge: "أكّد إيميلك",
    verifyPromptPrefix: "أكّد البريد الإلكتروني ",
    verifyPromptSuffix: ". لو لم يصلك رابط التأكيد، اطلب إرساله مرة أخرى.",
    resendVerify: "ابعته تاني",
    refreshVerify: "أكّدت الإيميل — حدّث",
    verifyResent: "بعتناه تاني.",
    verifyRefreshedVerified: "إيميلك اتأكد ✅",
    verifyRefreshedPending: "لسه متأكدش. لو فتحت اللينك، اعمل تحديث للصفحة.",
    profileHeading: "بياناتي",
    profileSaved: "اتحفظ.",
    saveProfile: "احفظ",
    emailReadonlyHint: "الإيميل (مش بيتغير من هنا)",
    addressesHeading: "عناويني",
    addressesEmptyTitle: "لسه مفيش عناوين محفوظة",
    addAddressBtn: "ضيف عنوان",
    editAddressTitle: "عدّل العنوان",
    newAddressTitle: "عنوان جديد في ملوي",
    addressLabel: "اسم العنوان (البيت، الشغل)",
    addressCity: "المدينة",
    addressArea: "المنطقة",
    addressStreet: "الشارع والتفاصيل",
    addressNotes: "ملاحظات للمندوب (اختياري)",
    makeDefault: "العنوان الافتراضي",
    defaultLockedHint: "العنوان الافتراضي لا يمكن إلغاؤه مباشرة؛ عيّن عنوانًا آخر كافتراضي أولًا.",
    defaultBadge: "الافتراضي",
    setDefaultBtn: "تعيين كافتراضي",
    editBtn: "عدّل",
    deleteBtn: "احذف",
    confirmDeleteBtn: "تحذف العنوان ده؟ تأكيد",
    cancelBtn: "إلغاء",
    saveAddressBtn: "ضيف العنوان",
    updateAddressBtn: "احفظ",
    addressSaved: "العنوان اتحفظ.",
    addressDeleted: "العنوان اتحذف.",
    maxAddressesReached: "وصلت للحد الأقصى ١٠ عناوين. احذف واحد الأول.",
    changePasswordHeading: "تغيير كلمة السر",
    currentPassword: "كلمة السر الحالية",
    newPassword: "كلمة السر الجديدة",
    confirmNewPassword: "تأكيد كلمة السر الجديدة",
    changePasswordBtn: "غيّر كلمة السر",
    passwordChanged: "كلمة السر اتغيرت.",
    wrongCurrentPassword: "كلمة السر الحالية غلط.",
    deletionHeading: "طلب حذف الحساب",
    deletionExplain: "بنستقبل طلبك ونراجعه، والحذف مش فوري. حسابك وطلباتك هيفضلوا زي ما هم لحد ما ننفذ الطلب.",
    deletionAck: "فاهم إن ده طلب حذف بيتسجل للمراجعة، مش حذف فوري.",
    deletionBtn: "ابعت طلب الحذف",
    deletionSubmitted: "وصلنا طلبك. هنراجعه ونكلمك على إيميلك.",
    deletionOpen: "عندك طلب حذف مفتوح.",
    deletionAckRequired: "يرجى التأكيد قبل إرسال طلب الحذف.",
    fieldErrors: {
      REQUIRED: "هذا الحقل مطلوب.",
      INVALID_EMAIL: "الإيميل مش مظبوط.",
      PASSWORD_TOO_SHORT: "كلمة السر لازم تكون ٨ حروف على الأقل.",
      PASSWORDS_MISMATCH: "كلمتا السر غير متطابقتين.",
      SAME_AS_OLD_PASSWORD: "كلمة السر الجديدة زي القديمة. جرّب واحدة تانية.",
      INVALID_PHONE: "رقم الموبايل لازم يكون ١١ رقم ويبدأ ٠١٠ أو ٠١١ أو ٠١٢ أو ٠١٥.",
      TOO_LONG: "النص أطول من الحد المسموح.",
    } satisfies Record<AccountFieldError, string>,
    authErrors: {
      INVALID_CREDENTIALS: "الإيميل أو كلمة السر غلط.",
      EMAIL_IN_USE: "الإيميل ده معمول بيه حساب. سجّل الدخول.",
      WEAK_PASSWORD: "كلمة السر ضعيفة. جرّب واحدة أطول (٨ حروف على الأقل).",
      INVALID_EMAIL: "الإيميل مش مظبوط.",
      TOO_MANY_REQUESTS: "جرّبت كتير. استنى شوية وجرّب تاني.",
      NETWORK: "النت قطع. جرّب تاني.",
      RECENT_LOGIN_REQUIRED: "الجلسة انتهت. سجّل الدخول تاني.",
      AUTH_CONFIG: "تسجيل الدخول غير مهيأ في هذه البيئة.",
      GENERIC_AUTH: "حصلت مشكلة عندنا. جرّب تاني بعد شوية.",
    } satisfies Record<AuthErrorKey, string>,
    apiErrors: {
      UNAUTHORIZED: "الجلسة انتهت. سجّل الدخول تاني.",
      VALIDATION: "في حاجة في البيانات محتاجة تصحيح.",
      ADDRESS_NOT_FOUND: "العنوان ده مش موجود.",
      ADDRESS_LIMIT: "وصلت للحد الأقصى ١٠ عناوين. احذف واحد الأول.",
      OUTSIDE_SERVICE_AREA: "بنوصل في ملوي بس دلوقتي.",
      DEFAULT_ADDRESS_REQUIRED: "لازم يبقى فيه عنوان افتراضي. اختار واحد.",
      SERVER: "حصلت مشكلة عندنا. جرّب تاني بعد شوية.",
    } satisfies Record<ApiErrorKey, string>,
  },
  en: {
    brand: "Chocolana",
    tagline: "Palace of Happiness",
    home: "Home",
    shop: "Shop",
    account: "My account",
    language: "العربية",
    eyebrow: "Customer account",
    guestTitle: "Log in or create your account",
    guestSubtitle: "Save your details and Mallawi addresses. An account is not required to order.",
    signedInTitle: "My account",
    signedInSubtitle: "Your details and Mallawi addresses in one place.",
    backToShop: "Browse products",
    guestNoteHeading: "Shop with an account or as a guest",
    guestBullets: [
      "You can order as a guest without signing in when ordering is available.",
      "Sign-in and password recovery protected by your password.",
    ],
    tabLogin: "Log in",
    tabRegister: "Create account",
    forgotHeading: "Forgot your password",
    forgotHint: "Enter your email and we'll send you a link to set a new password.",
    backToLogin: "Already have an account? Log in",
    forgotLink: "Forgot your password?",
    sendReset: "Send the link",
    sending: "One moment…",
    saving: "Saving…",
    resetSent: "If that email is registered with us, the link is on its way. Check your inbox and spam folder.",
    email: "Email",
    password: "Password",
    confirmPassword: "Confirm password",
    passwordHint: "At least 8 characters.",
    displayName: "Name",
    phone: "Mobile number",
    phoneHint: "11 digits, starting 010, 011, 012 or 015.",
    phoneOptionalHint: "Optional at sign-up — 11 digits, starting 010, 011, 012 or 015.",
    showPass: "Show",
    hidePass: "Hide",
    loginBtn: "Log in",
    registerBtn: "Create account",
    logoutBtn: "Log out",
    logoutError: "Could not log out. Try again.",
    loadingAccount: "One moment…",
    loadAccountError: "Something went wrong on our side. Try again in a bit.",
    retry: "Try again",
    verifiedBadge: "Your email is confirmed",
    unverifiedBadge: "Confirm your email",
    verifyPromptPrefix: "Confirm your email address ",
    verifyPromptSuffix: ". If you did not receive a verification link, request another one.",
    resendVerify: "Send it again",
    refreshVerify: "I've confirmed — refresh",
    verifyResent: "Sent again.",
    verifyRefreshedVerified: "Your email is confirmed ✅",
    verifyRefreshedPending: "Not confirmed yet. If you opened the link, refresh the page.",
    profileHeading: "My details",
    profileSaved: "Saved.",
    saveProfile: "Save",
    emailReadonlyHint: "Email (read-only)",
    addressesHeading: "My addresses",
    addressesEmptyTitle: "No saved addresses yet",
    addAddressBtn: "Add an address",
    editAddressTitle: "Edit address",
    newAddressTitle: "New Mallawi address",
    addressLabel: "Label (Home, Work)",
    addressCity: "City",
    addressArea: "Area",
    addressStreet: "Street and details",
    addressNotes: "Notes for the courier (optional)",
    makeDefault: "Default address",
    defaultLockedHint: "You cannot unset the current default while other addresses exist; set another address as default first.",
    defaultBadge: "Default",
    setDefaultBtn: "Set default",
    editBtn: "Edit",
    deleteBtn: "Delete",
    confirmDeleteBtn: "Delete this address?",
    cancelBtn: "Cancel",
    saveAddressBtn: "Add address",
    updateAddressBtn: "Save",
    addressSaved: "Address saved.",
    addressDeleted: "Address deleted.",
    maxAddressesReached: "You've reached 10 addresses. Delete one first.",
    changePasswordHeading: "Change password",
    currentPassword: "Current password",
    newPassword: "New password",
    confirmNewPassword: "Confirm new password",
    changePasswordBtn: "Change password",
    passwordChanged: "Password changed.",
    wrongCurrentPassword: "Your current password is wrong.",
    deletionHeading: "Request account deletion",
    deletionExplain: "We receive and review your request, and deletion is not instant. Your account and orders stay as they are until we carry it out.",
    deletionAck: "I understand this submits a deletion request for review, not an instant deletion.",
    deletionBtn: "Send deletion request",
    deletionSubmitted: "We've got your request. We'll review it and contact you by email.",
    deletionOpen: "You have an open deletion request.",
    deletionAckRequired: "Please confirm before sending your deletion request.",
    fieldErrors: {
      REQUIRED: "This field is required.",
      INVALID_EMAIL: "That email doesn't look right.",
      PASSWORD_TOO_SHORT: "Password must be at least 8 characters.",
      PASSWORDS_MISMATCH: "Passwords do not match.",
      SAME_AS_OLD_PASSWORD: "The new password matches the old one. Try another.",
      INVALID_PHONE: "Mobile number must be 11 digits starting 010, 011, 012 or 015.",
      TOO_LONG: "Text exceeds the allowed length.",
    } satisfies Record<AccountFieldError, string>,
    authErrors: {
      INVALID_CREDENTIALS: "Incorrect email or password.",
      EMAIL_IN_USE: "This email already has an account. Log in.",
      WEAK_PASSWORD: "That password is too weak. Try a longer one (at least 8 characters).",
      INVALID_EMAIL: "That email doesn't look right.",
      TOO_MANY_REQUESTS: "Too many attempts. Wait a moment and try again.",
      NETWORK: "Connection dropped. Try again.",
      RECENT_LOGIN_REQUIRED: "Your session ended. Please log in again.",
      AUTH_CONFIG: "Sign-in is not configured in this environment.",
      GENERIC_AUTH: "Something went wrong on our side. Try again in a bit.",
    } satisfies Record<AuthErrorKey, string>,
    apiErrors: {
      UNAUTHORIZED: "Your session ended. Please log in again.",
      VALIDATION: "Something in your details needs fixing.",
      ADDRESS_NOT_FOUND: "That address doesn't exist.",
      ADDRESS_LIMIT: "You've reached 10 addresses. Delete one first.",
      OUTSIDE_SERVICE_AREA: "We only deliver in Mallawi for now.",
      DEFAULT_ADDRESS_REQUIRED: "One address has to be the default. Pick one.",
      SERVER: "Something went wrong on our side. Try again in a bit.",
    } satisfies Record<ApiErrorKey, string>,
  },
} as const;

export default function AccountPortal() {
  const [lang, setLang] = useState<Lang>("ar");
  const [langReady, setLangReady] = useState(false);

  const [user, setUser] = useState<User | null>(null);
  const [authInitializing, setAuthInitializing] = useState(true);
  const [authConfigError, setAuthConfigError] = useState(false);
  const authEpoch = useRef(0);
  const profileRevision = useRef(0);
  const profileWriteUid = useRef<string | null>(null);
  const langRef = useRef<Lang>(lang);
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);

  // Auth forms state (never stored manually)
  const [authMode, setAuthMode] = useState<AuthMode>("login");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authConfirmPassword, setAuthConfirmPassword] = useState("");
  const [authName, setAuthName] = useState("");
  const [authPhone, setAuthPhone] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [authErrors, setAuthErrors] = useState<Record<string, AccountFieldError>>({});
  const [authBanner, setAuthBanner] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  // Signed-in account state
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [addresses, setAddresses] = useState<CustomerAddress[]>([]);

  // Verification actions
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyNotice, setVerifyNotice] = useState<{ kind: "error" | "success"; text: string } | null>(null);

  // Profile edit
  const [profileName, setProfileName] = useState("");
  const [profilePhone, setProfilePhone] = useState("");
  const [profileErrors, setProfileErrors] = useState<Record<string, AccountFieldError>>({});
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileStatus, setProfileStatus] = useState<{ kind: "error" | "success"; text: string } | null>(null);

  // Change password (reauthentication + updatePassword)
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [showChangePasswords, setShowChangePasswords] = useState(false);
  const [changePassErrors, setChangePassErrors] = useState<Record<string, AccountFieldError>>({});
  const [changePassBusy, setChangePassBusy] = useState(false);
  const [changePassStatus, setChangePassStatus] = useState<{ kind: "error" | "success"; text: string } | null>(null);

  // Addresses CRUD
  const [showAddressForm, setShowAddressForm] = useState(false);
  const [editingAddressId, setEditingAddressId] = useState<string | null>(null);
  const [addressDraft, setAddressDraft] = useState<AddressDraft>(EMPTY_ADDRESS_DRAFT);
  const [addressErrors, setAddressErrors] = useState<Record<string, AccountFieldError>>({});
  const [addressBusy, setAddressBusy] = useState(false);
  const [addressStatus, setAddressStatus] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Deletion request
  const [deletionAck, setDeletionAck] = useState(false);
  const [deletionBusy, setDeletionBusy] = useState(false);
  const [deletionResult, setDeletionResult] = useState<DeletionRequestResponse | null>(null);
  const [deletionError, setDeletionError] = useState<string | null>(null);
  const [storeSettings, setStoreSettings] = useState<StoreFulfillmentSettings | null>(null);
  const [storeSettingsStatus, setStoreSettingsStatus] = useState<FulfillmentCopyStatus>("loading");
  const [flags, setFlags] = useState<FeatureFlags>(DEFAULT_FEATURE_FLAGS);

  const t = copy[lang];

  const localizeApiError = useCallback((err: unknown) => {
    const messages = copy[langRef.current];
    if (err instanceof AccountApiError) {
      return messages.apiErrors[mapAccountApiErrorCode(err.code)];
    }
    return messages.loadAccountError;
  }, []);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("chocolana-language");
      if (saved === "ar" || saved === "en") setLang(saved);
    } catch {
      /* storage unavailable */
    }
    setLangReady(true);

    let active = true;
    fetch("/api/settings", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error("settings fetch failed");
        const data = (await res.json()) as { settings?: StoreFulfillmentSettings; flags?: Partial<FeatureFlags> };
        if (!active) return;
        setFlags(normalizeFeatureFlags(data.flags));
        if (data.settings) {
          setStoreSettings(data.settings);
          setStoreSettingsStatus("ready");
        } else {
          setStoreSettingsStatus("error");
        }
      })
      .catch(() => {
        if (active) setStoreSettingsStatus("error");
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    langRef.current = lang;
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    const stopTitleSync = applyLocalizedDocumentTitle(formatLocalizedDocumentTitle("account", lang));
    if (langReady) {
      writeStoredLang(lang);
    }
    return stopTitleSync;
  }, [lang, langReady]);

  const resetSignedInState = useCallback(() => {
    profileWriteUid.current = null;
    setLogoutBusy(false);
    setLogoutError(null);
    setProfile(null);
    setAddresses([]);
    setDataError(null);
    setDataLoading(false);
    setVerifyBusy(false);
    setVerifyNotice(null);
    setProfileName("");
    setProfilePhone("");
    setProfileErrors({});
    setProfileBusy(false);
    setProfileStatus(null);
    setCurrentPassword("");
    setNewPassword("");
    setConfirmNewPassword("");
    setShowChangePasswords(false);
    setChangePassErrors({});
    setChangePassBusy(false);
    setChangePassStatus(null);
    setShowAddressForm(false);
    setEditingAddressId(null);
    setAddressDraft(EMPTY_ADDRESS_DRAFT);
    setAddressErrors({});
    setAddressBusy(false);
    setAddressStatus(null);
    setConfirmDeleteId(null);
    setDeletionAck(false);
    setDeletionBusy(false);
    setDeletionResult(null);
    setDeletionError(null);
  }, []);

  const loadAccountData = useCallback(
    async (currentUser: User, epoch: number) => {
      setDataLoading(true);
      setDataError(null);
      const revAtStart = profileRevision.current;
      try {
        const [loadedProfile, loadedAddresses, loadedDeletion] = await Promise.all([
          fetchProfile(currentUser),
          fetchAddresses(currentUser),
          fetchDeletionRequest(currentUser).catch((err) => {
            if (err instanceof AccountApiError && err.status === 404) return null;
            throw err;
          }),
        ]);
        if (epoch !== authEpoch.current) return;
        if (revAtStart === profileRevision.current) {
          setProfile(loadedProfile);
          setProfileName(loadedProfile.displayName || currentUser.displayName || "");
          setProfilePhone(loadedProfile.phone ?? "");
        }
        setAddresses(loadedAddresses);
        setDeletionResult(loadedDeletion ? { deletionRequest: loadedDeletion } : null);
      } catch (err) {
        if (epoch !== authEpoch.current) return;
        setDataError(localizeApiError(err));
      } finally {
        if (epoch === authEpoch.current) setDataLoading(false);
      }
    },
    [localizeApiError],
  );

  useEffect(() => {
    const epochCounter = authEpoch;
    let unsubscribe: (() => void) | undefined;
    try {
      const auth = clientAuth();
      unsubscribe = onAuthStateChanged(auth, (nextUser) => {
        const epoch = ++epochCounter.current;
        resetSignedInState();
        setAuthPassword("");
        setAuthConfirmPassword("");
        setUser(nextUser);
        setAuthInitializing(false);
        if (nextUser) {
          void loadAccountData(nextUser, epoch);
        }
      });
    } catch {
      setAuthConfigError(true);
      setAuthInitializing(false);
    }
    return () => {
      ++epochCounter.current;
      unsubscribe?.();
    };
  }, [loadAccountData, resetSignedInState]);

  function switchAuthMode(nextMode: AuthMode) {
    setAuthMode(nextMode);
    setAuthErrors({});
    setAuthBanner(null);
    setAuthPassword("");
    setAuthConfirmPassword("");
  }

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    if (authBusy) return;
    const errors: Record<string, AccountFieldError> = {};
    const emailErr = validateEmail(authEmail);
    const passErr = validatePassword(authPassword, false);
    if (emailErr) errors.email = emailErr;
    if (passErr) errors.password = passErr;
    setAuthErrors(errors);
    setAuthBanner(null);
    if (Object.keys(errors).length) return;

    setAuthBusy(true);
    try {
      const rl = await precheckAuthRateLimit("account_login", authEmail.trim());
      if (!rl.ok) {
        setAuthBanner({ kind: "error", text: rl.message });
        return;
      }
      const auth = clientAuth();
      auth.languageCode = lang;
      await signInWithEmailAndPassword(auth, authEmail.trim(), authPassword);
      setAuthPassword("");
    } catch (err) {
      setAuthBanner({ kind: "error", text: t.authErrors[mapFirebaseAuthError(err)] });
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleRegister(e: FormEvent) {
    e.preventDefault();
    if (authBusy) return;
    const errors: Record<string, AccountFieldError> = {};
    const nameErr = validateDisplayName(authName);
    const emailErr = validateEmail(authEmail);
    const phoneErr = validatePhone(authPhone, false);
    const passErr = validatePassword(authPassword, true);
    if (nameErr) errors.name = nameErr;
    if (emailErr) errors.email = emailErr;
    if (phoneErr) errors.phone = phoneErr;
    if (passErr) errors.password = passErr;
    if (!passErr && authConfirmPassword !== authPassword) {
      errors.confirmPassword = "PASSWORDS_MISMATCH";
    }
    setAuthErrors(errors);
    setAuthBanner(null);
    if (Object.keys(errors).length) return;

    setAuthBusy(true);
    try {
      const rl = await precheckAuthRateLimit("account_login", authEmail.trim());
      if (!rl.ok) {
        setAuthBanner({ kind: "error", text: rl.message });
        return;
      }
      const auth = clientAuth();
      auth.languageCode = lang;
      const cred = await createUserWithEmailAndPassword(auth, authEmail.trim(), authPassword);
      const registeredUid = cred.user.uid;
      await updateProfile(cred.user, { displayName: authName.trim() }).catch(() => undefined);
      try {
        await sendEmailVerification(cred.user);
      } catch {
        if (clientAuth().currentUser?.uid === registeredUid) {
          setVerifyNotice({ kind: "error", text: lang === "ar"
            ? "الحساب اتعمل، لكن تعذر إرسال رابط التأكيد. جرّب إرساله مرة أخرى."
            : "Your account was created, but the verification link could not be sent. Try sending it again." });
        }
      }
      const epochAtSync = authEpoch.current;
      const writeRev = ++profileRevision.current;
      profileWriteUid.current = registeredUid;
      try {
        if (clientAuth().currentUser?.uid === registeredUid) {
          const synced = await patchProfile(cred.user, {
            displayName: authName.trim(),
            ...(authPhone.trim() ? { phone: authPhone.trim() } : {}),
          });
          if (
            epochAtSync === authEpoch.current &&
            profileWriteUid.current === registeredUid &&
            writeRev === profileRevision.current
          ) {
            setProfile(synced);
            setProfileName(synced.displayName);
            setProfilePhone(synced.phone ?? "");
          }
        }
      } catch {
        /* initial sync errors surface via loadAccountData if persistent */
      }
      setAuthPassword("");
      setAuthConfirmPassword("");
    } catch (err) {
      setAuthBanner({ kind: "error", text: t.authErrors[mapFirebaseAuthError(err)] });
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleForgot(e: FormEvent) {
    e.preventDefault();
    if (authBusy) return;
    const errors: Record<string, AccountFieldError> = {};
    const emailErr = validateEmail(authEmail);
    if (emailErr) errors.email = emailErr;
    setAuthErrors(errors);
    setAuthBanner(null);
    if (Object.keys(errors).length) return;

    setAuthBusy(true);
    try {
      const rl = await precheckAuthRateLimit("account_login", authEmail.trim());
      if (!rl.ok) {
        setAuthBanner({ kind: "error", text: rl.message });
        return;
      }
      const auth = clientAuth();
      auth.languageCode = lang;
      await sendPasswordResetEmail(auth, authEmail.trim());
      setAuthBanner({ kind: "success", text: t.resetSent });
    } catch (err) {
      const key = mapFirebaseAuthError(err);
      if (key === "INVALID_CREDENTIALS" || key === "GENERIC_AUTH") {
        setAuthBanner({ kind: "success", text: t.resetSent });
      } else {
        setAuthBanner({ kind: "error", text: t.authErrors[key] });
      }
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleLogout() {
    if (logoutBusy) return;
    setLogoutBusy(true);
    setLogoutError(null);
    try {
      await signOut(clientAuth());
      ++authEpoch.current;
      resetSignedInState();
      setUser(null);
      setAuthBanner(null);
    } catch {
      setLogoutBusy(false);
      setLogoutError(copy[langRef.current].logoutError);
    }
  }

  async function handleResendVerify() {
    if (!user || verifyBusy) return;
    const epoch = authEpoch.current;
    setVerifyBusy(true);
    setVerifyNotice(null);
    try {
      const auth = clientAuth();
      auth.languageCode = lang;
      await sendEmailVerification(user);
      if (epoch !== authEpoch.current) return;
      setVerifyNotice({ kind: "success", text: t.verifyResent });
    } catch (err) {
      if (epoch !== authEpoch.current) return;
      setVerifyNotice({ kind: "error", text: t.authErrors[mapFirebaseAuthError(err)] });
    } finally {
      if (epoch === authEpoch.current) setVerifyBusy(false);
    }
  }

  async function handleRefreshVerify() {
    if (!user || verifyBusy) return;
    const epoch = authEpoch.current;
    setVerifyBusy(true);
    setVerifyNotice(null);
    try {
      await reload(user);
      await user.getIdToken(true);
      const fresh = await fetchProfile(user);
      if (epoch !== authEpoch.current) return;
      setProfile(fresh);
      if (fresh.emailVerified || user.emailVerified) {
        setVerifyNotice({ kind: "success", text: t.verifyRefreshedVerified });
      } else {
        setVerifyNotice({ kind: "error", text: t.verifyRefreshedPending });
      }
    } catch (err) {
      if (epoch !== authEpoch.current) return;
      setVerifyNotice({ kind: "error", text: localizeApiError(err) });
    } finally {
      if (epoch === authEpoch.current) setVerifyBusy(false);
    }
  }

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    if (!user || profileBusy) return;
    const errors: Record<string, AccountFieldError> = {};
    const nameErr = validateDisplayName(profileName);
    const phoneErr = validatePhone(profilePhone, false);
    if (nameErr) errors.displayName = nameErr;
    if (phoneErr) errors.phone = phoneErr;
    setProfileErrors(errors);
    setProfileStatus(null);
    if (Object.keys(errors).length) return;

    const epoch = authEpoch.current;
    ++profileRevision.current;
    setProfileBusy(true);
    try {
      const updated = await patchProfile(user, {
        displayName: profileName,
        phone: profilePhone.trim() ? profilePhone : null,
      });
      if (epoch !== authEpoch.current) return;
      setProfile(updated);
      setProfileName(updated.displayName);
      setProfilePhone(updated.phone ?? "");
      setProfileStatus({ kind: "success", text: t.profileSaved });
    } catch (err) {
      if (epoch !== authEpoch.current) return;
      setProfileStatus({ kind: "error", text: localizeApiError(err) });
    } finally {
      if (epoch === authEpoch.current) setProfileBusy(false);
    }
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    if (!user || changePassBusy) return;
    const errors = validateChangePassword(currentPassword, newPassword, confirmNewPassword);
    setChangePassErrors(errors as Record<string, AccountFieldError>);
    setChangePassStatus(null);
    if (Object.keys(errors).length) return;

    const epoch = authEpoch.current;
    setChangePassBusy(true);
    try {
      await reauthenticateAndChangePassword(user, currentPassword, newPassword);
      if (epoch !== authEpoch.current) return;
      setCurrentPassword("");
      setNewPassword("");
      setConfirmNewPassword("");
      setChangePassStatus({ kind: "success", text: t.passwordChanged });
    } catch (err) {
      if (epoch !== authEpoch.current) return;
      const key = mapFirebaseAuthError(err);
      setChangePassStatus({
        kind: "error",
        text: key === "INVALID_CREDENTIALS" ? t.wrongCurrentPassword : t.authErrors[key],
      });
    } finally {
      if (epoch === authEpoch.current) setChangePassBusy(false);
    }
  }

  function openNewAddressForm() {
    setEditingAddressId(null);
    setAddressDraft({ ...EMPTY_ADDRESS_DRAFT, isDefault: addresses.length === 0 });
    setAddressErrors({});
    setAddressStatus(null);
    setShowAddressForm(true);
  }

  function openEditAddressForm(addr: CustomerAddress) {
    setEditingAddressId(addr.id);
    setAddressDraft({
      label: addr.label,
      area: addr.area,
      street: addr.street,
      notes: addr.notes ?? "",
      isDefault: addr.isDefault,
    });
    setAddressErrors({});
    setAddressStatus(null);
    setShowAddressForm(true);
  }

  async function handleSaveAddress(e: FormEvent) {
    e.preventDefault();
    if (!user || addressBusy) return;
    const errors = validateAddressDraft(addressDraft);
    setAddressErrors(errors as Record<string, AccountFieldError>);
    setAddressStatus(null);
    if (Object.keys(errors).length) return;

    const epoch = authEpoch.current;
    setAddressBusy(true);
    try {
      if (editingAddressId) {
        await updateAddress(user, editingAddressId, {
          label: addressDraft.label,
          area: addressDraft.area,
          street: addressDraft.street,
          notes: addressDraft.notes,
          isDefault: addressDraft.isDefault,
        });
      } else {
        await createAddress(user, addressDraft);
      }
      const freshList = await fetchAddresses(user);
      if (epoch !== authEpoch.current) return;
      setAddresses(freshList);
      setShowAddressForm(false);
      setEditingAddressId(null);
      setAddressDraft(EMPTY_ADDRESS_DRAFT);
      setAddressStatus({ kind: "success", text: t.addressSaved });
    } catch (err) {
      if (epoch !== authEpoch.current) return;
      setAddressStatus({ kind: "error", text: localizeApiError(err) });
    } finally {
      if (epoch === authEpoch.current) setAddressBusy(false);
    }
  }

  async function handleSetDefaultAddress(addrId: string) {
    if (!user || addressBusy) return;
    const epoch = authEpoch.current;
    setAddressBusy(true);
    setAddressStatus(null);
    try {
      await updateAddress(user, addrId, { isDefault: true });
      const freshList = await fetchAddresses(user);
      if (epoch !== authEpoch.current) return;
      setAddresses(freshList);
      setAddressStatus({ kind: "success", text: t.addressSaved });
    } catch (err) {
      if (epoch !== authEpoch.current) return;
      setAddressStatus({ kind: "error", text: localizeApiError(err) });
    } finally {
      if (epoch === authEpoch.current) setAddressBusy(false);
    }
  }

  async function handleDeleteAddress(addrId: string) {
    if (!user || addressBusy) return;
    const epoch = authEpoch.current;
    setAddressBusy(true);
    setAddressStatus(null);
    try {
      await removeAddress(user, addrId);
      const freshList = await fetchAddresses(user);
      if (epoch !== authEpoch.current) return;
      setAddresses(freshList);
      setConfirmDeleteId(null);
      setAddressStatus({ kind: "success", text: t.addressDeleted });
    } catch (err) {
      if (epoch !== authEpoch.current) return;
      setAddressStatus({ kind: "error", text: localizeApiError(err) });
    } finally {
      if (epoch === authEpoch.current) setAddressBusy(false);
    }
  }

  async function handleDeletionSubmit(e: FormEvent) {
    e.preventDefault();
    if (!user || deletionBusy) return;
    setDeletionError(null);
    if (!deletionAck) {
      setDeletionError(t.deletionAckRequired);
      return;
    }
    const epoch = authEpoch.current;
    setDeletionBusy(true);
    try {
      const res = await submitDeletionRequest(user);
      if (epoch !== authEpoch.current) return;
      setDeletionResult(res);
    } catch (err) {
      if (epoch !== authEpoch.current) return;
      setDeletionError(localizeApiError(err));
    } finally {
      if (epoch === authEpoch.current) setDeletionBusy(false);
    }
  }

  const emailVerified = Boolean(profile?.emailVerified ?? user?.emailVerified);
  const accountFulfillmentCopy = resolveAccountFulfillmentCopy(lang, storeSettingsStatus, storeSettings);
  const guestBulletsList = [
    t.guestBullets[0],
    accountFulfillmentCopy.guestAddressBullet,
    t.guestBullets[1],
  ];
  const editingAddr = editingAddressId ? addresses.find((a) => a.id === editingAddressId) : undefined;
  const lockDefaultToggle = Boolean(editingAddr?.isDefault && addresses.length > 1);
  const deletionStatusValue = deletionResult?.deletionRequest?.status ?? deletionResult?.status;

  return (
    <div className={styles.page} dir={lang === "ar" ? "rtl" : "ltr"}>
      <SiteHeader
        lang={lang}
        currentRoute="account"
        settingsStatus={storeSettingsStatus}
        settings={storeSettings}
        flags={flags}
        onToggleLanguage={() => setLang(lang === "ar" ? "en" : "ar")}
      />

      <main className={`${styles.container} ${styles.main}`}>
        <section className={styles.heroStrip}>
          <div>
            <p className={styles.eyebrow}>{t.eyebrow}</p>
            <h1>
              {user ? (
                profile?.displayName ? (
                  <>
                    {t.signedInTitle} — <bdi>{profile.displayName}</bdi>
                  </>
                ) : (
                  t.signedInTitle
                )
              ) : (
                t.guestTitle
              )}
            </h1>
            <p className={styles.subtext}>{user ? t.signedInSubtitle : t.guestSubtitle}</p>
          </div>
          {user && (
            <button
              type="button"
              className={styles.secondary}
              disabled={logoutBusy}
              onClick={() => void handleLogout()}
            >
              {logoutBusy ? t.sending : t.logoutBtn}
            </button>
          )}
        </section>

        {logoutError && (
          <p className={styles.alert} role="alert" style={{ marginBottom: 18 }}>
            {logoutError}
          </p>
        )}

        {authConfigError && (
          <p className={styles.alert} role="alert" style={{ marginBottom: 18 }}>
            {t.authErrors.AUTH_CONFIG}
          </p>
        )}

        {authInitializing || storeSettingsStatus === "loading" ? (
          <div className={styles.card} role="status">
            <p>{t.loadingAccount}</p>
          </div>
        ) : !flags.customerAccounts ? (
          <section className={styles.card}>
            <p>{lang === "ar" ? "خدمة حسابات العملاء غير مفعلة حالياً." : "Customer accounts are not enabled right now."}</p>
          </section>
        ) : !user ? (
          <div className={styles.authShell}>
            <section className={styles.card}>
              {authMode !== "forgot" ? (
                <div className={styles.tabs} role="tablist" aria-label={t.account}>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={authMode === "login"}
                    className={styles.tabBtn}
                    onClick={() => switchAuthMode("login")}
                  >
                    {t.tabLogin}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={authMode === "register"}
                    className={styles.tabBtn}
                    onClick={() => switchAuthMode("register")}
                  >
                    {t.tabRegister}
                  </button>
                </div>
              ) : (
                <div className={styles.cardHeader}>
                  <h2>{t.forgotHeading}</h2>
                  <button
                    type="button"
                    className={styles.linkBtn}
                    onClick={() => switchAuthMode("login")}
                  >
                    {t.backToLogin}
                  </button>
                </div>
              )}

              {authBanner && (
                <p
                  className={authBanner.kind === "error" ? styles.alert : styles.successBox}
                  role={authBanner.kind === "error" ? "alert" : "status"}
                  style={{ marginBottom: 14 }}
                >
                  {authBanner.text}
                </p>
              )}

              {authMode === "login" && (
                <form className={styles.form} onSubmit={handleLogin} noValidate>
                  <div className={styles.field}>
                    <label htmlFor="login-email">{t.email}</label>
                    <input
                      id="login-email"
                      type="email"
                      autoComplete="email"
                      required
                      value={authEmail}
                      onChange={(e) => setAuthEmail(e.target.value)}
                      aria-invalid={Boolean(authErrors.email)}
                      aria-describedby={authErrors.email ? "login-email-err" : undefined}
                    />
                    {authErrors.email && (
                      <p id="login-email-err" className={styles.fieldError}>
                        {t.fieldErrors[authErrors.email]}
                      </p>
                    )}
                  </div>

                  <div className={styles.field}>
                    <label htmlFor="login-password">{t.password}</label>
                    <div className={styles.passwordWrap}>
                      <input
                        id="login-password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="current-password"
                        required
                        value={authPassword}
                        onChange={(e) => setAuthPassword(e.target.value)}
                        aria-invalid={Boolean(authErrors.password)}
                        aria-describedby={authErrors.password ? "login-pass-err" : undefined}
                      />
                      <button
                        type="button"
                        className={styles.togglePass}
                        onClick={() => setShowPassword((prev) => !prev)}
                      >
                        {showPassword ? t.hidePass : t.showPass}
                      </button>
                    </div>
                    {authErrors.password && (
                      <p id="login-pass-err" className={styles.fieldError}>
                        {t.fieldErrors[authErrors.password]}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    className={styles.linkBtn}
                    onClick={() => switchAuthMode("forgot")}
                  >
                    {t.forgotLink}
                  </button>

                  <button type="submit" className={styles.primary} disabled={authBusy}>
                    {authBusy ? t.sending : t.loginBtn}
                  </button>
                </form>
              )}

              {authMode === "register" && (
                <form className={styles.form} onSubmit={handleRegister} noValidate>
                  <div className={styles.field}>
                    <label htmlFor="reg-name">{t.displayName}</label>
                    <input
                      id="reg-name"
                      type="text"
                      autoComplete="name"
                      maxLength={80}
                      required
                      value={authName}
                      onChange={(e) => setAuthName(e.target.value)}
                      aria-invalid={Boolean(authErrors.name)}
                      aria-describedby={authErrors.name ? "reg-name-err" : undefined}
                    />
                    {authErrors.name && (
                      <p id="reg-name-err" className={styles.fieldError}>
                        {t.fieldErrors[authErrors.name]}
                      </p>
                    )}
                  </div>

                  <div className={styles.field}>
                    <label htmlFor="reg-email">{t.email}</label>
                    <input
                      id="reg-email"
                      type="email"
                      autoComplete="email"
                      required
                      value={authEmail}
                      onChange={(e) => setAuthEmail(e.target.value)}
                      aria-invalid={Boolean(authErrors.email)}
                      aria-describedby={authErrors.email ? "reg-email-err" : undefined}
                    />
                    {authErrors.email && (
                      <p id="reg-email-err" className={styles.fieldError}>
                        {t.fieldErrors[authErrors.email]}
                      </p>
                    )}
                  </div>

                  <div className={styles.field}>
                    <label htmlFor="reg-phone">{t.phone}</label>
                    <input
                      id="reg-phone"
                      type="tel"
                      dir="ltr"
                      autoComplete="tel"
                      maxLength={24}
                      value={authPhone}
                      onChange={(e) => setAuthPhone(e.target.value)}
                      aria-invalid={Boolean(authErrors.phone)}
                      aria-describedby={authErrors.phone ? "reg-phone-err" : "reg-phone-hint"}
                    />
                    <p id="reg-phone-hint" className={styles.hint}>
                      {t.phoneOptionalHint}
                    </p>
                    {authErrors.phone && (
                      <p id="reg-phone-err" className={styles.fieldError}>
                        {t.fieldErrors[authErrors.phone]}
                      </p>
                    )}
                  </div>

                  <div className={styles.field}>
                    <label htmlFor="reg-password">{t.password}</label>
                    <div className={styles.passwordWrap}>
                      <input
                        id="reg-password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="new-password"
                        minLength={MIN_PASSWORD_LENGTH}
                        required
                        value={authPassword}
                        onChange={(e) => setAuthPassword(e.target.value)}
                        aria-invalid={Boolean(authErrors.password)}
                        aria-describedby={authErrors.password ? "reg-pass-err" : "reg-pass-hint"}
                      />
                      <button
                        type="button"
                        className={styles.togglePass}
                        onClick={() => setShowPassword((prev) => !prev)}
                      >
                        {showPassword ? t.hidePass : t.showPass}
                      </button>
                    </div>
                    <p id="reg-pass-hint" className={styles.hint}>
                      {t.passwordHint}
                    </p>
                    {authErrors.password && (
                      <p id="reg-pass-err" className={styles.fieldError}>
                        {t.fieldErrors[authErrors.password]}
                      </p>
                    )}
                  </div>

                  <div className={styles.field}>
                    <label htmlFor="reg-confirm">{t.confirmPassword}</label>
                    <input
                      id="reg-confirm"
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      required
                      value={authConfirmPassword}
                      onChange={(e) => setAuthConfirmPassword(e.target.value)}
                      aria-invalid={Boolean(authErrors.confirmPassword)}
                      aria-describedby={authErrors.confirmPassword ? "reg-confirm-err" : undefined}
                    />
                    {authErrors.confirmPassword && (
                      <p id="reg-confirm-err" className={styles.fieldError}>
                        {t.fieldErrors[authErrors.confirmPassword]}
                      </p>
                    )}
                  </div>

                  <button type="submit" className={styles.primary} disabled={authBusy}>
                    {authBusy ? t.sending : t.registerBtn}
                  </button>
                </form>
              )}

              {authMode === "forgot" && (
                <form className={styles.form} onSubmit={handleForgot} noValidate>
                  <p className={styles.hint}>{t.forgotHint}</p>
                  <div className={styles.field}>
                    <label htmlFor="forgot-email">{t.email}</label>
                    <input
                      id="forgot-email"
                      type="email"
                      autoComplete="email"
                      required
                      value={authEmail}
                      onChange={(e) => setAuthEmail(e.target.value)}
                      aria-invalid={Boolean(authErrors.email)}
                      aria-describedby={authErrors.email ? "forgot-email-err" : undefined}
                    />
                    {authErrors.email && (
                      <p id="forgot-email-err" className={styles.fieldError}>
                        {t.fieldErrors[authErrors.email]}
                      </p>
                    )}
                  </div>
                  <button type="submit" className={styles.primary} disabled={authBusy}>
                    {authBusy ? t.sending : t.sendReset}
                  </button>
                </form>
              )}
            </section>

            <aside className={styles.asideCard}>
              <h2>{t.guestNoteHeading}</h2>
              <ul className={styles.asideList}>
                {guestBulletsList.map((item) => (
                  <li key={item}>
                    <span aria-hidden="true">◈</span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
              <div>
                <Link href="/#catalog" className={styles.secondary}>
                  {t.backToShop}
                </Link>
              </div>
            </aside>
          </div>
        ) : (
          <>
            {!emailVerified && (
              <div className={styles.warningBox} role="status">
                <div>
                  <span className={styles.badgeUnverified}>{t.unverifiedBadge}</span>
                  <p style={{ margin: "6px 0 0" }}>
                    {t.verifyPromptPrefix}
                    <strong dir="ltr">{profile?.email ?? user.email ?? ""}</strong>
                    {t.verifyPromptSuffix}
                  </p>
                </div>
                <div className={styles.rowActions}>
                  <button
                    type="button"
                    className={`${styles.secondary} ${styles.smallBtn}`}
                    disabled={verifyBusy}
                    onClick={() => void handleResendVerify()}
                  >
                    {t.resendVerify}
                  </button>
                  <button
                    type="button"
                    className={`${styles.primary} ${styles.smallBtn}`}
                    disabled={verifyBusy}
                    onClick={() => void handleRefreshVerify()}
                  >
                    {verifyBusy ? t.sending : t.refreshVerify}
                  </button>
                </div>
              </div>
            )}

            {verifyNotice && (
              <p
                className={verifyNotice.kind === "error" ? styles.alert : styles.successBox}
                role={verifyNotice.kind === "error" ? "alert" : "status"}
                style={{ marginBottom: 18 }}
              >
                {verifyNotice.text}
              </p>
            )}

            {dataError && (
              <div className={styles.alert} role="alert" style={{ marginBottom: 18 }}>
                <p style={{ margin: "0 0 10px" }}>{dataError}</p>
                <button
                  type="button"
                  className={`${styles.secondary} ${styles.smallBtn}`}
                  onClick={() => void loadAccountData(user, authEpoch.current)}
                >
                  {t.retry}
                </button>
              </div>
            )}

            {dataLoading && !profile ? (
              <div className={styles.card} role="status">
                <p>{t.loadingAccount}</p>
              </div>
            ) : (
              <div className={styles.dashboardGrid}>
                <div className={styles.stack}>
                  <section className={styles.card} aria-labelledby="profile-heading">
                    <div className={styles.cardHeader}>
                      <h2 id="profile-heading">{t.profileHeading}</h2>
                      {emailVerified && (
                        <span className={styles.badgeVerified}>{t.verifiedBadge}</span>
                      )}
                    </div>

                    {profileStatus && (
                      <p
                        className={profileStatus.kind === "error" ? styles.alert : styles.successBox}
                        role={profileStatus.kind === "error" ? "alert" : "status"}
                        style={{ marginBottom: 14 }}
                      >
                        {profileStatus.text}
                      </p>
                    )}

                    <form className={styles.form} onSubmit={handleSaveProfile} noValidate>
                      <div className={styles.field}>
                        <label htmlFor="prof-email">{t.emailReadonlyHint}</label>
                        <input
                          id="prof-email"
                          type="email"
                          dir="ltr"
                          value={profile?.email ?? user.email ?? ""}
                          readOnly
                        />
                      </div>

                      <div className={styles.field}>
                        <label htmlFor="prof-name">{t.displayName}</label>
                        <input
                          id="prof-name"
                          type="text"
                          maxLength={80}
                          required
                          value={profileName}
                          onChange={(e) => setProfileName(e.target.value)}
                          aria-invalid={Boolean(profileErrors.displayName)}
                          aria-describedby={profileErrors.displayName ? "prof-name-err" : undefined}
                        />
                        {profileErrors.displayName && (
                          <p id="prof-name-err" className={styles.fieldError}>
                            {t.fieldErrors[profileErrors.displayName]}
                          </p>
                        )}
                      </div>

                      <div className={styles.field}>
                        <label htmlFor="prof-phone">{t.phone}</label>
                        <input
                          id="prof-phone"
                          type="tel"
                          dir="ltr"
                          maxLength={24}
                          value={profilePhone}
                          onChange={(e) => setProfilePhone(e.target.value)}
                          aria-invalid={Boolean(profileErrors.phone)}
                          aria-describedby={profileErrors.phone ? "prof-phone-err" : "prof-phone-hint"}
                        />
                        <p id="prof-phone-hint" className={styles.hint}>
                          {t.phoneHint}
                        </p>
                        {profileErrors.phone && (
                          <p id="prof-phone-err" className={styles.fieldError}>
                            {t.fieldErrors[profileErrors.phone]}
                          </p>
                        )}
                      </div>

                      <button type="submit" className={styles.primary} disabled={profileBusy || dataLoading}>
                        {profileBusy ? t.saving : t.saveProfile}
                      </button>
                    </form>
                  </section>

                  <section className={styles.card} aria-labelledby="chg-pass-heading">
                    <div className={styles.cardHeader}>
                      <h2 id="chg-pass-heading">{t.changePasswordHeading}</h2>
                    </div>

                    {changePassStatus && (
                      <p
                        className={changePassStatus.kind === "error" ? styles.alert : styles.successBox}
                        role={changePassStatus.kind === "error" ? "alert" : "status"}
                        style={{ marginBottom: 14 }}
                      >
                        {changePassStatus.text}
                      </p>
                    )}

                    <form className={styles.form} onSubmit={handleChangePassword} noValidate>
                      <div className={styles.field}>
                        <label htmlFor="chg-current">{t.currentPassword}</label>
                        <div className={styles.passwordWrap}>
                          <input
                            id="chg-current"
                            type={showChangePasswords ? "text" : "password"}
                            autoComplete="current-password"
                            required
                            value={currentPassword}
                            onChange={(e) => setCurrentPassword(e.target.value)}
                            aria-invalid={Boolean(changePassErrors.current)}
                            aria-describedby={changePassErrors.current ? "chg-current-err" : undefined}
                          />
                          <button
                            type="button"
                            className={styles.togglePass}
                            onClick={() => setShowChangePasswords((prev) => !prev)}
                          >
                            {showChangePasswords ? t.hidePass : t.showPass}
                          </button>
                        </div>
                        {changePassErrors.current && (
                          <p id="chg-current-err" className={styles.fieldError}>
                            {t.fieldErrors[changePassErrors.current]}
                          </p>
                        )}
                      </div>

                      <div className={styles.field}>
                        <label htmlFor="chg-new">{t.newPassword}</label>
                        <input
                          id="chg-new"
                          type={showChangePasswords ? "text" : "password"}
                          autoComplete="new-password"
                          minLength={MIN_PASSWORD_LENGTH}
                          required
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          aria-invalid={Boolean(changePassErrors.next)}
                          aria-describedby={changePassErrors.next ? "chg-new-err" : "chg-new-hint"}
                        />
                        <p id="chg-new-hint" className={styles.hint}>
                          {t.passwordHint}
                        </p>
                        {changePassErrors.next && (
                          <p id="chg-new-err" className={styles.fieldError}>
                            {t.fieldErrors[changePassErrors.next]}
                          </p>
                        )}
                      </div>

                      <div className={styles.field}>
                        <label htmlFor="chg-confirm">{t.confirmNewPassword}</label>
                        <input
                          id="chg-confirm"
                          type={showChangePasswords ? "text" : "password"}
                          autoComplete="new-password"
                          required
                          value={confirmNewPassword}
                          onChange={(e) => setConfirmNewPassword(e.target.value)}
                          aria-invalid={Boolean(changePassErrors.confirm)}
                          aria-describedby={changePassErrors.confirm ? "chg-confirm-err" : undefined}
                        />
                        {changePassErrors.confirm && (
                          <p id="chg-confirm-err" className={styles.fieldError}>
                            {t.fieldErrors[changePassErrors.confirm]}
                          </p>
                        )}
                      </div>

                      <button type="submit" className={styles.primary} disabled={changePassBusy}>
                        {changePassBusy ? t.saving : t.changePasswordBtn}
                      </button>
                    </form>
                  </section>

                  <section className={styles.card} aria-labelledby="deletion-heading">
                    <div className={styles.cardHeader}>
                      <h2 id="deletion-heading">{t.deletionHeading}</h2>
                    </div>
                    <p className={styles.hint} style={{ marginBottom: 14 }}>
                      {t.deletionExplain}
                    </p>

                    {deletionError && (
                      <p className={styles.alert} role="alert" style={{ marginBottom: 12 }}>
                        {deletionError}
                      </p>
                    )}

                    {deletionResult ? (
                      <div className={styles.successBox} role="status">
                        <p style={{ margin: 0, fontWeight: 700 }}>{t.deletionSubmitted}</p>
                        {deletionStatusValue && (
                          <p style={{ margin: "4px 0 0" }}>
                            {t.deletionOpen} ({deletionStatusValue})
                          </p>
                        )}
                      </div>
                    ) : (
                      <form className={styles.form} onSubmit={handleDeletionSubmit} noValidate>
                        <label className={styles.checkRow}>
                          <input
                            type="checkbox"
                            checked={deletionAck}
                            onChange={(e) => setDeletionAck(e.target.checked)}
                          />
                          <span>{t.deletionAck}</span>
                        </label>
                        <button type="submit" className={styles.dangerBtn} disabled={deletionBusy}>
                          {deletionBusy ? t.sending : t.deletionBtn}
                        </button>
                      </form>
                    )}
                  </section>
                </div>

                <section className={styles.card} aria-labelledby="addresses-heading">
                  <div className={styles.cardHeader}>
                    <div>
                      <h2 id="addresses-heading">{t.addressesHeading}</h2>
                      <p className={styles.hint}>{accountFulfillmentCopy.addressesLimitNote}</p>
                    </div>
                    <span className={styles.badge}>
                      {formatCountForLang(addresses.length, lang)} / {formatCountForLang(MAX_ADDRESSES, lang)}
                    </span>
                  </div>

                  {addressStatus && (
                    <p
                      className={addressStatus.kind === "error" ? styles.alert : styles.successBox}
                      role={addressStatus.kind === "error" ? "alert" : "status"}
                      style={{ marginBottom: 14 }}
                    >
                      {addressStatus.text}
                    </p>
                  )}

                  {showAddressForm ? (
                    <form className={styles.form} onSubmit={handleSaveAddress} noValidate style={{ marginBottom: 18 }}>
                      <h3 style={{ fontSize: "1.12rem" }}>
                        {editingAddressId ? t.editAddressTitle : t.newAddressTitle}
                      </h3>

                      <div className={styles.twoCol}>
                        <div className={styles.field}>
                          <label htmlFor="addr-label">{t.addressLabel}</label>
                          <input
                            id="addr-label"
                            type="text"
                            maxLength={40}
                            required
                            value={addressDraft.label}
                            onChange={(e) => setAddressDraft((d) => ({ ...d, label: e.target.value }))}
                            aria-invalid={Boolean(addressErrors.label)}
                            aria-describedby={addressErrors.label ? "addr-label-err" : undefined}
                          />
                          {addressErrors.label && (
                            <p id="addr-label-err" className={styles.fieldError}>
                              {t.fieldErrors[addressErrors.label]}
                            </p>
                          )}
                        </div>

                        <div className={styles.field}>
                          <label htmlFor="addr-city">{t.addressCity}</label>
                          <div className={styles.readonlyLockWrap}>
                            <input
                              id="addr-city"
                              type="text"
                              value={lang === "ar" ? MALLAWI_CITY_AR : MALLAWI_CITY_EN}
                              readOnly
                            />
                            <span className={styles.lockIcon} aria-hidden="true">
                              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                              </svg>
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className={styles.field}>
                        <label htmlFor="addr-area">{t.addressArea}</label>
                        <input
                          id="addr-area"
                          type="text"
                          maxLength={80}
                          required
                          value={addressDraft.area}
                          onChange={(e) => setAddressDraft((d) => ({ ...d, area: e.target.value }))}
                          aria-invalid={Boolean(addressErrors.area)}
                          aria-describedby={addressErrors.area ? "addr-area-err" : undefined}
                        />
                        {addressErrors.area && (
                          <p id="addr-area-err" className={styles.fieldError}>
                            {t.fieldErrors[addressErrors.area]}
                          </p>
                        )}
                      </div>

                      <div className={styles.field}>
                        <label htmlFor="addr-street">{t.addressStreet}</label>
                        <textarea
                          id="addr-street"
                          maxLength={160}
                          required
                          value={addressDraft.street}
                          onChange={(e) => setAddressDraft((d) => ({ ...d, street: e.target.value }))}
                          aria-invalid={Boolean(addressErrors.street)}
                          aria-describedby={addressErrors.street ? "addr-street-err" : undefined}
                        />
                        {addressErrors.street && (
                          <p id="addr-street-err" className={styles.fieldError}>
                            {t.fieldErrors[addressErrors.street]}
                          </p>
                        )}
                      </div>

                      <div className={styles.field}>
                        <label htmlFor="addr-notes">{t.addressNotes}</label>
                        <input
                          id="addr-notes"
                          type="text"
                          maxLength={300}
                          value={addressDraft.notes}
                          onChange={(e) => setAddressDraft((d) => ({ ...d, notes: e.target.value }))}
                          aria-invalid={Boolean(addressErrors.notes)}
                          aria-describedby={addressErrors.notes ? "addr-notes-err" : undefined}
                        />
                        {addressErrors.notes && (
                          <p id="addr-notes-err" className={styles.fieldError}>
                            {t.fieldErrors[addressErrors.notes]}
                          </p>
                        )}
                      </div>

                      <label className={styles.checkRow}>
                        <input
                          type="checkbox"
                          checked={addressDraft.isDefault}
                          disabled={lockDefaultToggle}
                          onChange={(e) => setAddressDraft((d) => ({ ...d, isDefault: e.target.checked }))}
                        />
                        <span>{t.makeDefault}</span>
                      </label>
                      {lockDefaultToggle && <p className={styles.hint}>{t.defaultLockedHint}</p>}

                      <div className={styles.rowActions}>
                        <button type="submit" className={styles.primary} disabled={addressBusy}>
                          {addressBusy ? t.saving : editingAddressId ? t.updateAddressBtn : t.saveAddressBtn}
                        </button>
                        <button
                          type="button"
                          className={styles.secondary}
                          disabled={addressBusy}
                          onClick={() => {
                            setShowAddressForm(false);
                            setEditingAddressId(null);
                            setAddressErrors({});
                          }}
                        >
                          {t.cancelBtn}
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div style={{ marginBottom: 16 }}>
                      {addresses.length >= MAX_ADDRESSES ? (
                        <p className={styles.hint}>{t.maxAddressesReached}</p>
                      ) : (
                        <button
                          type="button"
                          className={styles.primary}
                          disabled={addressBusy || dataLoading}
                          onClick={openNewAddressForm}
                        >
                          {t.addAddressBtn}
                        </button>
                      )}
                    </div>
                  )}

                  {addresses.length === 0 ? (
                    <div className={styles.emptyState}>
                      <strong>{t.addressesEmptyTitle}</strong>
                      <p style={{ margin: 0 }}>{accountFulfillmentCopy.addressesEmptyBody}</p>
                    </div>
                  ) : (
                    <ul className={styles.addressList}>
                      {addresses.map((addr) => (
                        <li key={addr.id} className={styles.addressItem}>
                          <div className={styles.addressTop}>
                            <strong>
                              <bdi>{addr.label}</bdi>
                            </strong>
                            {addr.isDefault && <span className={styles.badge}>{t.defaultBadge}</span>}
                          </div>
                          <p className={styles.addressMeta}>
                            {lang === "ar" ? MALLAWI_CITY_AR : MALLAWI_CITY_EN} — <bdi>{addr.area}</bdi>
                          </p>
                          <p className={styles.addressMeta}>{addr.street}</p>
                          {addr.notes && <p className={styles.hint}>{addr.notes}</p>}

                          <div className={styles.rowActions}>
                            {!addr.isDefault && (
                              <button
                                type="button"
                                className={`${styles.secondary} ${styles.smallBtn}`}
                                disabled={addressBusy}
                                onClick={() => void handleSetDefaultAddress(addr.id)}
                              >
                                {t.setDefaultBtn}
                              </button>
                            )}
                            <button
                              type="button"
                              className={`${styles.secondary} ${styles.smallBtn}`}
                              disabled={addressBusy}
                              onClick={() => openEditAddressForm(addr)}
                            >
                              {t.editBtn}
                            </button>
                            {confirmDeleteId === addr.id ? (
                              <>
                                <button
                                  type="button"
                                  className={`${styles.dangerBtn} ${styles.smallBtn}`}
                                  disabled={addressBusy}
                                  onClick={() => void handleDeleteAddress(addr.id)}
                                >
                                  {t.confirmDeleteBtn}
                                </button>
                                <button
                                  type="button"
                                  className={`${styles.secondary} ${styles.smallBtn}`}
                                  disabled={addressBusy}
                                  onClick={() => setConfirmDeleteId(null)}
                                >
                                  {t.cancelBtn}
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                className={`${styles.dangerBtn} ${styles.smallBtn}`}
                                disabled={addressBusy}
                                onClick={() => setConfirmDeleteId(addr.id)}
                              >
                                {t.deleteBtn}
                              </button>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
            )}
          </>
        )}
      </main>

      <SiteFooter
        lang={lang}
        currentRoute="account"
        settingsStatus={storeSettingsStatus}
        settings={storeSettings}
        flags={flags}
        onToggleLanguage={() => setLang(lang === "ar" ? "en" : "ar")}
      />
    </div>
  );
}
