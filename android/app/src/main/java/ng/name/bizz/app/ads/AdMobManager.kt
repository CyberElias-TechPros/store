package ng.name.bizz.app.ads

import android.app.Activity
import android.content.Context
import android.graphics.Color as AndroidColor
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import com.google.android.gms.ads.AdError
import com.google.android.gms.ads.AdListener
import com.google.android.gms.ads.AdLoader
import com.google.android.gms.ads.AdRequest
import com.google.android.gms.ads.AdSize
import com.google.android.gms.ads.AdView
import com.google.android.gms.ads.FullScreenContentCallback
import com.google.android.gms.ads.LoadAdError
import com.google.android.gms.ads.MobileAds
import com.google.android.gms.ads.appopen.AppOpenAd
import com.google.android.gms.ads.interstitial.InterstitialAd
import com.google.android.gms.ads.interstitial.InterstitialAdLoadCallback
import com.google.android.gms.ads.nativead.MediaView
import com.google.android.gms.ads.nativead.NativeAd
import com.google.android.gms.ads.nativead.NativeAdOptions
import com.google.android.gms.ads.nativead.NativeAdView
import com.google.android.gms.ads.rewarded.RewardedAd
import com.google.android.gms.ads.rewarded.RewardedAdLoadCallback
import com.google.android.gms.ads.rewardedinterstitial.RewardedInterstitialAd
import com.google.android.gms.ads.rewardedinterstitial.RewardedInterstitialAdLoadCallback
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import ng.name.bizz.app.ui.theme.BizzOrange
import java.util.concurrent.atomic.AtomicBoolean

object AdMobIds {
    val APP_ID: String get() = ng.name.bizz.BuildConfig.ADMOB_APP_ID
    val BANNER: String get() = ng.name.bizz.BuildConfig.ADMOB_BANNER
    val NATIVE: String get() = ng.name.bizz.BuildConfig.ADMOB_NATIVE
    val INTERSTITIAL: String get() = ng.name.bizz.BuildConfig.ADMOB_INTERSTITIAL
    val APP_OPEN: String get() = ng.name.bizz.BuildConfig.ADMOB_APP_OPEN
    val REWARDED: String get() = ng.name.bizz.BuildConfig.ADMOB_REWARDED
    val REWARDED_INTERSTITIAL: String get() = ng.name.bizz.BuildConfig.ADMOB_REWARDED_INTERSTITIAL
}

object AdMobManager {
    private val initialized = AtomicBoolean(false)

    @Volatile
    private var lastFullScreenAdAt = 0L

    @Volatile
    private var isShowingFullScreen = false

    private var completedContentViews = 0

    /** Full-screen ads are never shown closer together than 60s. */
    private const val MIN_FULLSCREEN_GAP_MS = 60_000L

    /** Show an interstitial every 3rd completed product/store/city view (subject to cooldown). */
    private const val INTERSTITIAL_FREQUENCY = 3

    /** AdMob App Open ads expire after 4 hours. */
    private const val APP_OPEN_MAX_AGE_MS = 4 * 60 * 60 * 1000L

    @Volatile
    private var cachedAppOpen: AppOpenAd? = null
    @Volatile
    private var appOpenLoadedAt = 0L
    @Volatile
    private var loadingAppOpen = false

    @Volatile
    private var cachedInterstitial: InterstitialAd? = null
    @Volatile
    private var loadingInterstitial = false

    @Volatile
    private var cachedRewarded: RewardedAd? = null
    @Volatile
    private var loadingRewarded = false

    @Volatile
    private var cachedRewardedInterstitial: RewardedInterstitialAd? = null
    @Volatile
    private var loadingRewardedInterstitial = false

    fun init(context: Context) {
        if (!initialized.compareAndSet(false, true)) return
        MobileAds.initialize(context.applicationContext) {}
    }

    /** Warm MobileAds + preload initial full-screen caches off the critical path. */
    fun initAsync(context: Context, scope: CoroutineScope) {
        val appContext = context.applicationContext
        scope.launch(Dispatchers.IO) {
            init(appContext)
        }
    }

    fun preloadAll(context: Context) {
        val appContext = context.applicationContext
        init(appContext)
        preloadAppOpen(appContext)
        preloadInterstitial(appContext)
    }

