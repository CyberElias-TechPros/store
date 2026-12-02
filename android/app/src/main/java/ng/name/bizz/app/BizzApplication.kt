package ng.name.bizz.app

import android.app.Application
import ng.name.bizz.BuildConfig
import ng.name.bizz.app.data.api.BizzApi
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
    val api by lazy { BizzApi(baseUrl, session) }
    val signIn by lazy { SignInCoordinator(api, session) }
    val network by lazy { NetworkMonitor(app) }
}

class BizzApplication : Application() {
    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        container = AppContainer(this)
        // Warm the session token so the very first API call already carries it.
        container.session.loadAsync()
    }
}
