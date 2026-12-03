package ng.name.bizz.app.ui.screens.vendor

import android.content.Intent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CardGiftcard
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.filled.Videocam
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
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
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import ng.name.bizz.app.AppContainer
import ng.name.bizz.app.ads.AdMobIds
import ng.name.bizz.app.ads.AdMobManager
import ng.name.bizz.app.data.api.PointLedgerItem
import ng.name.bizz.app.data.api.PointsSummary
import ng.name.bizz.app.ui.components.BizzTopBar
import ng.name.bizz.app.ui.components.ErrorState
import ng.name.bizz.app.ui.components.LoadingState
import ng.name.bizz.app.ui.components.UiState
import ng.name.bizz.app.ui.theme.BizzOrange

class PointsHubViewModel(private val container: AppContainer) : ViewModel() {
    private val _state = MutableStateFlow<UiState<PointsSummary>>(UiState.Loading)
    val state: StateFlow<UiState<PointsSummary>> = _state.asStateFlow()

    private val _referralInput = MutableStateFlow("")
    val referralInput: StateFlow<String> = _referralInput.asStateFlow()

    init {
        load()
    }

    fun load() {
        viewModelScope.launch {
            _state.value = UiState.Loading
            runCatching { container.api.pointsSummary() }
                .onSuccess { _state.value = UiState.Success(it) }
                .onFailure { _state.value = UiState.Error(it.message ?: "Could not load points") }
        }
    }

    fun claimDaily(onSuccess: (Int) -> Unit) {
        viewModelScope.launch {
            runCatching { container.api.claimDailyCheckin() }
                .onSuccess { res ->
                    if (res.claimed) {
                        onSuccess(res.awarded)
                        load()
                    }
                }
        }
    }

    fun watchAd(activity: android.app.Activity, onAwarded: (Int) -> Unit) {
        AdMobManager.showRewarded(
            activity,
            onRewarded = {
                viewModelScope.launch {
                    runCatching { container.api.rewardAd(AdMobIds.REWARDED) }
                        .onSuccess { res ->
                            onAwarded(res.awarded)
                            load()
                        }
                }
            },
        )
    }

    fun watchBonusAd(activity: android.app.Activity, onAwarded: (Int) -> Unit) {
        AdMobManager.showRewardedInterstitial(
            activity,
            onRewarded = {
                viewModelScope.launch {
                    runCatching { container.api.rewardAd(AdMobIds.REWARDED_INTERSTITIAL) }
                        .onSuccess { res ->
                            onAwarded(res.awarded)
                            load()
                        }
                }
            },
        )
    }

    fun setReferralInput(s: String) {
        _referralInput.value = s
    }

    fun applyReferral(onResult: (Boolean, String?) -> Unit) {
        val code = _referralInput.value.trim()
        if (code.isEmpty()) return
        viewModelScope.launch {
            runCatching { container.api.applyReferral(code) }
                .onSuccess {
                    _referralInput.value = ""
                    onResult(true, "Referral applied successfully! +50 points")
                    load()
                }
                .onFailure { onResult(false, it.message ?: "Invalid referral code") }
        }
    }
}

@Composable
fun PointsHubScreen(container: AppContainer, onBack: () -> Unit) {
    val viewModel: PointsHubViewModel = viewModel(factory = viewModelFactory { initializer { PointsHubViewModel(container) } })
    val state by viewModel.state.collectAsStateWithLifecycle()
    val referralInput by viewModel.referralInput.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val activity = context as? android.app.Activity
    var message by remember { mutableStateOf<String?>(null) }

    Column(Modifier.fillMaxSize().imePadding().navigationBarsPadding()) {
        BizzTopBar("Points & Rewards", onBack)
        when (val s = state) {
            is UiState.Loading -> LoadingState()
            is UiState.Error -> ErrorState(s.message) { viewModel.load() }
            is UiState.Success -> {
                val data = s.data
                LazyColumn(
                    Modifier.fillMaxSize().padding(16.dp),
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
                                Text("Spend points on boosting your products to the top of search.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 8.dp))
                            }
                        }
                    }

                    item {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            Button(
                                onClick = {
                                    viewModel.claimDaily { awarded -> message = "Claimed +$awarded daily points!" }
                                },
                                modifier = Modifier.weight(1f),
                                shape = RoundedCornerShape(14.dp),
                            ) {
                                Icon(Icons.Default.CardGiftcard, contentDescription = null, modifier = Modifier.size(18.dp))
                                Text("Daily Check-in (+10)", modifier = Modifier.padding(start = 8.dp))
                            }
                            if (activity != null) {
                                Button(
                                    onClick = {
                                        viewModel.watchAd(activity) { awarded -> message = "Watched ad! +$awarded points" }
                                    },
                                    modifier = Modifier.weight(1f),
                                    shape = RoundedCornerShape(14.dp),
                                ) {
                                    Icon(Icons.Default.Videocam, contentDescription = null, modifier = Modifier.size(18.dp))
                                    Text("Watch Ad (+15)", modifier = Modifier.padding(start = 8.dp))
                                }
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

                    data.referralCode?.let { code ->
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
                                            val clipboard = context.getSystemService(android.content.Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager
                                            clipboard.setPrimaryClip(android.content.ClipData.newPlainText("Referral Code", code))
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

                    message?.let { msg ->
                        item {
                            Surface(color = MaterialTheme.colorScheme.primaryContainer, shape = RoundedCornerShape(8.dp)) {
                                Text(msg, modifier = Modifier.padding(12.dp), color = MaterialTheme.colorScheme.onPrimaryContainer)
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
