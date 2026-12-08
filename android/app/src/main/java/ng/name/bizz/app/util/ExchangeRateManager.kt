package ng.name.bizz.app.util

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.URL

object ExchangeRateManager {
    @Volatile
    private var cachedRates: Map<String, Double>? = null
    @Volatile
    private var lastFetchedTime = 0L
    private const val CACHE_TTL_MS = 6 * 60 * 60 * 1000L // 6 hours

    suspend fun getRates(): Map<String, Double> = withContext(Dispatchers.IO) {
        val now = System.currentTimeMillis()
        cachedRates?.let { if (now - lastFetchedTime < CACHE_TTL_MS) return@withContext it }

        try {
            val response = URL("https://open.er-api.com/v6/latest/USD").readText()
            val json = JSONObject(response)
            val ratesObj = json.optJSONObject("rates")
            if (ratesObj != null) {
                val map = mutableMapOf<String, Double>()
                for (key in ratesObj.keys()) {
                    map[key] = ratesObj.getDouble(key)
                }
                cachedRates = map
                lastFetchedTime = now
                return@withContext map
            }
        } catch (_: Exception) {}

        // Fallback default rates if offline
        return@withContext cachedRates ?: mapOf(
            "USD" to 1.0,
            "NGN" to 1550.0,
            "EUR" to 0.95,
            "GBP" to 0.80,
            "GHS`" to 15.0,
            "KES" to 130.0,
            "ZAR" to 18.0,
            "CAD" to 1.4,
            "AED" to 3.67,
            "XOF" to 620.0,
        )
    }
}
