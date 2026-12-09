package ng.name.bizz.app.util

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.browser.customtabs.CustomTabsIntent

/**
 * External destinations open in a Custom Tab, not a WebView: WhatsApp's
 * tracked link (`/go/whatsapp/<token>`) 302s into the WhatsApp app from
 * there, and policy pages get the user's real browser session and password
 * manager. Nothing in Bizz needs an embedded browser.
 */
object Links {
    fun open(context: Context, url: String) {
        val intent = CustomTabsIntent.Builder()
            .setShowTitle(true)
            .build()
        intent.launchUrl(context, Uri.parse(url))
    }

    fun shareLink(context: Context, title: String, url: String, detail: String? = null) {
        val message = listOfNotNull(title, detail, url).joinToString("\n")
        share(context, message, title)
    }

    fun share(context: Context, text: String, subject: String? = null) {
        val send = Intent(Intent.ACTION_SEND)
            .setType("text/plain")
            .putExtra(Intent.EXTRA_TEXT, text)
        if (subject != null) send.putExtra(Intent.EXTRA_SUBJECT, subject)
        context.startActivity(Intent.createChooser(send, subject).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }
}