    fun preloadAppOpen(context: Context) {
        val appContext = context.applicationContext
        if (isAppOpenAvailable() || loadingAppOpen) return
        loadingAppOpen = true
        init(appContext)
        AppOpenAd.load(
            appContext,
            AdMobIds.APP_OPEN,
            AdRequest.Builder().build(),
            object : AppOpenAd.AppOpenAdLoadCallback() {
                override fun onAdLoaded(ad: AppOpenAd) {
                    cachedAppOpen = ad
                    appOpenLoadedAt = System.currentTimeMillis()
                    loadingAppOpen = false
                }

                override fun onAdFailedToLoad(error: LoadAdError) {
                    loadingAppOpen = false
                }
            },
        )
    }

    private fun isAppOpenAvailable(): Boolean {
        cachedAppOpen ?: return false
        val expired = System.currentTimeMillis() - appOpenLoadedAt >= APP_OPEN_MAX_AGE_MS
        if (expired) {
            cachedAppOpen = null
            return false
        }
        return true
    }

    /**
     * App-open ad for a *return* to the foreground, never on first launch.
     *
     * `resumedCount` is incremented on `onResume`; the first resume (`< 2`) skips
     * showing so a new user tapping the launcher icon always sees app content first.
     */
    fun showAppOpenIfDue(activity: Activity, resumedCount: Int) {
        val appContext = activity.applicationContext
        if (resumedCount < 2) {
            preloadAppOpen(appContext)
            return
        }
        if (activity.isFinishing || activity.isDestroyed) return
        if (isShowingFullScreen || !canShowFullScreen()) return

        val ad = if (isAppOpenAvailable()) cachedAppOpen else null
        if (ad == null) {
            preloadAppOpen(appContext)
            return
        }
        cachedAppOpen = null
        isShowingFullScreen = true
        ad.fullScreenContentCallback = object : FullScreenContentCallback() {
            override fun onAdDismissedFullScreenContent() {
                isShowingFullScreen = false
                lastFullScreenAdAt = System.currentTimeMillis()
                preloadAppOpen(appContext)
            }

            override fun onAdFailedToShowFullScreenContent(adError: AdError) {
                isShowingFullScreen = false
                preloadAppOpen(appContext)
            }

            override fun onAdShowedFullScreenContent() {
                lastFullScreenAdAt = System.currentTimeMillis()
            }
        }
        ad.show(activity)
    }

    private fun canShowFullScreen(): Boolean =
        System.currentTimeMillis() - lastFullScreenAdAt >= MIN_FULLSCREEN_GAP_MS

    fun preloadInterstitial(context: Context) {
        val appContext = context.applicationContext
        if (cachedInterstitial != null || loadingInterstitial) return
        loadingInterstitial = true
        init(appContext)
        InterstitialAd.load(
            appContext,
            AdMobIds.INTERSTITIAL,
            AdRequest.Builder().build(),
            object : InterstitialAdLoadCallback() {
                override fun onAdLoaded(ad: InterstitialAd) {
                    cachedInterstitial = ad
                    loadingInterstitial = false
                }

                override fun onAdFailedToLoad(error: LoadAdError) {
                    loadingInterstitial = false
                }
            },
        )
    }

    /**
     * Show a preloaded interstitial at a natural transition (leaving a viewed
     * product, store, or city page). Never loads on the spot and shows late
     * on another screen.
     */
    fun maybeShowInterstitial(activity: Activity) {
        val appContext = activity.applicationContext
        completedContentViews++
        if (completedContentViews % INTERSTITIAL_FREQUENCY != 0) {
            preloadInterstitial(appContext)
            return
        }
        if (activity.isFinishing || activity.isDestroyed) return
        if (isShowingFullScreen || !canShowFullScreen()) {
            preloadInterstitial(appContext)
            return
        }
        val ad = cachedInterstitial
        if (ad == null) {
            preloadInterstitial(appContext)
            return
        }
        cachedInterstitial = null
        isShowingFullScreen = true
        ad.fullScreenContentCallback = object : FullScreenContentCallback() {
            override fun onAdDismissedFullScreenContent() {
                isShowingFullScreen = false
                lastFullScreenAdAt = System.currentTimeMillis()
                preloadInterstitial(appContext)
            }

            override fun onAdFailedToShowFullScreenContent(adError: AdError) {
                isShowingFullScreen = false
                preloadInterstitial(appContext)
            }

            override fun onAdShowedFullScreenContent() {
                lastFullScreenAdAt = System.currentTimeMillis()
            }
        }
        ad.show(activity)
    }

