package ng.name.bizz.app

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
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

    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        AdMobManager.showAppOpen(this)
        handleIntent(intent)
        setContent {
            val deepLink by pendingDeepLink.collectAsState()
            BizzApp(
                container = container,
                deepLink = deepLink,
                onDeepLinkConsumed = { pendingDeepLink.value = null },
            )
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleIntent(intent)
    }

    private fun handleIntent(intent: Intent?) {
        DeepLink.parse(intent?.data)?.let { pendingDeepLink.value = it }
    }
}
