package ng.name.bizz.app.data.local

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import ng.name.bizz.app.util.Money

internal data class InquiryItem(
    val key: String,
    val title: String,
    val url: String,
    val priceMinor: Long,
    val currency: String,
    val quantity: Int = 1,
)

/** A temporary buyer shortlist, not a checkout, inventory reservation, or payment. */
internal class InquiryBasket {
    private val _stores = MutableStateFlow<Map<String, List<InquiryItem>>>(emptyMap())
    val stores = _stores.asStateFlow()

    fun add(store: String, item: InquiryItem) {
        _stores.update { stores ->
            val rows = stores[store].orEmpty()
            val prior = rows.firstOrNull { it.key == item.key }
            if (prior == null && rows.size >= 12) stores
            else if (prior != null) stores + (store to rows.map {
                if (it.key == item.key) item.copy(quantity = (it.quantity + 1).coerceAtMost(99)) else it
            }) else stores + (store to (rows + item))
        }
    }

    fun removeOne(store: String, key: String) {
        _stores.update { stores ->
            val rows = stores[store].orEmpty().mapNotNull {
                when {
                    it.key != key -> it
                    it.quantity > 1 -> it.copy(quantity = it.quantity - 1)
                    else -> null
                }
            }
            if (rows.isEmpty()) stores - store else stores + (store to rows)
        }
    }
}

internal fun inquiryMessage(items: List<InquiryItem>, storeUrl: String): String = buildString {
    appendLine("Hello! I'd like to ask about these items from your Bizz store:")
    items.forEachIndexed { index, item ->
        appendLine("${index + 1}. ${item.title} × ${item.quantity} — ${Money.format(item.priceMinor, item.currency)} each")
        appendLine(item.url)
    }
    val currency = items.map { it.currency }.distinct().singleOrNull()
    if (currency != null) {
        // Compute in arbitrary precision for defensive handling of a malformed catalogue response.
        val subtotal = items.fold(java.math.BigInteger.ZERO) { total, item ->
            total + item.priceMinor.toBigInteger() * item.quantity.toBigInteger()
        }
        if (subtotal.bitLength() < 63) appendLine("Estimated subtotal: ${Money.format(subtotal.toLong(), currency)} (before delivery)")
    }
    appendLine("Please confirm stock, current prices and delivery.")
    append(storeUrl)
}
