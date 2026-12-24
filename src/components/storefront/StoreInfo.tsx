import { CHOCOLANA_OFFICIAL_FACEBOOK_URL, CHOCOLANA_STORE_CONTACT } from "@/lib/site-links";
import {
  resolveFaqFulfillmentAnswer,
  resolveFulfillmentCopy,
  type FulfillmentCopyStatus,
  type StoreFulfillmentSettings,
} from "@/lib/store-fulfillment";
import styles from "./StoreInfo.module.css";

const info = {
  ar: {
    brand: "شيكولانا — قصر السعادة",
    whyHeading: "ليه شيكولانا؟",
    description:
      "شيكولانا — قصر السعادة متجر شوكولاتة وسناكس وحلوى وقهوة وهدايا في ملوي، محافظة المنيا، مصر.",
    pillars: [
      {
        key: "assortment",
        title: "تشكيلة متنوعة",
        body: "شوكولاتة وسناكس وحلوى وقهوة وهدايا، حسب المتاح حاليًا.",
      },
      {
        key: "location",
        title: "في قلب ملوي",
        body: "في ملوي، محافظة المنيا، مع عنوان ووسائل تواصل واضحة للزيارة والاستفسار.",
      },
      {
        key: "bilingual",
        title: "تجربة عربية وإنجليزية",
        body: "تصفح سهل بالعربي أو الإنجليزي مع إمكانية حفظ بياناتك وعناوينك في حسابك.",
      },
    ],
    visitEyebrow: "شيكولانا — ملوي",
    visitHeading: "التواصل والزيارة",
    visitLead: "العنوان ووسائل التواصل المعتمدة للمتجر في ملوي.",
    addressLabel: "العنوان",
    statusLabel: "حالة الطلبات",
    inquiryLabel: "للاستفسار عن التوفر",
    callLabel: "اتصال",
    whatsappLabel: "واتساب",
    whatsappActionLabel: "تواصل عبر واتساب",
    callStoreFallback: "اتصل بالمتجر مباشرة",
    facebookLabel: "فيسبوك",
    faq: "أسئلة شائعة عن شيكولانا",
    subtitle: "معلومات واضحة عن المتجر والطلب قبل ما تبدأ التسوق.",
    questions: [
      { question: "فين شيكولانا؟", answer: `شيكولانا — قصر السعادة: ${CHOCOLANA_STORE_CONTACT.addressAr}` },
      { question: "إيه أنواع المنتجات؟", answer: "شوكولاتة وسناكس وحلوى وقهوة وهدايا. التشكيلة والإتاحة حسب الكتالوج الحالي." },
      { question: "هل لازم أسجّل حساب؟", answer: "لا، تقدر تطلب كزائر لما الطلبات متاحة. الحساب بيساعدك تحفظ بياناتك وعناوينك في ملوي وتستعيد كلمة السر." },
    ],
    fulfillment: "إزاي أستلم الطلب؟",
  },
  en: {
    brand: "Chocolana — Palace of Happiness",
    whyHeading: "Why Chocolana?",
    description:
      "Chocolana — Palace of Happiness is a shop for chocolate, snacks, sweets, coffee, and gifts in Mallawi, Minya, Egypt.",
    pillars: [
      {
        key: "assortment",
        title: "Curated assortment",
        body: "Chocolate, snacks, sweets, coffee, and gifts, depending on current availability.",
      },
      {
        key: "location",
        title: "In Mallawi",
        body: "In Mallawi, Minya, with clear address and contact details for visits and enquiries.",
      },
      {
        key: "bilingual",
        title: "Arabic & English",
        body: "Browse in Arabic or English, and optionally create an account to save your details.",
      },
    ],
    visitEyebrow: "Chocolana — Mallawi",
    visitHeading: "Visit & Contact",
    visitLead: "Verified address and direct contact channels for the store in Mallawi.",
    addressLabel: "Address",
    statusLabel: "Order status",
    inquiryLabel: "Availability enquiries",
    callLabel: "Call store",
    whatsappLabel: "WhatsApp",
    whatsappActionLabel: "Message us on WhatsApp",
    callStoreFallback: "Call the store directly",
    facebookLabel: "Facebook",
    faq: "Frequently asked questions about Chocolana",
    subtitle: "Helpful store and ordering information before you shop.",
    questions: [
      { question: "Where is Chocolana?", answer: `Chocolana — Palace of Happiness: ${CHOCOLANA_STORE_CONTACT.addressEn}` },
      { question: "What can I find at Chocolana?", answer: "Chocolate, snacks, sweets, coffee and gifts. The assortment and availability depend on the current catalog." },
      { question: "Do I need an account?", answer: "No. When ordering is available, you can check out as a guest. An account lets you save your details and addresses in Mallawi and recover your password." },
    ],
    fulfillment: "How can I receive my order?",
  },
} as const;

