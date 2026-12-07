package ng.name.bizz.app.ui.screens.vendor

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
import androidx.compose.material.icons.filled.CardGiftcard
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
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
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import ng.name.bizz.app.AppContainer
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

    private val _busy = MutableStateFlow(false)
    val busy: StateFlow<Boolean> = _busy.asStateFlow()

    init { load() }

    fun load() {
        viewModelScope.launch {
            _state.value = UiState.Loading
            try {
                _state.value = UiState.Success(container.api.pointsSummary())
            } catch (error: Exception) {
                if (error is CancellationException) throw error
                _state.value = UiState.Error(error.message ?: "Couldn't load your points. Try again.")
            }
        }
    }

    private fun submit(onMessage: (String) -> Unit, request: suspend () -> String) {
        if (_busy.value) return
        _busy.value = true
        viewModelScope.launch {
            try {
                onMessage(request())
                load()
            } catch (error: Exception) {
                if (error is CancellationException) throw error
                onMessage(error.message ?: "Couldn't confirm the update. Try again.")
            } finally {
                _busy.value = false
            }
        }
    }

    fun claimDaily(onMessage: (String) -> Unit) = submit(onMessage) {
        val result = container.api.claimDailyCheckin()
        if (result.claimed) "Claimed +${result.awarded} daily points."
        else "Daily check-in already claimed today."
    }

    fun setReferralInput(value: String) { _referralInput.value = value.take(32) }

    fun applyReferral(onMessage: (String) -> Unit) {
        val code = _referralInput.value.trim()
        if (code.isEmpty()) return
        submit(onMessage) {
            val result = container.api.applyReferral(code)
            _referralInput.value = ""
            "Referral applied. +${result.awarded} points."
        }
    }

}

@Composable
fun PointsHubScreen(container: AppContainer, onBack: () -> Unit) {
    val viewModel: PointsHubViewModel = viewModel(factory = viewModelFactory { initializer { PointsHubViewModel(container) } })
    val state by viewModel.state.collectAsStateWithLifecycle()
    val referralInput by viewModel.referralInput.collectAsStateWithLifecycle()
    val busy by viewModel.busy.collectAsStateWithLifecycle()
    val context = LocalContext.current
    var message by remember { mutableStateOf<String?>(null) }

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
                                enabled = !busy,
                                modifier = Modifier.fillMaxWidth(),
                                shape = RoundedCornerShape(14.dp),
                            ) {
                                Icon(Icons.Default.CardGiftcard, contentDescription = null, modifier = Modifier.size(18.dp))
                                Text("Daily Check-in (+10 pts)", modifier = Modifier.padding(start = 8.dp))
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
                                        Button(enabled = !busy && referralInput.isNotBlank(), onClick = { viewModel.applyReferral { msg -> message = msg } }) {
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
