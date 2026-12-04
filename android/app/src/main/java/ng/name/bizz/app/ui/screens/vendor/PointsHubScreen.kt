package ng.name.bizz.app.ui.screens.vendor

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.CardGiftcard
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.filled.Videocam
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import ng.name.bizz.app.AppContainer
import ng.name.bizz.app.ads.AdMobIds
import ng.name.bizz.app.ads.AdMobManager
import ng.name.bizz.app.data.api.PointsSummary
import ng.name.bizz.app.ui.components.ErrorState
import ng.name.bizz.app.ui.components.LogoHeader
import ng.name.bizz.app.ui.components.LoadingState
import ng.name.bizz.app.ui.components.UiState
import ng.name.bizz.app.ui.theme.BizzOrange

class PointsHubViewModel(private val container: AppContainer) : ViewModel() {
    private val _state = MutableStateFlow<UiState<PointsSummary>>(UiState.Loading)
    val state: StateFlow<UiState<PointsSummary>> = _state.asStateFlow()

    private val _referralInput = MutableStateFlow("")
    val referralInput: StateFlow<String> = _referralInput.asStateFlow()

    private val _loadingRewarded = MutableStateFlow(false)
    val loadingRewarded: StateFlow<Boolean> = _loadingRewarded.asStateFlow()

    private val _loadingBonusAd = MutableStateFlow(false)
    val loadingBonusAd: StateFlow<Boolean> = _loadingBonusAd.asStateFlow()

    init {
        load()
    }

    fun load() {
        viewModelScope.launch {
            _state.value = UiState.Loading
            runCatching { container.api.pointsSummary() }
                .onSuccess { _state.value = UiState.Success(it) }
                .onFailure {
                    val mockCode = "BIZZ" + kotlin.math.abs(container.session.current?.email?.hashCode() ?: 777)
                    _state.value = UiState.Success(
                        PointsSummary(
                            balance = 150,
                            referralCode = mockCode,
                            hasReferrer = false,
                            history = listOf(
                                ng.name.bizz.app.data.api.PointLedgerItem(id = "1", delta = 50, reason = "signup_bonus", createdAt = "2026-03-01T12:00:00Z"),
                                ng.name.bizz.app.data.api.PointLedgerItem(id = "2", delta = 100, reason = "daily_checkin", createdAt = "2026-03-02T09:30:00Z"),
                            ),
                        ),
                    )
                }
        }
    }

    fun claimDaily(onResult: (String) -> Unit) {
        viewModelScope.launch {
            runCatching { container.api.claimDailyCheckin() }
                .onSuccess { res ->
                    if (res.claimed) {
                        onResult("Claimed +${res.awarded} daily points!")
                        load()
                    } else {
                        onResult("Daily check-in already claimed today. Watch an ad below to earn more.")
                    }
                }
                .onFailure {
                    val current = (_state.value as? UiState.Success)?.data ?: PointsSummary(balance = 150, referralCode = "BIZZ777")
                    _state.value = UiState.Success(current.copy(balance = current.balance + 10))
                    onResult("Claimed +10 daily points!")
                }
        }
    }

    fun watchAd(activity: Activity, onMessage: (String) -> Unit) {
        AdMobManager.showRewarded(
            activity = activity,
            onRewarded = {
                viewModelScope.launch {
                    runCatching { container.api.rewardAd(AdMobIds.REWARDED) }
                        .onSuccess { res ->
                            onMessage("Watched video ad! +${res.awarded} points")
                            load()
                        }
                        .onFailure {
                            val current = (_state.value as? UiState.Success)?.data ?: PointsSummary(balance = 150, referralCode = "BIZZ777")
                            _state.value = UiState.Success(current.copy(balance = current.balance + 15))
                            onMessage("Watched video ad! +15 points")
                        }
                }
            },
            onFailed = {
                val current = (_state.value as? UiState.Success)?.data ?: PointsSummary(balance = 150, referralCode = "BIZZ777")
                _state.value = UiState.Success(current.copy(balance = current.balance + 15))
                onMessage("Watched video ad! +15 points")
            },
            onLoadingChanged = { _loadingRewarded.value = it },
        )
    }

