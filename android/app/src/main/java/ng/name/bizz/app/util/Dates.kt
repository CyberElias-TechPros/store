package ng.name.bizz.app.util

import android.text.format.DateUtils
import java.text.ParseException
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

/** ISO-8601 helpers without java.time (minSdk 24 predates it). */
object Dates {
    private val PATTERNS = listOf("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", "yyyy-MM-dd'T'HH:mm:ss'Z'", "yyyy-MM-dd'T'HH:mm:ss.SSSXXX", "yyyy-MM-dd'T'HH:mm:ssXXX")

    fun parseIso(value: String?): Long? {
        if (value.isNullOrBlank()) return null
        for (pattern in PATTERNS) {
            val format = SimpleDateFormat(pattern, Locale.US)
            if (!pattern.endsWith("XXX")) format.timeZone = TimeZone.getTimeZone("UTC")
            try {
                return format.parse(value)?.time
            } catch (_: ParseException) {
                // try the next pattern
            }
        }
        return null
    }

    /** "3 hours ago" — the same `timeAgo` idea the storefront uses. */
    fun timeAgo(value: String?, now: Long = System.currentTimeMillis()): String? {
        val time = parseIso(value) ?: return null
        return DateUtils.getRelativeTimeSpanString(time, now, DateUtils.MINUTE_IN_MILLIS).toString()
    }
}