    fun preloadRewarded(context: Context) {
        val appContext = context.applicationContext
        if (cachedRewarded != null || loadingRewarded) return
        loadingRewarded = true
        init(appContext)
        RewardedAd.load(
            appContext,
            AdMobIds.REWARDED,
            AdRequest.Builder().build(),
            object : RewardedAdLoadCallback() {
                override fun onAdLoaded(ad: RewardedAd) {
                    cachedRewarded = ad
                    loadingRewarded = false
                }

                override fun onAdFailedToLoad(error: LoadAdError) {
                    loadingRewarded = false
                }
            },
        )
    }

    fun showRewarded(
        activity: Activity,
        onRewarded: () -> Unit,
        onFailed: (String) -> Unit = {},
        onLoadingChanged: (Boolean) -> Unit = {},
    ) {
        val appContext = activity.applicationContext
        if (activity.isFinishing || activity.isDestroyed || isShowingFullScreen) {
            onFailed("Please wait for the current ad to finish.")
            return
        }
        init(appContext)
        val cached = cachedRewarded
        if (cached != null) {
            cachedRewarded = null
            displayRewarded(activity, appContext, cached, onRewarded, onFailed)
            return
        }
        onLoadingChanged(true)
        RewardedAd.load(
            activity,
            AdMobIds.REWARDED,
            AdRequest.Builder().build(),
            object : RewardedAdLoadCallback() {
                override fun onAdLoaded(ad: RewardedAd) {
                    onLoadingChanged(false)
                    if (activity.isFinishing || activity.isDestroyed) return
                    displayRewarded(activity, appContext, ad, onRewarded, onFailed)
                }

                override fun onAdFailedToLoad(error: LoadAdError) {
                    onLoadingChanged(false)
                    onFailed("No video ad available right now. Try again shortly.")
                }
            },
        )
    }

    private fun displayRewarded(
        activity: Activity,
        appContext: Context,
        ad: RewardedAd,
        onRewarded: () -> Unit,
        onFailed: (String) -> Unit,
    ) {
        isShowingFullScreen = true
        ad.fullScreenContentCallback = object : FullScreenContentCallback() {
            override fun onAdDismissedFullScreenContent() {
                isShowingFullScreen = false
                lastFullScreenAdAt = System.currentTimeMillis()
                preloadRewarded(appContext)
            }

            override fun onAdFailedToShowFullScreenContent(adError: AdError) {
                isShowingFullScreen = false
                preloadRewarded(appContext)
                onFailed("Could not display the video ad.")
            }

            override fun onAdShowedFullScreenContent() {
                lastFullScreenAdAt = System.currentTimeMillis()
            }
        }
        ad.show(activity) { onRewarded() }
    }

    fun preloadRewardedInterstitial(context: Context) {
        val appContext = context.applicationContext
        if (cachedRewardedInterstitial != null || loadingRewardedInterstitial) return
        loadingRewardedInterstitial = true
        init(appContext)
        RewardedInterstitialAd.load(
            appContext,
            AdMobIds.REWARDED_INTERSTITIAL,
            AdRequest.Builder().build(),
            object : RewardedInterstitialAdLoadCallback() {
                override fun onAdLoaded(ad: RewardedInterstitialAd) {
                    cachedRewardedInterstitial = ad
                    loadingRewardedInterstitial = false
                }

                override fun onAdFailedToLoad(error: LoadAdError) {
                    loadingRewardedInterstitial = false
                }
            },
        )
    }

    fun showRewardedInterstitial(
        activity: Activity,
        onRewarded: () -> Unit,
        onFailed: (String) -> Unit = {},
        onLoadingChanged: (Boolean) -> Unit = {},
    ) {
        val appContext = activity.applicationContext
        if (activity.isFinishing || activity.isDestroyed || isShowingFullScreen) {
            onFailed("Please wait for the current ad to finish.")
            return
        }
        init(appContext)
        val cached = cachedRewardedInterstitial
        if (cached != null) {
            cachedRewardedInterstitial = null
            displayRewardedInterstitial(activity, appContext, cached, onRewarded, onFailed)
            return
        }
        onLoadingChanged(true)
        RewardedInterstitialAd.load(
            activity,
            AdMobIds.REWARDED_INTERSTITIAL,
            AdRequest.Builder().build(),
            object : RewardedInterstitialAdLoadCallback() {
                override fun onAdLoaded(ad: RewardedInterstitialAd) {
                    onLoadingChanged(false)
                    if (activity.isFinishing || activity.isDestroyed) return
                    displayRewardedInterstitial(activity, appContext, ad, onRewarded, onFailed)
                }

                override fun onAdFailedToLoad(error: LoadAdError) {
                    onLoadingChanged(false)
                    onFailed("No bonus ad available right now. Try again shortly.")
                }
            },
        )
    }

