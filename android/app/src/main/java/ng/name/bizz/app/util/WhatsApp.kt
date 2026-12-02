package ng.name.bizz.app.util

/**
 * Store-level chat (no product to attribute): a plain `wa.me` link, with the
 * same message shape as the website's store page. Product chats go through the
 * server's tracked link instead — see `ProductDetail.whatsapp`.
 */
fun whatsappStoreUrl(e164: String, storeTitle: String, storeUrl: String): String? {
    val digits = e164.filter { it.isDigit() }
    if (digits.length !in 8..15) return null
    val message = "Hello! I found your store $storeTitle on Bizz:\n$storeUrl\n\nAre you open for orders today?"
    return "https://wa.me/$digits?text=${java.net.URLEncoder.encode(message, "UTF-8")}"
}