export default function StoreInfo({lang,status,settings,faqOnly=false}:{
  lang:"ar"|"en"; status:FulfillmentCopyStatus; settings?:StoreFulfillmentSettings|null; faqOnly?:boolean;
}) {
  const t=info[lang];
  const fulfillmentAnswer=resolveFaqFulfillmentAnswer(lang,status,settings);
  const fulfillmentCopy=resolveFulfillmentCopy(lang,status,settings);
  const addressText=lang==="ar"?CHOCOLANA_STORE_CONTACT.addressAr:CHOCOLANA_STORE_CONTACT.addressEn;
  const whatsappPhone=settings?.whatsappPhone?.trim()||null;
  const phoneHref=CHOCOLANA_STORE_CONTACT.telHref;
  const hasCallablePhone=Boolean(CHOCOLANA_STORE_CONTACT.phoneDisplay&&phoneHref.startsWith("tel:"));
  const isOrderingOpen=status==="ready"&&Boolean(settings?.orderingOpen)&&settings?.demoMode===false;

  return (
    <div className={styles.sections} lang={lang}>
      {!faqOnly && (
        <>
          <section id="about" className={styles.about} aria-labelledby="store-about-heading">
            <div className={styles.sectionHeader}>
              <p className={styles.eyebrow}>{t.brand}</p>
              <h2 id="store-about-heading">{t.whyHeading}</h2>
              <p className={styles.leadText}>{t.description}</p>
            </div>
            <div className={styles.pillarsGrid}>
              {t.pillars.map((pillar, index) => (
                <article className={styles.pillarCard} key={pillar.key}>
                  <span className={styles.qIndex} aria-hidden="true">
                    {lang === "ar" ? ["٠١", "٠٢", "٠٣"][index] : `0${index + 1}`}
                  </span>
                  <h3>{pillar.title}</h3>
                  <p>{pillar.body}</p>
                </article>
              ))}
            </div>
          </section>

          <section id="contact-visit" className={styles.visitCard} aria-labelledby="store-visit-heading">
            <div id="delivery" className={styles.visitGrid}>
              <div className={styles.visitDetails}>
                <p className={styles.eyebrow}>{t.visitEyebrow}</p>
                <h2 id="store-visit-heading">{t.visitHeading}</h2>
                <p className={styles.leadText}>{t.visitLead}</p>
                <div className={styles.addressBlock}>
                  <span className={styles.metaLabel}>{t.addressLabel}</span>
                  <p className={styles.addressValue}>{addressText}</p>
                </div>
                {(isOrderingOpen || Boolean(whatsappPhone) || hasCallablePhone) && (
                  <p className={styles.statusPill}>
                    {isOrderingOpen ? (
                      <>
                        <strong>{t.statusLabel}:</strong> {fulfillmentCopy.footerBadge}
                      </>
                    ) : whatsappPhone ? (
                      <>
                        <strong>{t.inquiryLabel}:</strong> {t.whatsappActionLabel}
                      </>
                    ) : (
                      <>
                        <strong>{t.inquiryLabel}:</strong>{" "}
                        <a href={phoneHref}>{t.callStoreFallback}</a>
                      </>
                    )}
                  </p>
                )}
              </div>
              <div className={styles.visitActions}>
                {hasCallablePhone && (
                  <a href={phoneHref} className={styles.contactBtnPrimary}>
                    <span>{t.callLabel}</span>
                    <span dir="ltr">{CHOCOLANA_STORE_CONTACT.phoneDisplay}</span>
                  </a>
                )}
                {whatsappPhone && (
                  <a
                    href={`https://wa.me/${encodeURIComponent(whatsappPhone)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={styles.contactBtnSecondary}
                  >
                    {isOrderingOpen ? t.whatsappLabel : t.whatsappActionLabel} ↗
                  </a>
                )}
                <a
                  href={CHOCOLANA_OFFICIAL_FACEBOOK_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={styles.contactBtnSecondary}
                >
                  {t.facebookLabel} ↗
                </a>
              </div>
            </div>
          </section>
        </>
      )}

      <section id="faq" className={styles.faq} aria-labelledby="store-faq-heading">
        <div className={styles.sectionHeader}>
          {faqOnly ? <h1 id="store-faq-heading">{t.faq}</h1> : <h2 id="store-faq-heading">{t.faq}</h2>}
          <p className={styles.leadText}>{t.subtitle}</p>
        </div>
        <div className={styles.grid}>
          {[...t.questions, { question: t.fulfillment, answer: fulfillmentAnswer }].map(({ question, answer }, index) => (
            <article className={styles.answer} key={question}>
              <span className={styles.qIndex} aria-hidden="true">
                {lang === "ar" ? ["٠١", "٠٢", "٠٣", "٠٤"][index] : `0${index + 1}`}
              </span>
              <h3>{question}</h3>
              <p>{answer}</p>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
