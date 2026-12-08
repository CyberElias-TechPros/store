package ng.name.bizz.app.util

import java.math.BigDecimal
import java.math.RoundingMode
import java.text.DecimalFormat
import java.text.DecimalFormatSymbols
import java.util.Locale

/**
 * Integer minor units only, never floats — the same rules as the server's
 * `src/lib/domain/money.ts`: a currency's *exponent* (how many minor units
 * make one major unit) is separate from how many decimals it *displays*
 * (NGN is 100 kobo to the naira but shown as ₦35,000, not ₦35,000.00).
 *
 * `format(3_500_000)` → "₦35,000", matching the `priceLabel` the server sends,
 * so a cached card and a fresh one look alike.
 */
object Money {
    private val MINOR_UNITS = mapOf(
        "NGN" to 2, "USD" to 2, "EUR" to 2, "GBP" to 2, "GHS" to 2, "KES" to 2, "ZAR" to 2,
        "CAD" to 2, "AED" to 2, "XOF" to 0, "XAF" to 0, "JPY" to 0,
    )

    private val NO_DECIMAL_DISPLAY = setOf("NGN", "XOF", "XAF", "JPY")

    /** Minor units per major unit; unknown currencies are assumed to have two. */
    fun minorUnits(currency: String): Int = MINOR_UNITS[currency.uppercase(Locale.US)] ?: 2

    fun format(minor: Long, currency: String = "NGN"): String {
        val code = currency.uppercase(Locale.US)
        val units = minorUnits(code)
        val fractionDigits = if (code in NO_DECIMAL_DISPLAY) 0 else units
        val pattern = if (fractionDigits == 0) "#,##0" else "#,##0." + "0".repeat(fractionDigits)
        val format = DecimalFormat(pattern, DecimalFormatSymbols(Locale.US)).apply { roundingMode = RoundingMode.HALF_UP }
        val grouped = format.format(BigDecimal(minor).movePointLeft(units))
        return if (code == "NGN") "₦$grouped" else "$code $grouped"
    }

    fun convertAndFormat(minor: Long, fromCurrency: String, toCurrency: String, ratesToUsd: Map<String, Double>): String {
        val from = fromCurrency.uppercase(Locale.US)
        val to = toCurrency.uppercase(Locale.US)
        if (from == to) return format(minor, from)

        val fromRate = ratesToUsd[from] ?: 1.0
        val toRate = ratesToUsd[to] ?: 1.0

        val fromUnits = minorUnits(from)
        val toUnits = minorUnits(to)

        val major = BigDecimal(minor).movePointLeft(fromUnits)
        val usdMajor = major.divide(BigDecimal(fromRate), 6, RoundingMode.HALF_UP)
        val targetMajor = usdMajor.multiply(BigDecimal(toRate)).setScale(toUnits, RoundingMode.HALF_UP)
        val targetMinor = targetMajor.movePointRight(toUnits).toLong()

        return format(targetMinor, to)
    }

    /**
     * "35,000", "₦35000", "35000.50" → minor units. Null for anything that is
     * not a positive amount — the form keeps its button disabled until then.
     */
    fun parsePositiveMinor(text: String, currency: String = "NGN"): Long? {
        val cleaned = text.filter { it.isDigit() || it == '.' }
        if (cleaned.isBlank() || cleaned.count { it == '.' } > 1) return null
        val value = cleaned.toBigDecimalOrNull() ?: return null
        if (value.signum() <= 0) return null
        val minor = value.movePointRight(minorUnits(currency)).setScale(0, RoundingMode.HALF_UP)
        if (minor > BigDecimal.valueOf(Long.MAX_VALUE)) return null
        return minor.toLong().takeIf { it > 0 }
    }
}
