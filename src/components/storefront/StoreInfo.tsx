import { CHOCOLANA_STORE_CONTACT } from "@/lib/site-links";
import { resolveFaqFulfillmentAnswer, type FulfillmentCopyStatus, type StoreFulfillmentSettings } from "@/lib/store-fulfillment";
import styles from "./StoreInfo.module.css";

const info = {
  ar: {
    brand: "شيكولانا — قصر السعادة",
    heading: "متجر شوكولاتة وهدايا في ملوي، المنيا",
    description: "شيكولانا — قصر السعادة متجر شوكولاتة وسناكس وحلوى وقهوة وهدايا في ملوي، محافظة المنيا، مصر. تصفح التشكيلة بالعربي أو الإنجليزي، ولو حبيت اعمل حساب تحفظ فيه بياناتك.",
    faq: "أسئلة شائعة عن شيكولانا",
    subtitle: "معلومات عن المتجر والطلب قبل ما تبدأ التسوق.",
    questions: [
      { question: "فين شيكولانا؟", answer: `شيكولانا — قصر السعادة: ${CHOCOLANA_STORE_CONTACT.addressAr}` },
      { question: "إيه أنواع المنتجات؟", answer: "شوكولاتة وسناكس وحلوى وقهوة وهدايا. التشكيلة والإتاحة حسب الكتالوج الحالي." },
      { question: "هل لازم أسجّل حساب؟", answer: "لا، تقدر تطلب كزائر لما الطلبات متاحة. الحساب بيساعدك تحفظ بياناتك وعناوينك في ملوي وتستعيد كلمة السر." },
    ],
    fulfillment: "إزاي أستلم الطلب؟",
    demoNotice: "المنتجات والأسعار المعروضة حاليًا تجريبية للمعاينة، وليست أسعار البيع المعتمدة.",
  },
  en: {
    brand: "Chocolana — Palace of Happiness",
    heading: "Chocolate and gifts in Mallawi, Minya",
    description: "Chocolana is a shop for chocolate, snacks, sweets, coffee and gifts in Mallawi, Minya, Egypt. Browse in Arabic or English, and create an account to save your details.",
    faq: "Frequently asked questions about Chocolana",
    subtitle: "Helpful store and ordering information before you shop.",
    questions: [
      { question: "Where is Chocolana?", answer: `Chocolana — Palace of Happiness: ${CHOCOLANA_STORE_CONTACT.addressEn}` },
      { question: "What can I find at Chocolana?", answer: "Chocolate, snacks, sweets, coffee and gifts. The assortment and availability depend on the current catalog." },
      { question: "Do I need an account?", answer: "No. When ordering is available, you can check out as a guest. An account lets you save your details and addresses in Mallawi and recover your password." },
    ],
    fulfillment: "How can I receive my order?",
    demoNotice: "The products and prices currently shown are for demo preview only, not confirmed retail prices.",
  },
} as const;

export function CatalogDemoNotice({lang}:{lang:"ar"|"en"}) {
  return <p className={styles.notice} role="note">{info[lang].demoNotice}</p>;
}

export default function StoreInfo({lang,status,settings,faqOnly=false}:{
  lang:"ar"|"en"; status:FulfillmentCopyStatus; settings?:StoreFulfillmentSettings|null; faqOnly?:boolean;
}) {
  const t=info[lang];
  const fulfillmentAnswer=resolveFaqFulfillmentAnswer(lang,status,settings);
  return (
    <div className={styles.sections} lang={lang}>
      {!faqOnly && <section id="about" className={styles.about} aria-labelledby="store-about-heading">
        <p className={styles.eyebrow}>{t.brand}</p>
        <h2 id="store-about-heading">{t.heading}</h2>
        <p>{t.description}</p>
      </section>}
      <section id="faq" className={styles.faq} aria-labelledby="store-faq-heading">
        {faqOnly ? <h1 id="store-faq-heading">{t.faq}</h1> : <h2 id="store-faq-heading">{t.faq}</h2>}
        <p>{t.subtitle}</p>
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
