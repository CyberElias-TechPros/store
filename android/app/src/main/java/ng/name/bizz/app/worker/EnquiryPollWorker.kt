package ng.name.bizz.app.worker

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import ng.name.bizz.app.BizzApplication

class EnquiryPollWorker(
    appContext: Context,
    workerParams: WorkerParameters,
) : CoroutineWorker(appContext, workerParams) {

    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        try {
            val app = applicationContext as? BizzApplication ?: return@withContext Result.success()
            val container = app.container
            if (container.session.tokenBlocking() == null) {
                return@withContext Result.success()
            }

            val me = runCatching { container.api.me() }.getOrNull() ?: return@withContext Result.success()
            val recentEnquiries = me.totals.recentEnquiries
            if (recentEnquiries.isNotEmpty()) {
                val latest = recentEnquiries.first()
                createNotificationChannel()
                showNotification(
                    "New Bizz Enquiry!",
                    latest.productName?.let { "New chat about '$it'" } ?: "You have a new enquiry on your store.",
                )
            }
            Result.success()
        } catch (e: Exception) {
            Result.retry()
        }
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val name = "Bizz Enquiries"
            val descriptionText = "Notifications for new vendor enquiries"
            val importance = NotificationManager.IMPORTANCE_DEFAULT
            val channel = NotificationChannel(CHANNEL_ID, name, importance).apply {
                description = descriptionText
            }
            val notificationManager: NotificationManager =
                applicationContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            notificationManager.createNotificationChannel(channel)
        }
    }

    private fun showNotification(title: String, message: String) {
        val builder = NotificationCompat.Builder(applicationContext, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(title)
            .setContentText(message)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setAutoCancel(true)

        try {
            with(NotificationManagerCompat.from(applicationContext)) {
                notify(1001, builder.build())
            }
        } catch (_: SecurityException) {
        }
    }

    companion object {
        const val CHANNEL_ID = "bizz_enquiries_channel"
    }
}
