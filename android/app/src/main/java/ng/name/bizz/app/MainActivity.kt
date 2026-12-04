package ng.name.bizz.app

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.LaunchedEffect
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import kotlinx.coroutines.flow.MutableStateFlow
import ng.name.bizz.app.ads.AdMobManager
import ng.name.bizz.app.navigation.DeepLink

/**
 * The one activity. Everything else is Compose. Intents carry the deep links
 * the manifest claims (sign-in verification, product and store URLs); they
 * are parsed once and handed to [BizzApp], which routes them.
 */
class MainActivity : ComponentActivity() {
    private val container: AppContainer get() = (application as BizzApplication).container
    private val pendingDeepLink = MutableStateFlow<DeepLink?>(null)

    /**
     * How many times this Activity has been resumed.
     *
     * Used to keep app-open ads off the first launch: policy allows them on a
     * *return* to the app, not as the first thing a new user sees. Kept in the
     * Activity because it describes this Activity's lifecycle, not the process.
     */
    private var resumeCount = 0

    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()

        // The app-open ad is *not* loaded here. It is requested from `onResume`
        // through `showAppOpenIfDue`, which refuses on the first resume — the
        // previous `showAppOpen(this)` in onCreate put an ad in front of content
        // the user had not seen yet, which is against the app-open policy.

        // `savedInstanceState` restores the pending link across a config change
        // or process death. Without this, rotating the device while the sign-in
        // overlay is up re-ran `onCreate`, re-parsed the original launch intent,
        // and verified the same magic-link token a second time — the server had
        // already consumed it, so the user saw "link not valid" after rotating.
        pendingDeepLink.value =
            savedInstanceState?.getString(STATE_PENDING_LINK)?.let(DeepLink::parseForState)
                ?: DeepLink.parse(intent?.data)

        setContent {
            val deepLink by pendingDeepLink.collectAsState()
            LaunchedEffect(Unit) {
                // After the first frame: compose the app, then consider an ad.
                AdMobManager.showAppOpenIfDue(this@MainActivity, resumeCount)
            }
            BizzApp(
                container = container,
                deepLink = deepLink,
                onDeepLinkConsumed = { pendingDeepLink.value = null },
            )
        }
    }

    override fun onResume() {
        super.onResume()
        resumeCount++
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        pendingDeepLink.value?.let { outState.putString(STATE_PENDING_LINK, it.toStateString()) }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        // Required: `getIntent()` otherwise keeps returning the launch intent, so
        // anything that reads it later (and `onCreate` after a config change)
        // would re-handle the stale link.
        setIntent(intent)
        pendingDeepLink.value = DeepLink.parse(intent.data)
    }

    private companion object {
        const val STATE_PENDING_LINK = "pending_deep_link"
    }
}
