package ng.name.bizz.app

import android.app.Application
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import ng.name.bizz.BuildConfig
import ng.name.bizz.app.data.api.BizzApi
import ng.name.bizz.app.data.config.RemoteConfigStore
import ng.name.bizz.app.data.local.FavoritesStore
import ng.name.bizz.app.data.session.SessionStore
import ng.name.bizz.app.data.session.SignInCoordinator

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
    val favorites by lazy { FavoritesStore(app) }
    val themeStore by lazy { ng.name.bizz.app.data.local.ThemeStore(app) }
    val api by lazy { BizzApi(baseUrl, session) }
    val signIn by lazy { SignInCoordinator(api, session) }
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

        val workRequest = androidx.work.PeriodicWorkRequestBuilder<ng.name.bizz.app.worker.EnquiryPollWorker>(
            15, java.util.concurrent.TimeUnit.MINUTES
        ).build()
        androidx.work.WorkManager.getInstance(this).enqueueUniquePeriodicWork(
            "bizz_enquiry_poll",
            androidx.work.ExistingPeriodicWorkPolicy.KEEP,
            workRequest
        )
    }
}
