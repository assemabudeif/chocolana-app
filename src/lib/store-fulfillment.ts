export interface StoreFulfillmentSettings {
  orderingOpen: boolean;
  deliveryFeePiasters: number | null;
  deliveryCityAr?: string;
  deliveryCityEn?: string;
  pickupEnabled: boolean;
  whatsappPhone?: string | null;
  demoMode?: boolean;
}

export type FulfillmentCopyStatus = "loading" | "error" | "ready";

export interface FulfillmentPerk {
  key: string;
  label: string;
  icon: string;
}

export interface FulfillmentCopy {
  heroText: string;
  perks: FulfillmentPerk[];
  footerSummary: string;
  footerBadge: string;
  footerFulfillmentLinkLabel: string;
  faqFulfillmentAnswer: string;
}

const DEFAULT_CITY_AR = "ملوي";
const DEFAULT_CITY_EN = "Mallawi";

export interface AccountFulfillmentCopy {
  guestAddressBullet: string;
  addressesLimitNote: string;
  addressesEmptyBody: string;
}

/**
 * Derives account-page address and guest bullets from live store fulfillment settings.
 */
export function resolveAccountFulfillmentCopy(
  lang: "ar" | "en",
  status: FulfillmentCopyStatus,
  settings?: StoreFulfillmentSettings | null,
): AccountFulfillmentCopy {
  const cityAr = settings?.deliveryCityAr?.trim() || DEFAULT_CITY_AR;
  const cityEn = settings?.deliveryCityEn?.trim() || DEFAULT_CITY_EN;
  const deliveryActive =
    status === "ready" &&
    Boolean(settings?.orderingOpen) &&
    settings?.deliveryFeePiasters !== null &&
    settings?.deliveryFeePiasters !== undefined;

  if (deliveryActive) {
    return lang === "ar"
      ? {
          guestAddressBullet: `احفظ بيانات التواصل وعناوينك داخل ${cityAr} عشان التوصيل يبقى أسرع بعدين.`,
          addressesLimitNote: `بنستخدمها في التوصيل داخل ${cityAr} فقط. الحد الأقصى ١٠ عناوين.`,
          addressesEmptyBody: "ضيف عنوانك الأول عشان التوصيل يبقى أسرع بعدين.",
        }
      : {
          guestAddressBullet: `Save your contact details and ${cityEn} delivery addresses to make delivery faster next time.`,
          addressesLimitNote: `Used for delivery in ${cityEn} only. Up to 10 addresses.`,
          addressesEmptyBody: "Add your first address to make delivery faster next time.",
        };
  }

  return lang === "ar"
    ? {
        guestAddressBullet: "احفظ بيانات التواصل وعناوينك في حسابك.",
        addressesLimitNote: `احفظ عناوينك في ${cityAr} في حسابك. الحد الأقصى ١٠ عناوين.`,
        addressesEmptyBody: `تقدر تحفظ عناوينك في ${cityAr} وتديرها من هنا.`,
      }
    : {
        guestAddressBullet:
          "Save your contact details and addresses in your account.",
        addressesLimitNote: `Save your ${cityEn} addresses in your account. Up to 10 addresses.`,
        addressesEmptyBody: `Save and manage your ${cityEn} addresses here.`,
      };
}

/**
 * Derives truthful hero, service perks, and footer copy strictly from store settings
 * without promising disabled delivery or pickup options.
 */