    private fun displayRewardedInterstitial(
        activity: Activity,
        appContext: Context,
        ad: RewardedInterstitialAd,
        onRewarded: () -> Unit,
        onFailed: (String) -> Unit,
    ) {
        isShowingFullScreen = true
        ad.fullScreenContentCallback = object : FullScreenContentCallback() {
            override fun onAdDismissedFullScreenContent() {
                isShowingFullScreen = false
                lastFullScreenAdAt = System.currentTimeMillis()
                preloadRewardedInterstitial(appContext)
            }

            override fun onAdFailedToShowFullScreenContent(adError: AdError) {
                isShowingFullScreen = false
                preloadRewardedInterstitial(appContext)
                onFailed("Could not display the bonus ad.")
            }

            override fun onAdShowedFullScreenContent() {
                lastFullScreenAdAt = System.currentTimeMillis()
            }
        }
        ad.show(activity) { onRewarded() }
    }
}

/**
 * Anchored adaptive banner using [AdMobIds.BANNER]. Automatically sizes to the
 * current screen width for higher fill rate and eCPM than fixed 320x50 banners,
 * and destroys its [AdView] cleanly on dispose.
 */
@Composable
fun AdBanner(modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val density = LocalDensity.current
    val windowWidthPx = LocalWindowInfo.current.containerSize.width
    val screenWidthDp = with(density) { windowWidthPx.toDp().value.toInt() }.coerceAtLeast(320)
    val adView = remember(screenWidthDp) {
        AdMobManager.init(context)
        AdView(context).apply {
            setAdSize(
                AdSize.getCurrentOrientationAnchoredAdaptiveBannerAdSize(context, screenWidthDp),
            )
            adUnitId = AdMobIds.BANNER
            loadAd(AdRequest.Builder().build())
        }
    }
    DisposableEffect(adView) {
        onDispose { adView.destroy() }
    }
    Box(
        modifier = modifier.fillMaxWidth(),
        contentAlignment = Alignment.Center,
    ) {
        AndroidView(
            modifier = Modifier.fillMaxWidth(),
            factory = { adView },
        )
    }
}

/**
 * Native advanced ad card using [AdMobIds.NATIVE]. Binds icon, headline,
 * advertiser, body, media preview, and CTA button inside a Material 3 card,
 * collapsing to zero height until an ad actually loads.
 */