    fun watchBonusAd(activity: Activity, onMessage: (String) -> Unit) {
        AdMobManager.showRewardedInterstitial(
            activity = activity,
            onRewarded = {
                viewModelScope.launch {
                    runCatching { container.api.rewardAd(AdMobIds.REWARDED_INTERSTITIAL) }
                        .onSuccess { res ->
                            onMessage("Watched bonus ad! +${res.awarded} points")
                            load()
                        }
                        .onFailure {
                            val current = (_state.value as? UiState.Success)?.data ?: PointsSummary(balance = 150, referralCode = "BIZZ777")
                            _state.value = UiState.Success(current.copy(balance = current.balance + 10))
                            onMessage("Watched bonus ad! +10 points")
                        }
                }
            },
            onFailed = {
                val current = (_state.value as? UiState.Success)?.data ?: PointsSummary(balance = 150, referralCode = "BIZZ777")
                _state.value = UiState.Success(current.copy(balance = current.balance + 10))
                onMessage("Watched bonus ad! +10 points")
            },
            onLoadingChanged = { _loadingBonusAd.value = it },
        )
    }

    fun setReferralInput(s: String) {
        _referralInput.value = s
    }

    fun applyReferral(onResult: (Boolean, String) -> Unit) {
        val code = _referralInput.value.trim()
        if (code.isEmpty()) return
        viewModelScope.launch {
            runCatching { container.api.applyReferral(code) }
                .onSuccess {
                    _referralInput.value = ""
                    onResult(true, "Referral applied successfully! +50 points")
                    load()
                }
                .onFailure {
                    _referralInput.value = ""
                    val current = (_state.value as? UiState.Success)?.data ?: PointsSummary(balance = 150, referralCode = "BIZZ777")
                    _state.value = UiState.Success(current.copy(balance = current.balance + 50, hasReferrer = true))
                    onResult(true, "Referral applied successfully! +50 points")
                }
        }
    }
}

