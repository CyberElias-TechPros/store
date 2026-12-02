package ng.name.bizz.app.util

import java.math.BigDecimal
import java.math.RoundingMode
import java.text.DecimalFormat
import java.text.DecimalFormatSymbols
import java.util.Locale

/**
 * Integer minor units only, never floats — the same rule as the server
 * (`src/lib/domain/money.ts`). `format(3_500_000)` → "₦35,000", matching the
 * `priceLabel` the server sends, so a cached card and a fresh one look alike.
 */
object Money {
    private val NO_DECIMALS = setOf("NGN", "XOF", "XAF", "JPY")

    fun minorUnits(currency: String): Int = if (currency.uppercase(Locale.US) in NO_DECIMALS) 0 else 2

    fun format(minor: Long, currency: String = "NGN"): String {
        val code = currency.uppercase(Locale.US)
        val decimals = if (minorUnits(code) == 0) 0 else 2
        val pattern = if (decimals == 0) "#,##0" else "#,##0.00"
        val grouped = DecimalFormat(pattern, DecimalFormatSymbols(Locale.US)).format(BigDecimal(minor).movePointLeft(decimals))
        return if (code == "NGN") "₦$grouped" else "$code $grouped"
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
        return minor.toLong().takeIf { it > 0 && minor <= BigDecimal.valueOf(Long.MAX_VALUE) }
    }
}