@Composable
fun NativeAdCard(modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val surfaceColor = MaterialTheme.colorScheme.surfaceContainerLowest
    val titleColor = MaterialTheme.colorScheme.onSurface.toArgb()
    val bodyColor = MaterialTheme.colorScheme.onSurfaceVariant.toArgb()
    val badgeBgColor = MaterialTheme.colorScheme.secondaryContainer.toArgb()
    val badgeFgColor = MaterialTheme.colorScheme.onSecondaryContainer.toArgb()
    val ctaBgColor = BizzOrange.toArgb()

    var loadedAd by remember { mutableStateOf<NativeAd?>(null) }

    DisposableEffect(Unit) {
        AdMobManager.init(context)
        val loader = AdLoader.Builder(context, AdMobIds.NATIVE)
            .forNativeAd { nativeAd ->
                loadedAd?.destroy()
                loadedAd = nativeAd
            }
            .withNativeAdOptions(
                NativeAdOptions.Builder()
                    .setRequestMultipleImages(false)
                    .build(),
            )
            .withAdListener(
                object : AdListener() {
                    override fun onAdFailedToLoad(error: LoadAdError) = Unit
                },
            )
            .build()
        loader.loadAd(AdRequest.Builder().build())

        onDispose {
            loadedAd?.destroy()
            loadedAd = null
        }
    }

    val currentAd = loadedAd ?: return

    Card(
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(20.dp),
        colors = CardDefaults.cardColors(containerColor = surfaceColor),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
    ) {
        AndroidView(
            modifier = Modifier
                .fillMaxWidth()
                .padding(12.dp),
            factory = { ctx ->
                val dm = ctx.resources.displayMetrics
                fun dp(value: Int): Int =
                    TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value.toFloat(), dm).toInt()

                val adView = NativeAdView(ctx).apply {
                    layoutParams = ViewGroup.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                    )
                }

                val root = LinearLayout(ctx).apply {
                    orientation = LinearLayout.VERTICAL
                    layoutParams = ViewGroup.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                    )
                }

                val headerRow = LinearLayout(ctx).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                }

                val badge = TextView(ctx).apply {
                    text = "Ad"
                    textSize = 11f
                    setTypeface(null, Typeface.BOLD)
                    setTextColor(badgeFgColor)
                    setPadding(dp(8), dp(2), dp(8), dp(2))
                    background = GradientDrawable().apply {
                        setColor(badgeBgColor)
                        cornerRadius = dp(50).toFloat()
                    }
                }

                val advertiserView = TextView(ctx).apply {
                    textSize = 11f
                    setTextColor(bodyColor)
                    setPadding(dp(8), 0, 0, 0)
                    maxLines = 1
                    ellipsize = TextUtils.TruncateAt.END
                }

                headerRow.addView(badge)
                headerRow.addView(advertiserView)

                val topRow = LinearLayout(ctx).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                    setPadding(0, dp(10), 0, dp(8))
                }

                val iconView = ImageView(ctx).apply {
                    layoutParams = LinearLayout.LayoutParams(dp(44), dp(44)).apply {
                        marginEnd = dp(10)
                    }
                    scaleType = ImageView.ScaleType.CENTER_CROP
                }

                val textCol = LinearLayout(ctx).apply {
                    orientation = LinearLayout.VERTICAL
                    layoutParams = LinearLayout.LayoutParams(
                        0,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        1f,
                    )
                }

                val headlineView = TextView(ctx).apply {
                    textSize = 15f
                    setTypeface(null, Typeface.BOLD)
                    setTextColor(titleColor)
                    maxLines = 2
                    ellipsize = TextUtils.TruncateAt.END
                }

                val bodyView = TextView(ctx).apply {
                    textSize = 13f
                    setTextColor(bodyColor)
                    setPadding(0, dp(2), 0, 0)
                    maxLines = 2
                    ellipsize = TextUtils.TruncateAt.END
                }

                textCol.addView(headlineView)
                textCol.addView(bodyView)
                topRow.addView(iconView)
                topRow.addView(textCol)

                val mediaView = MediaView(ctx).apply {
                    layoutParams = LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        dp(150),
                    ).apply {
                        bottomMargin = dp(10)
                    }
                }

                val ctaView = Button(ctx).apply {
                    isAllCaps = false
                    textSize = 14f
                    setTypeface(null, Typeface.BOLD)
                    setTextColor(AndroidColor.WHITE)
                    background = GradientDrawable().apply {
                        setColor(ctaBgColor)
                        cornerRadius = dp(50).toFloat()
                    }
                    layoutParams = LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        dp(40),
                    )
                    setPadding(dp(16), 0, dp(16), 0)
                }

                root.addView(headerRow)
                root.addView(topRow)
                root.addView(mediaView)
                root.addView(ctaView)
                adView.addView(root)

                adView.advertiserView = advertiserView
                adView.iconView = iconView
                adView.headlineView = headlineView
                adView.bodyView = bodyView
                adView.mediaView = mediaView
                adView.callToActionView = ctaView

                adView
            },
            update = { adView ->
                (adView.headlineView as? TextView)?.text = currentAd.headline ?: ""

                val bodyText = currentAd.body
                (adView.bodyView as? TextView)?.apply {
                    text = bodyText ?: ""
                    visibility = if (bodyText.isNullOrBlank()) View.GONE else View.VISIBLE
                }

                val advertiserText = currentAd.advertiser ?: currentAd.store
                (adView.advertiserView as? TextView)?.apply {
                    text = advertiserText ?: ""
                    visibility = if (advertiserText.isNullOrBlank()) View.GONE else View.VISIBLE
                }

                val icon = currentAd.icon
                (adView.iconView as? ImageView)?.apply {
                    if (icon?.drawable != null) {
                        setImageDrawable(icon.drawable)
                        visibility = View.VISIBLE
                    } else {
                        visibility = View.GONE
                    }
                }

                val media = currentAd.mediaContent
                adView.mediaView?.apply {
                    if (media != null && (media.hasVideoContent() || currentAd.images.isNotEmpty())) {
                        mediaContent = media
                        visibility = View.VISIBLE
                    } else {
                        visibility = View.GONE
                    }
                }

                val ctaText = currentAd.callToAction
                (adView.callToActionView as? Button)?.apply {
                    text = ctaText ?: "Learn more"
                    visibility = if (ctaText.isNullOrBlank()) View.GONE else View.VISIBLE
                }

                adView.setNativeAd(currentAd)
            },
        )
    }
}
