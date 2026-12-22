package ng.name.bizz.app

import android.app.Application
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import com.google.android.gms.tasks.Tasks
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import ng.name.bizz.BuildConfig
import ng.name.bizz.app.data.api.BizzApi
import ng.name.bizz.app.data.auth.EmailLinkStore
import ng.name.bizz.app.data.auth.FirebaseAuthRepository
import ng.name.bizz.app.data.config.RemoteConfigStore
import ng.name.bizz.app.data.local.FavoritesStore
import ng.name.bizz.app.data.local.FcmTokenStore
import ng.name.bizz.app.data.local.SearchHistoryStore
import ng.name.bizz.app.data.session.SessionStore
import ng.name.bizz.app.data.session.SignInCoordinator
import java.util.concurrent.TimeUnit

/**
 * Manual dependency container — one instance per process, reachable from any
 * Composable via `LocalContext.current.applicationContext as BizzApplication`.
 *
 * Deliberately no DI framework: the graph is four objects with no ambiguity,
 * and a build with fewer annotation processors is a build that fails less.
 */
class AppContainer(private val app: Application) {
    /** For image decoding and Custom Tabs; the Application context outlives any screen. */
    val appContext: android.content.Context get() = app

    val baseUrl: String = BuildConfig.BASE_URL
    val appLinkHost: String = BuildConfig.APP_LINK_HOST

    val session by lazy { SessionStore(app) }
    internal val inquiryBasket by lazy { ng.name.bizz.app.data.local.InquiryBasket() }
    internal val listingDrafts by lazy { ng.name.bizz.app.data.local.ListingDraftStore(app) }
    val favorites by lazy { FavoritesStore(app) }
    val themeStore by lazy { ng.name.bizz.app.data.local.ThemeStore(app) }
    val searchHistory by lazy { ng.name.bizz.app.data.local.SearchHistoryStore(app) }
    val fcmTokenStore by lazy { ng.name.bizz.app.data.local.FcmTokenStore(app) }
    val api by lazy { BizzApi(baseUrl, session) }

    /** Firebase Authentication — email/password, Google, and email link. */
    val firebaseAuth by lazy { FirebaseAuthRepository(app) }

    /** Remembers which address a Firebase sign-in link went to. */
    val emailLink by lazy { EmailLinkStore(app) }

    /**
     * Web OAuth client id for Google Sign-In, from the build (not committed).
     * Blank disables the Google button rather than failing at tap time.
     */
    val googleWebClientId: String = BuildConfig.GOOGLE_WEB_CLIENT_ID

    val signIn by lazy { SignInCoordinator(api, session, firebaseAuth, emailLink) }
    val network by lazy { NetworkMonitor(app) }

    /**
     * Process-lifetime scope for work that must outlive a screen: the config
     * refresh. SupervisorJob so one failure does not cancel the rest; `Main` is
     * safe because every call inside is a suspend function that switches its own
     * dispatcher via the API client.
     */
    val appScope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    val remoteConfig by lazy { RemoteConfigStore(app, api, appScope) }
}

class BizzApplication : Application() {
    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        container = AppContainer(this)
        // Warm the session token so the very first API call already carries it.
        container.session.loadAsync()
        // Read the cached config, then refresh in the background. Never blocks
        // the first frame — the UI starts on the values in `RemoteDefaults`.
        container.remoteConfig.start()
        // Warm MobileAds off the critical UI path so ads load quickly on return.
        ng.name.bizz.app.ads.AdMobManager.initAsync(this, container.appScope)

        // Firebase Cloud Messaging: register for push notifications and send
        // the FCM token to the backend so the vendor can receive real-time
        // enquiry alerts instead of only polling.
        try {
            FirebaseApp.initializeApp(this)
        } catch (_: Exception) {
        }
        container.appScope.launch(Dispatchers.IO) {
            try {
                if (FirebaseApp.getApps(this@BizzApplication).isNotEmpty()) {
                    val token: String? = Tasks.await<String>(FirebaseMessaging.getInstance().token)
                    if (!token.isNullOrBlank()) {
                        container.fcmTokenStore.saveToken(token)
                        runCatching { container.api.registerFcmToken(token) }
                    }
                }
            } catch (error: Exception) {
                android.util.Log.w("BizzApplication", "FCM token registration skipped or failed: ${error.message}")
            }
        }

        // A safety net: enquiries arrive by FCM push. Every 15 minutes this was 96
        // server requests a day per signed-in phone.
        val workRequest = PeriodicWorkRequestBuilder<ng.name.bizz.app.worker.EnquiryPollWorker>(
            6, TimeUnit.HOURS
        ).build()
        WorkManager.getInstance(this).enqueueUniquePeriodicWork(
            "bizz_enquiry_poll",
            ExistingPeriodicWorkPolicy.UPDATE,
            workRequest
        )
    }
}
