package ng.name.bizz.app.ads

import android.app.Activity
import android.content.Context
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.viewinterop.AndroidView
import com.google.android.gms.ads.AdRequest
import com.google.android.gms.ads.AdSize
import com.google.android.gms.ads.AdView
import com.google.android.gms.ads.LoadAdError
import com.google.android.gms.ads.MobileAds
import com.google.android.gms.ads.interstitial.InterstitialAd
import com.google.android.gms.ads.interstitial.InterstitialAdLoadCallback
import com.google.android.gms.ads.rewarded.RewardedAd
import com.google.android.gms.ads.rewarded.RewardedAdLoadCallback

object AdMobIds {
    const val APP_ID = "ca-app-pub-5010473500037610~1661892727"
    const val BANNER = "ca-app-pub-5010473500037610/7490640760"
    const val NATIVE = "ca-app-pub-5010473500037610/8935743088"
    const val INTERSTITIAL = "ca-app-pub-5010473500037610/2292502014"
    const val APP_OPEN = "ca-app-pub-5010473500037610/2002510366"
    const val REWARDED = "ca-app-pub-5010473500037610/7728607624"
    const val REWARDED_INTERSTITIAL = "ca-app-pub-5010473500037610/9807252887"
}

object AdMobManager {
    @Volatile
    private var initialized = false

    fun init(context: Context) {
        if (initialized) return
        initialized = true
        MobileAds.initialize(context.applicationContext) {}
    }

    fun showRewarded(activity: Activity, onRewarded: () -> Unit, onFailed: () -> Unit = {}) {
        RewardedAd.load(
            activity,
            AdMobIds.REWARDED,
            AdRequest.Builder().build(),
            object : RewardedAdLoadCallback() {
                override fun onAdLoaded(ad: RewardedAd) {
                    ad.show(activity) { onRewarded() }
                }

                override fun onAdFailedToLoad(error: LoadAdError) {
                    onFailed()
                }
            },
        )
    }

    fun showInterstitial(activity: Activity) {
        InterstitialAd.load(
            activity,
            AdMobIds.INTERSTITIAL,
            AdRequest.Builder().build(),
            object : InterstitialAdLoadCallback() {
                override fun onAdLoaded(ad: InterstitialAd) {
                    ad.show(activity)
                }

                override fun onAdFailedToLoad(error: LoadAdError) = Unit
            },
        )
    }
}

@Composable
fun AdBanner(modifier: Modifier = Modifier) {
    AndroidView(
        modifier = modifier.fillMaxWidth(),
        factory = { context ->
            AdMobManager.init(context)
            AdView(context).apply {
                setAdSize(AdSize.BANNER)
                adUnitId = AdMobIds.BANNER
                loadAd(AdRequest.Builder().build())
            }
        },
    )
}
