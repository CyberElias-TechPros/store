import { useState } from "react";
import { SUPPORTED_CURRENCIES } from "~/lib/domain/money";

/** Read once, at mount, before paint. Reading storage in an effect instead
 *  renders the default first and then swaps it, which is a visible flicker on
 *  a control that only ever has one correct value. */
function saved(key: string, fallback: string): string {
  if (typeof window === "undefined") return fallback;
  return window.localStorage.getItem(key) || fallback;
}

export function LanguageCurrencySelector() {
  const [currency, setCurrency] = useState(() => saved("bizz_pref_currency", "USD"));
  const [lang, setLang] = useState(() => saved("bizz_pref_lang", "en"));

  function handleCurrencyChange(newCurrency: string) {
    setCurrency(newCurrency);
    localStorage.setItem("bizz_pref_currency", newCurrency);
    window.location.reload();
  }

  function handleLangChange(newLang: string) {
    setLang(newLang);
    localStorage.setItem("bizz_pref_lang", newLang);
    window.location.reload();
  }

  return (
    <div className="flex items-center gap-2 text-xs font-semibold text-ink-2">
      {/* Currency Picker */}
      <select
        value={currency}
        onChange={(e) => handleCurrencyChange(e.target.value)}
        aria-label="Select Currency"
        className="rounded-full border border-line bg-paper px-2.5 py-1 text-xs text-ink font-mono outline-none focus:border-green"
      >
        {SUPPORTED_CURRENCIES.map((code) => (
          <option key={code} value={code}>
            {code}
          </option>
        ))}
      </select>

      {/* Language Picker */}
      <select
        value={lang}
        onChange={(e) => handleLangChange(e.target.value)}
        aria-label="Select Language"
        className="rounded-full border border-line bg-paper px-2.5 py-1 text-xs text-ink outline-none focus:border-green"
      >
        <option value="en">English (EN)</option>
        <option value="fr">Français (FR)</option>
        <option value="es">Español (ES)</option>
        <option value="sw">Kiswahili (SW)</option>
      </select>
    </div>
  );
}
