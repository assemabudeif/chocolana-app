const ARABIC_INDIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";

/** Formats integer counts using Arabic-Indic numerals in Arabic UI and ASCII digits in English UI. */
export function formatCountForLang(value: number, lang: "ar" | "en"): string {
  const raw = String(value);
  if (lang !== "ar") return raw;
  return raw.replace(/\d/g, (digit) => ARABIC_INDIC_DIGITS[Number(digit)] ?? digit);
}
