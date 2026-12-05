package ng.name.bizz.app

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import ng.name.bizz.app.data.local.FcmTokenStore

/**
 * Handles incoming FCM messages. When a push arrives while the app is in the
 * background, the system shows the notification automatically via the
 * notification channel defined here. When the app is foregrounded, we show
 * the notification ourselves so the vendor sees it immediately.
 */
class BizzFirebaseMessagingService : FirebaseMessagingService() {

    override fun onNewToken(token: String) {
        super.onNewToken(token)
        val store = FcmTokenStore(applicationContext)
        // CoroutineScope isn't available here; launch on Dispatchers.IO.
        kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.Dispatchers.IO).launch {
            store.saveToken(token)
            runCatching {
                ng.name.bizz.app.data.api.BizzApi(
                    buildConfigBaseUrl(),
                    ng.name.bizz.app.data.session.SessionStore(applicationContext)
                ).registerFcmToken(token)
            }
        }
    }

    override fun onMessageReceived(message: RemoteMessage) {
        super.onMessageReceived(message)
        val notification = message.notification
        if (notification != null) {
            showNotification(notification.title ?: "New Bizz Enquiry", notification.body ?: "You have a new enquiry")
        }
    }

    private fun showNotification(title: String, body: String) {
        val channelId = "bizz_fcm_push"
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                channelId,
                "Bizz Push Notifications",
                NotificationManager.IMPORTANCE_HIGH
            ).apply { description = "Push notifications for new vendor enquiries" }
            val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            manager.createNotificationChannel(channel)
        }
        val builder = NotificationCompat.Builder(applicationContext, channelId)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(title)
            .setContentText(body)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)

        NotificationManagerCompat.from(applicationContext).notify(1002, builder.build())
    }

    private fun buildConfigBaseUrl(): String {
        // Read BASE_URL from BuildConfig without depending on the generated class
        // in this service context.
        return try {
            val clazz = Class.forName("ng.name.bizz.BuildConfig")
            val field = clazz.getField("BASE_URL")
            field.get(null) as String
        } catch (_: Exception) {
            "https://bizz.name.ng"
        }
    }
}
