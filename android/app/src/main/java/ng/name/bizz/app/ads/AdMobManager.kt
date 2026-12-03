package ng.name.bizz.app.ads

import android.app.Activity
import android.content.Context
import android.widget.LinearLayout
import android.widget.TextView
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Card
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import com.google.android.gms.ads.AdLoader
import com.google.android.gms.ads.AdRequest
import com.google.android.gms.ads.AdSize
import com.google.android.gms.ads.AdView
import com.google.android.gms.ads.LoadAdError
import com.google.android.gms.ads.MobileAds
import com.google.android.gms.ads.appopen.AppOpenAd
import com.google.android.gms.ads.interstitial.InterstitialAd
import com.google.android.gms.ads.interstitial.InterstitialAdLoadCallback
import com.google.android.gms.ads.nativead.NativeAdView
import com.google.android.gms.ads.rewarded.RewardedAd
import com.google.android.gms.ads.rewarded.RewardedAdLoadCallback
import com.google.android.gms.ads.rewardedinterstitial.RewardedInterstitialAd
import com.google.android.gms.ads.rewardedinterstitial.RewardedInterstitialAdLoadCallback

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
    private var productViewsSinceInterstitial = 0

    fun init(context: Context) {
        if (initialized) return
        initialized = true
        MobileAds.initialize(context.applicationContext) {}
    }

    fun showAppOpen(activity: Activity) {
        init(activity)
        AppOpenAd.load(
            activity,
            AdMobIds.APP_OPEN,
            AdRequest.Builder().build(),
            object : AppOpenAd.AppOpenAdLoadCallback() {
                override fun onAdLoaded(ad: AppOpenAd) {
                    ad.show(activity)
                }

                override fun onAdFailedToLoad(error: LoadAdError) = Unit
            },
        )
    }

    fun showRewarded(activity: Activity, onRewarded: () -> Unit, onFailed: () -> Unit = {}) {
        init(activity)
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

    fun showRewardedInterstitial(activity: Activity, onRewarded: () -> Unit, onFailed: () -> Unit = {}) {
        init(activity)
        RewardedInterstitialAd.load(
            activity,
            AdMobIds.REWARDED_INTERSTITIAL,
            AdRequest.Builder().build(),
            object : RewardedInterstitialAdLoadCallback() {
                override fun onAdLoaded(ad: RewardedInterstitialAd) {
                    ad.show(activity) { onRewarded() }
                }

                override fun onAdFailedToLoad(error: LoadAdError) {
                    onFailed()
                }
            },
        )
    }

    fun maybeShowInterstitial(activity: Activity) {
        productViewsSinceInterstitial++
        if (productViewsSinceInterstitial % 4 != 0) return
        showInterstitial(activity)
    }

    fun showInterstitial(activity: Activity) {
        init(activity)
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

@Composable
fun NativeAdCard(modifier: Modifier = Modifier) {
    Card(modifier = modifier.fillMaxWidth().padding(vertical = 4.dp)) {
        AndroidView(
            modifier = Modifier.fillMaxWidth().padding(12.dp),
            factory = { context ->
                AdMobManager.init(context)
                val adView = NativeAdView(context)
                val container = LinearLayout(context).apply {
                    orientation = LinearLayout.VERTICAL
                }
                val badge = TextView(context).apply {
                    text = "Sponsored"
                    textSize = 11f
                }
                val headline = TextView(context).apply {
                    textSize = 15f
                }
                val body = TextView(context).apply {
                    textSize = 13f
                }
                container.addView(badge)
                container.addView(headline)
                container.addView(body)
                adView.addView(container)
                adView.headlineView = headline
                adView.bodyView = body

                AdLoader.Builder(context, AdMobIds.NATIVE)
                    .forNativeAd { nativeAd ->
                        headline.text = nativeAd.headline ?: ""
                        body.text = nativeAd.body ?: ""
                        adView.setNativeAd(nativeAd)
                    }
                    .build()
                    .loadAd(AdRequest.Builder().build())

                adView
            },
        )
    }
}