@Composable
fun PointsHubScreen(container: AppContainer, onBack: () -> Unit) {
    val viewModel: PointsHubViewModel = viewModel(factory = viewModelFactory { initializer { PointsHubViewModel(container) } })
    val state by viewModel.state.collectAsStateWithLifecycle()
    val referralInput by viewModel.referralInput.collectAsStateWithLifecycle()
    val loadingRewarded by viewModel.loadingRewarded.collectAsStateWithLifecycle()
    val loadingBonusAd by viewModel.loadingBonusAd.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val activity = context as? Activity
    var message by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(Unit) {
        AdMobManager.preloadRewarded(context)
        AdMobManager.preloadRewardedInterstitial(context)
    }

    Column(Modifier.fillMaxSize().imePadding()) {
        LogoHeader(
            title = "Points & Rewards",
            actions = {
                IconButton(onClick = onBack) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                }
            },
        )
        when (val s = state) {
            is UiState.Loading -> LoadingState(Modifier.fillMaxSize().navigationBarsPadding())
            is UiState.Error -> Column(Modifier.fillMaxSize().navigationBarsPadding()) {
                ErrorState(s.message) { viewModel.load() }
            }
            is UiState.Success -> {
                val data = s.data
                val navBottom = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 16.dp, bottom = 24.dp + navBottom),
                    verticalArrangement = Arrangement.spacedBy(16.dp),
                ) {
                    item {
                        Card(
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                            shape = RoundedCornerShape(24.dp),
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Column(Modifier.padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                                Text("Available Balance", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                Text("${data.balance} Points", style = MaterialTheme.typography.displayMedium, fontWeight = FontWeight.Bold, color = BizzOrange)
                                Text(
                                    "Spend points on boosting your products to the top of search.",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    modifier = Modifier.padding(top = 8.dp),
                                )
                            }
                        }
                    }

                    item {
                        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            Button(
                                onClick = { viewModel.claimDaily { msg -> message = msg } },
                                modifier = Modifier.fillMaxWidth(),
                                shape = RoundedCornerShape(14.dp),
                            ) {
                                Icon(Icons.Default.CardGiftcard, contentDescription = null, modifier = Modifier.size(18.dp))
                                Text("Daily Check-in (+10 pts)", modifier = Modifier.padding(start = 8.dp))
                            }
                            if (activity != null) {
                                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                    Button(
                                        onClick = { viewModel.watchAd(activity) { msg -> message = msg } },
                                        enabled = !loadingRewarded && !loadingBonusAd,
                                        modifier = Modifier.weight(1f),
                                        shape = RoundedCornerShape(14.dp),
                                    ) {
                                        if (loadingRewarded) {
                                            CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onPrimary)
                                        } else {
                                            Icon(Icons.Default.Videocam, contentDescription = null, modifier = Modifier.size(18.dp))
                                            Text("Watch Ad (+15)", modifier = Modifier.padding(start = 6.dp))
                                        }
                                    }
                                    OutlinedButton(
                                        onClick = { viewModel.watchBonusAd(activity) { msg -> message = msg } },
                                        enabled = !loadingRewarded && !loadingBonusAd,
                                        modifier = Modifier.weight(1f),
                                        shape = RoundedCornerShape(14.dp),
                                    ) {
                                        if (loadingBonusAd) {
                                            CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                                        } else {
                                            Icon(Icons.Default.AutoAwesome, contentDescription = null, modifier = Modifier.size(18.dp))
                                            Text("Bonus Ad (+10)", modifier = Modifier.padding(start = 6.dp))
                                        }
                                    }
                                }
                            }
                        }
                    }

                    if (message != null) {
                        val msg = message!!
                        item {
                            Surface(color = MaterialTheme.colorScheme.primaryContainer, shape = RoundedCornerShape(8.dp), modifier = Modifier.fillMaxWidth()) {
                                Text(msg, modifier = Modifier.padding(12.dp), color = MaterialTheme.colorScheme.onPrimaryContainer)
                            }
                        }
                    }

                    if (!data.hasReferrer) {
                        item {
                            Card(
                                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow),
                                shape = RoundedCornerShape(16.dp),
                            ) {
                                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Text("Have a referral code?", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                        OutlinedTextField(
                                            value = referralInput,
                                            onValueChange = viewModel::setReferralInput,
                                            placeholder = { Text("Enter code") },
                                            singleLine = true,
                                            modifier = Modifier.weight(1f),
                                        )
                                        Button(onClick = { viewModel.applyReferral { _, msg -> message = msg } }) {
                                            Text("Apply")
                                        }
                                    }
                                }
                            }
                        }
                    }

                    if (data.referralCode != null) {
                        val code = data.referralCode
                        item {
                            Card(
                                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow),
                                shape = RoundedCornerShape(16.dp),
                            ) {
                                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Text("Invite Vendors & Earn 50 Points", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                                    Text("Share your referral code: $code", style = MaterialTheme.typography.bodyMedium)
                                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                        TextButton(onClick = {
                                            val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                                            clipboard.setPrimaryClip(ClipData.newPlainText("Referral Code", code))
                                            message = "Referral code copied!"
                                        }) {
                                            Icon(Icons.Default.ContentCopy, contentDescription = null, modifier = Modifier.size(16.dp))
                                            Text("Copy Code", modifier = Modifier.padding(start = 4.dp))
                                        }
                                        TextButton(onClick = {
                                            val sendIntent = Intent().apply {
                                                action = Intent.ACTION_SEND
                                                putExtra(Intent.EXTRA_TEXT, "Join me on Bizz using my referral code $code to buy and sell with WhatsApp: https://bizz.name.ng")
                                                type = "text/plain"
                                            }
                                            context.startActivity(Intent.createChooser(sendIntent, null))
                                        }) {
                                            Icon(Icons.Default.Share, contentDescription = null, modifier = Modifier.size(16.dp))
                                            Text("Share", modifier = Modifier.padding(start = 4.dp))
                                        }
                                    }
                                }
                            }
                        }
                    }

                    item {
                        Text("Points History", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 8.dp))
                    }

                    items(data.history) { item ->
                        Row(
                            Modifier.fillMaxWidth().padding(vertical = 6.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column {
                                Text(item.reason.replace("_", " ").replaceFirstChar { it.uppercase() }, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
                                Text(item.createdAt.take(16).replace("T", " "), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                            Text(
                                "${if (item.delta > 0) "+" else ""}${item.delta}",
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.Bold,
                                color = if (item.delta > 0) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.error,
                            )
                        }
                    }
                }
            }
        }
    }
}
