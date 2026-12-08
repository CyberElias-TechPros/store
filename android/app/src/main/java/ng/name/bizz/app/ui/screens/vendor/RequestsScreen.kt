package ng.name.bizz.app.ui.screens.vendor

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.ChatBubbleOutline
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.launch
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import ng.name.bizz.app.AppContainer
import ng.name.bizz.app.data.api.VendorRequest
import ng.name.bizz.app.ui.components.EmptyState
import ng.name.bizz.app.ui.components.ErrorState
import ng.name.bizz.app.ui.components.LoadingState
import ng.name.bizz.app.ui.components.LogoHeader
import ng.name.bizz.app.ui.components.TaskPanel
import ng.name.bizz.app.ui.components.UiState
import ng.name.bizz.app.ui.screens.LoadViewModel
import ng.name.bizz.app.ui.theme.OnWhatsAppGreen
import ng.name.bizz.app.ui.theme.WhatsAppGreen
import ng.name.bizz.app.util.Dates
import ng.name.bizz.app.util.Links

/**
 * The vendor's inbox.
 *
 * Every "Chat to buy" tap leaves a row, and the vendor's only sight of one used
 * to be a counter on the account screen. A lead decays in hours: the buyer is
 * holding their phone now, and tomorrow they have bought from somebody else. So
 * this is not a log — it is a list of people to answer, newest first, each with
 * a button that opens WhatsApp with the reply already written and the item
 * already named.
 *
 * Not an order list, and it must not look like one. The platform never sees the
 * chat, so it does not know whether anything was sold. Inventing a status here
 * would give the vendor a dashboard of guesses.
 */
class RequestsViewModel(container: AppContainer) : LoadViewModel<List<VendorRequest>>() {
    private val api = container.api
    override suspend fun fetch(): List<VendorRequest> = api.vendorRequests()
}

@Composable
fun RequestsScreen(container: AppContainer, onBack: () -> Unit) {
    val viewModel: RequestsViewModel =
        viewModel(factory = viewModelFactory { initializer { RequestsViewModel(container) } })
    val state by viewModel.state.collectAsStateWithLifecycle()
    val context = LocalContext.current

    LaunchedEffect(Unit) { viewModel.load() }

    Column(Modifier.fillMaxSize()) {
        LogoHeader(
            title = "Requests",
            actions = {
                IconButton(onClick = onBack) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                }
            },
        )
        TaskPanel(
            "SELLER INBOX", "Recorded enquiries", "A link open is not a confirmed sale or a chat reply.",
            modifier = Modifier.padding(horizontal = 16.dp),
        )
        when (val requests = state) {
            UiState.Loading -> LoadingState()
            is UiState.Error -> ErrorState(
                requests.message,
                requests.offline,
                onRetry = { viewModel.load(force = true) },
            )
            is UiState.Success -> {
                if (requests.data.isEmpty()) {
                    EmptyState(
                        title = "No requests yet",
                        body = "Recorded WhatsApp enquiries for your listings will appear here.",
                        icon = Icons.Default.ChatBubbleOutline,
                    )
                } else {
                    LazyColumn(
                        Modifier.fillMaxSize().navigationBarsPadding().padding(horizontal = 16.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                        contentPadding = androidx.compose.foundation.layout.PaddingValues(vertical = 12.dp),
                    ) {
                        items(requests.data, key = { it.id }) { request ->
                            Card(
                                Modifier.fillMaxWidth(),
                                shape = MaterialTheme.shapes.medium,
                                colors = CardDefaults.cardColors(
                                    containerColor = MaterialTheme.colorScheme.surfaceContainerLowest,
                                ),
                            ) {
                                Column(
                                    Modifier.padding(14.dp),
                                    verticalArrangement = Arrangement.spacedBy(8.dp),
                                ) {
                                    Row(
                                        Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.Top,
                                    ) {
                                        Column(Modifier.weight(1f)) {
                                            Text(
                                                request.productName ?: "A removed listing",
                                                style = MaterialTheme.typography.titleSmall,
                                                maxLines = 2,
                                            )
                                            Text(
                                                buildString {
                                                    append(Dates.timeAgo(request.createdAt) ?: "just now")
                                                    (request.source?.takeUnless { it == "unknown" || it == "external" } ?: request.referrerHost)?.let { append(" · via $it") }
                                                },
                                                style = MaterialTheme.typography.bodySmall,
                                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                            )
                                        }
                                    }
                                    if (request.replyUrl != null) {
                                        Button(
                                            onClick = { Links.open(context, request.replyUrl) },
                                            modifier = Modifier.fillMaxWidth().height(42.dp),
                                            shape = RoundedCornerShape(50),
                                            colors = ButtonDefaults.buttonColors(
                                                containerColor = WhatsAppGreen,
                                                contentColor = OnWhatsAppGreen,
                                            ),
                                        ) {
                                            Icon(
                                                Icons.Default.ChatBubbleOutline,
                                                contentDescription = null,
                                                modifier = Modifier.height(16.dp),
                                            )
                                            Text(
                                                "  Reply on WhatsApp",
                                                style = MaterialTheme.typography.labelLarge,
                                            )
                                        }
                                    } else {
                                        Text(
                                            "Fix your WhatsApp number in Shop settings to reply.",
                                            style = MaterialTheme.typography.bodySmall,
                                            color = MaterialTheme.colorScheme.error,
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