export function resolveFulfillmentCopy(
  lang: "ar" | "en",
  status: FulfillmentCopyStatus,
  settings?: StoreFulfillmentSettings | null,
): FulfillmentCopy {
  const cityAr = settings?.deliveryCityAr?.trim() || DEFAULT_CITY_AR;
  const cityEn = settings?.deliveryCityEn?.trim() || DEFAULT_CITY_EN;
  const areaAr = cityAr === DEFAULT_CITY_AR ? "ملوي، المنيا" : cityAr;
  const areaEn = cityEn === DEFAULT_CITY_EN ? "Mallawi, Minya" : cityEn;
  const storeDescAr = `متجر شوكولاتة وسناكس وحلوى وقهوة وهدايا في ${areaAr}.`;
  const storeDescEn = `Chocolate, snacks, sweets, coffee, and gifts in ${areaEn}.`;

  if (status !== "ready" || !settings) {
    return lang === "ar"
      ? {
          heroText: `اختار اللي بتحبه من شيكولانا في ${areaAr} — شوكولاتة وسناكس وحلوى وقهوة وهدايا.`,
          perks: [
            { key: "city", label: `شيكولانا — ${cityAr}`, icon: "⌖" },
            { key: "craft", label: "شوكولاتة وهدايا", icon: "◆" },
            { key: "selection", label: "تشكيلة مختارة بعناية", icon: "◈" },
          ],
          footerSummary: storeDescAr,
          footerBadge: `شيكولانا — ${cityAr}`,
          footerFulfillmentLinkLabel: "معلومات الطلب",
          faqFulfillmentAnswer: "خيارات الطلب والاستلام بتظهر هنا حسب حالة المتجر الحالية.",
        }
      : {
          heroText: `Explore Chocolana in ${areaEn} — chocolate, snacks, sweets, coffee, and gifts.`,
          perks: [
            { key: "city", label: `Chocolana — ${cityEn}`, icon: "⌖" },
            { key: "craft", label: "Chocolates & gifts", icon: "◆" },
            { key: "selection", label: "Carefully curated selection", icon: "◈" },
          ],
          footerSummary: storeDescEn,
          footerBadge: `Chocolana — ${cityEn}`,
          footerFulfillmentLinkLabel: "Order info",
          faqFulfillmentAnswer: "Order and pickup options are shown here based on current store status.",
        };
  }

  if (settings.demoMode === true) {
    return lang === "ar"
      ? {
          heroText: `اختار اللي بتحبه من شيكولانا في ${areaAr} — شوكولاتة وسناكس وحلوى وقهوة وهدايا.`,
          perks: [
            { key: "city", label: `شيكولانا — ${cityAr}`, icon: "⌖" },
            { key: "craft", label: "شوكولاتة وهدايا", icon: "◆" },
            { key: "selection", label: "تشكيلة مختارة بعناية", icon: "◈" },
          ],
          footerSummary: storeDescAr,
          footerBadge: `شيكولانا — ${cityAr}`,
          footerFulfillmentLinkLabel: "معلومات الطلب",
          faqFulfillmentAnswer: "للاستفسار عن الاستلام، تواصل معنا عبر واتساب وهنأكد لك المتاح حاليًا قبل أي طلب.",
        }
      : {
          heroText: `Explore Chocolana in ${areaEn} — chocolate, snacks, sweets, coffee, and gifts.`,
          perks: [
            { key: "city", label: `Chocolana — ${cityEn}`, icon: "⌖" },
            { key: "craft", label: "Chocolates & gifts", icon: "◆" },
            { key: "selection", label: "Carefully curated selection", icon: "◈" },
          ],
          footerSummary: storeDescEn,
          footerBadge: `Chocolana — ${cityEn}`,
          footerFulfillmentLinkLabel: "Order info",
          faqFulfillmentAnswer: "For pickup enquiries, message us on WhatsApp and we'll confirm what's currently available before you order.",
        };
  }

  const orderingOpen = Boolean(settings.orderingOpen);
  const deliveryActive =
    orderingOpen &&
    settings.deliveryFeePiasters !== null &&
    settings.deliveryFeePiasters !== undefined;
  const pickupActive = orderingOpen && Boolean(settings.pickupEnabled);

  if (!orderingOpen) {
    return lang === "ar"
      ? {
          heroText: `${storeDescAr} الطلبات مغلقة حاليًا.`,
          perks: [
            { key: "city", label: `شيكولانا — ${cityAr}`, icon: "⌖" },
            { key: "craft", label: "شوكولاتة وهدايا", icon: "◆" },
            { key: "closed", label: "الطلبات مغلقة حاليًا", icon: "◈" },
          ],
          footerSummary: `${storeDescAr} الطلبات مغلقة حاليًا.`,
          footerBadge: "الطلبات مغلقة حاليًا",
          footerFulfillmentLinkLabel: "حالة الطلبات",
          faqFulfillmentAnswer: "الطلبات أونلاين مغلقة حاليًا، وبتتفتح حسب تحديثات المتجر.",
        }
      : {
          heroText: `${storeDescEn} Ordering is currently closed.`,
          perks: [
            { key: "city", label: `Chocolana — ${cityEn}`, icon: "⌖" },
            { key: "craft", label: "Chocolates & gifts", icon: "◆" },
            { key: "closed", label: "Ordering is currently closed", icon: "◈" },
          ],
          footerSummary: `${storeDescEn} Ordering is currently closed.`,
          footerBadge: "Ordering currently closed",
          footerFulfillmentLinkLabel: "Order status",
          faqFulfillmentAnswer: "Online ordering is currently closed and opens based on store availability.",
        };
  }

  if (deliveryActive && pickupActive) {
    return lang === "ar"
      ? {
          heroText: `اختار اللي بتحبه من تشكيلة شيكولانا، واطلبه داخل ${cityAr} أو استلمه من المحل.`,
          perks: [
            { key: "delivery", label: `توصيل داخل ${cityAr}`, icon: "⌖" },
            { key: "pickup", label: "استلام من المحل", icon: "◇" },
            { key: "cod", label: "الدفع عند الاستلام", icon: "◈" },
          ],
          footerSummary: `${storeDescAr} متاح التوصيل داخل ${cityAr} أو الاستلام من المحل والدفع عند الاستلام.`,
          footerBadge: `توصيل داخل ${cityAr} • استلام من المحل • الدفع عند الاستلام`,
          footerFulfillmentLinkLabel: "التوصيل والاستلام",
          faqFulfillmentAnswer: `متاح حاليًا التوصيل داخل ${cityAr} أو الاستلام من المحل، مع الدفع عند الاستلام.`,
        }
      : {
          heroText: `Discover your favourites at Chocolana. Order for delivery in ${cityEn} or collect in store.`,
          perks: [
            { key: "delivery", label: `Delivery in ${cityEn}`, icon: "⌖" },
            { key: "pickup", label: "Store pickup", icon: "◇" },
            { key: "cod", label: "Cash on delivery", icon: "◈" },
          ],
          footerSummary: `${storeDescEn} Available for delivery in ${cityEn} or store pickup with cash on delivery.`,
          footerBadge: `Delivery in ${cityEn} • Store pickup • Cash on delivery`,
          footerFulfillmentLinkLabel: "Delivery & Pickup",
          faqFulfillmentAnswer: `Both delivery in ${cityEn} and store pickup are currently available with cash on delivery.`,
        };
  }

  if (pickupActive) {
    return lang === "ar"
      ? {
          heroText: `اختار اللي بتحبه من تشكيلة شيكولانا، واطلبه للاستلام من المحل.`,
          perks: [
            { key: "pickup", label: "استلام من المحل", icon: "◇" },
            { key: "cod", label: "الدفع عند الاستلام", icon: "◈" },
            { key: "city", label: `شيكولانا — ${cityAr}`, icon: "⌖" },
          ],
          footerSummary: `${storeDescAr} متاح حاليًا للاستلام من المحل والدفع عند الاستلام.`,
          footerBadge: "استلام من المحل • الدفع عند الاستلام",
          footerFulfillmentLinkLabel: "الاستلام والدفع",
          faqFulfillmentAnswer: "الاستلام متاح حاليًا من المحل مع الدفع عند الاستلام.",
        }
      : {
          heroText: `Discover your favourites at Chocolana and order for store pickup.`,
          perks: [
            { key: "pickup", label: "Store pickup", icon: "◇" },
            { key: "cod", label: "Cash on pickup", icon: "◈" },
            { key: "city", label: `Chocolana — ${cityEn}`, icon: "⌖" },
          ],
          footerSummary: `${storeDescEn} Currently available for store pickup with cash on pickup.`,
          footerBadge: "Store pickup • Cash on pickup",
          footerFulfillmentLinkLabel: "Pickup & Payment",
          faqFulfillmentAnswer: "Store pickup is currently available with cash on pickup.",
        };
  }

  if (deliveryActive) {
    return lang === "ar"
      ? {
          heroText: `اختار اللي بتحبه من تشكيلة شيكولانا، واطلبه للتوصيل داخل ${cityAr}.`,
          perks: [
            { key: "delivery", label: `توصيل داخل ${cityAr}`, icon: "⌖" },
            { key: "cod", label: "الدفع عند الاستلام", icon: "◈" },
            { key: "craft", label: "شوكولاتة وهدايا", icon: "◆" },
          ],
          footerSummary: `${storeDescAr} متاح للتوصيل داخل ${cityAr} والدفع عند الاستلام.`,
          footerBadge: `توصيل داخل ${cityAr} • الدفع عند الاستلام`,
          footerFulfillmentLinkLabel: "التوصيل والدفع",
          faqFulfillmentAnswer: `التوصيل متاح حاليًا داخل ${cityAr} مع الدفع عند الاستلام.`,
        }
      : {
          heroText: `Discover your favourites at Chocolana and order for delivery in ${cityEn}.`,
          perks: [
            { key: "delivery", label: `Delivery in ${cityEn}`, icon: "⌖" },
            { key: "cod", label: "Cash on delivery", icon: "◈" },
            { key: "craft", label: "Chocolates & gifts", icon: "◆" },
          ],
          footerSummary: `${storeDescEn} Available for delivery in ${cityEn} with cash on delivery.`,
          footerBadge: `Delivery in ${cityEn} • Cash on delivery`,
          footerFulfillmentLinkLabel: "Delivery & Payment",
          faqFulfillmentAnswer: `Delivery in ${cityEn} is currently available with cash on delivery.`,
        };
  }

  return lang === "ar"
    ? {
        heroText: `${storeDescAr} طرق الاستلام والتوصيل غير متاحة حاليًا.`,
        perks: [
          { key: "city", label: `شيكولانا — ${cityAr}`, icon: "⌖" },
          { key: "craft", label: "شوكولاتة وهدايا", icon: "◆" },
          { key: "unavailable", label: "طرق الاستلام غير متاحة حاليًا", icon: "◈" },
        ],
        footerSummary: `${storeDescAr} طرق الاستلام والتوصيل غير متاحة حاليًا.`,
        footerBadge: "طرق الاستلام غير متاحة حاليًا",
        footerFulfillmentLinkLabel: "معلومات الطلب",
        faqFulfillmentAnswer: "طرق الاستلام والتوصيل غير متاحة حاليًا.",
      }
    : {
        heroText: `${storeDescEn} Delivery and pickup are currently unavailable.`,
        perks: [
          { key: "city", label: `Chocolana — ${cityEn}`, icon: "⌖" },
          { key: "craft", label: "Chocolates & gifts", icon: "◆" },
          { key: "unavailable", label: "Fulfillment currently unavailable", icon: "◈" },
        ],
        footerSummary: `${storeDescEn} Delivery and pickup are currently unavailable.`,
        footerBadge: "Fulfillment currently unavailable",
        footerFulfillmentLinkLabel: "Order info",
        faqFulfillmentAnswer: "Delivery and pickup options are currently unavailable.",
      };
}

