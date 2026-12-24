const ARABIC_INDIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";

/** Formats integer counts using Arabic-Indic numerals in Arabic UI and ASCII digits in English UI. */
export function formatCountForLang(value: number, lang: "ar" | "en"): string {
  const raw = String(value);
  if (lang !== "ar") return raw;
  return raw.replace(/\d/g, (digit) => ARABIC_INDIC_DIGITS[Number(digit)] ?? digit);
}

/** Strips visible parenthetical or trailing demo labels from rendered copy without mutating database records. */
export function cleanStorefrontText(value: string | null | undefined): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/\s*\((?:تجريبي|demo)\)/gi, "")
    .replace(/\s*[—–-]\s*(?:منتج|عنصر)?\s*(?:لل)?عرض(?:\s*ال)?تجريبي[^.]*\.?/gi, "")
    .replace(/^(?:منتج|سناك|عنصر)\s*(?:لل)?عرض\s*تجريبي[^.]*\.?$/gi, "")
    .replace(/\s*(?:For demo display only|Sample (?:demo )?product|Product for demo preview)[^.]*\.?/gi, "")
    .trim();
}
