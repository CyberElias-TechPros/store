import { useEffect, useState } from "react";
import { SUPPORTED_CURRENCIES } from "~/lib/domain/money";

export function LanguageCurrencySelector() {
  const [currency, setCurrency] = useState("USD");
  const [lang, setLang] = useState("en");

  useEffect(() => {
    const savedCurrency = localStorage.getItem("bizz_pref_currency") || "USD";
    const savedLang = localStorage.getItem("bizz_pref_lang") || "en";
    setCurrency(savedCurrency);
    setLang(savedLang);
  }, []);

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