/**
 * FAQ answer for "how do I receive my order?". Kept separate from
 * footerSummary: while settings are loading/errored the footer shows the
 * neutral store description, which must never be served as the FAQ answer
 * in server-rendered HTML.
 */
export function resolveFaqFulfillmentAnswer(
  lang: "ar" | "en",
  status: FulfillmentCopyStatus,
  settings?: StoreFulfillmentSettings | null,
): string {
  return resolveFulfillmentCopy(lang, status, settings).faqFulfillmentAnswer;
}

export interface CatalogInquiryState {
  isInquiryOnly: boolean;
  hidePrice: boolean;
  priceNote: string;
  buttonLabel: string;
  whatsappUrl: string | null;
}

/**
 * Resolves exact Muse/CTO inquiry copy and WhatsApp link (#731/#733/#735/#746/#747).
 * Demo/test items are never directly purchasable in UI even when demoMode is false,
 * matching server 409 rejection in src/lib/orders.ts.
 */
export function resolveCatalogInquiryState(
  options: {
    lang: "ar" | "en";
    status: FulfillmentCopyStatus;
    settings?: StoreFulfillmentSettings | null;
    productName: string;
    isDemoItem?: boolean;
  },
): CatalogInquiryState {
  const { lang, status, settings, productName, isDemoItem = false } = options;
  const priceNote =
    lang === "ar" ? "السعر والتوفر عند الاستفسار" : "Price and availability on request";
  const buttonLabel =
    lang === "ar" ? "اسأل عن التوفر عبر واتساب" : "Ask about availability on WhatsApp";

  const isLiveOrderable =
    status === "ready" &&
    Boolean(settings?.orderingOpen) &&
    !isDemoItem;

  if (isLiveOrderable) {
    return {
      isInquiryOnly: false,
      hidePrice: false,
      priceNote,
      buttonLabel,
      whatsappUrl: null,
    };
  }

  const rawPhone = typeof settings?.whatsappPhone === "string" ? settings.whatsappPhone.trim() : "";
  const cleanName = productName.trim();
  const message = cleanName
    ? lang === "ar"
      ? `أهلًا شيكولانا، حابب أستفسر عن توفر وسعر «${cleanName}». هل هو متاح حاليًا؟`
      : `Hi Chocolana, I'd like to ask about the availability and current price of “${cleanName}”. Is it currently available?`
    : lang === "ar"
      ? "أهلًا شيكولانا، حابب أستفسر عن المنتجات المتوفرة والأسعار الحالية."
      : "Hi Chocolana, I'd like to ask about currently available products and prices.";

  const whatsappUrl = rawPhone
    ? `https://wa.me/${encodeURIComponent(rawPhone)}?text=${encodeURIComponent(message)}`
    : null;

  return {
    isInquiryOnly: true,
    hidePrice: true,
    priceNote,
    buttonLabel,
    whatsappUrl,
  };
}
