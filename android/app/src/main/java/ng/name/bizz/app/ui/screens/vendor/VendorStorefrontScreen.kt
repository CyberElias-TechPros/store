package ng.name.bizz.app.ui.screens.vendor

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import kotlinx.coroutines.launch
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.OpenInNew
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.filled.Stars
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import ng.name.bizz.app.AppContainer
import ng.name.bizz.app.ads.NativeAdCard
import ng.name.bizz.app.ui.components.ChipRow
import ng.name.bizz.app.ui.components.ErrorState
import ng.name.bizz.app.ui.components.LogoHeader
import ng.name.bizz.app.ui.components.LoadingState
import ng.name.bizz.app.ui.components.ProductRow
import ng.name.bizz.app.ui.components.StockBadge
import ng.name.bizz.app.ui.components.UiState
import ng.name.bizz.app.ui.screens.account.AccountViewModel
import ng.name.bizz.app.ui.theme.BizzMonoSm
import ng.name.bizz.app.ui.theme.BizzNavy
import ng.name.bizz.app.ui.theme.BizzOrange
import ng.name.bizz.app.ui.theme.WhatsAppGreen
import ng.name.bizz.app.ui.components.VerifiedBadge
import ng.name.bizz.app.util.BiometricGate
import ng.name.bizz.app.util.BiometricHelper
import ng.name.bizz.app.util.Links
import ng.name.bizz.app.util.Money

@Composable
fun VendorStorefrontScreen(
    container: AppContainer,
    onBack: () -> Unit,
    onAddProduct: () -> Unit,
    onEditProduct: (String) -> Unit,
    onOpenPointsHub: () -> Unit = {},
) {
    val viewModel: AccountViewModel = viewModel(
        factory = viewModelFactory { initializer { AccountViewModel(container) } },
    )
    LaunchedEffect(Unit) { viewModel.load() }
    val state by viewModel.state.collectAsStateWithLifecycle()
    val context = LocalContext.current
    var filter by remember { mutableStateOf<String?>(null) }

    // Biometric lock: when enabled, vendor actions (add product, boost) require
    // fingerprint/face authentication before they can proceed.
    val gate = remember { BiometricGate() }
    val biometricLocked by container.themeStore.biometricLocked.collectAsStateWithLifecycle(initialValue = false)
    LaunchedEffect(biometricLocked) { gate.biometricLocked = biometricLocked }

    fun requireBiometric(onSuccess: () -> Unit) {
        if (!gate.requiresAuthentication()) {
            onSuccess()
            return
        }
        val activity = context as? androidx.fragment.app.FragmentActivity
        if (activity != null) {
            BiometricHelper.prompt(
                activity = activity,
                title = "Unlock Vendor Dashboard",
                subtitle = "Confirm your identity to access vendor tools",
                onSuccess = {
                    gate.markAuthenticated()
                    onSuccess()
                },
                onError = { err ->
                    android.widget.Toast.makeText(context, "Authentication failed: $err", android.widget.Toast.LENGTH_SHORT).show()
                },
            )
        }
    }

    when (val me = state.me) {
        UiState.Loading -> Column(Modifier.fillMaxSize().navigationBarsPadding()) { LogoHeader(title = "Storefront", actions = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back") } }); LoadingState() }
        is UiState.Error -> Column(Modifier.fillMaxSize().navigationBarsPadding()) {
            LogoHeader(title = "Storefront", actions = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back") } })
            ErrorState(me.message, me.offline, onRetry = { viewModel.load(force = true) })
        }
        is UiState.Success -> {
            val data = me.data
            val store = data.stores.firstOrNull()
            if (store == null) {
                Column(Modifier.fillMaxSize().navigationBarsPadding()) {
                    LogoHeader(title = "Storefront", actions = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back") } })
                    ErrorState("No store found", onRetry = onBack)
                }
                return
            }
            val storeUrl = "${container.baseUrl}/store/${store.slug}"
            val inStockCount = state.products.count { it.stockStatus == "in_stock" }
            val soldOutCount = state.products.count { it.stockStatus != "in_stock" }
            val filtered = when (filter) {
                "in_stock" -> state.products.filter { it.stockStatus == "in_stock" }
                "sold_out" -> state.products.filter { it.stockStatus != "in_stock" }
                else -> state.products
            }
            val scope = androidx.compose.runtime.rememberCoroutineScope()
            var boostingProductId by remember { mutableStateOf<String?>(null) }
            var boostResultMsg by remember { mutableStateOf<String?>(null) }

            if (boostingProductId != null) {
                AlertDialog(
                    onDismissRequest = { boostingProductId = null },
                    title = { Text("Boost Product 🚀") },
                    text = { Text("Promote this product to float it to the top of Home and Search.\n\n• Featured (24h): 50 pts\n• City Pin (7 days): 200 pts") },
                    confirmButton = {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            TextButton(onClick = {
                                val id = boostingProductId!!
                                boostingProductId = null
                                scope.launch(kotlinx.coroutines.Dispatchers.IO) {
                                    runCatching { container.api.boostProduct(id, "featured") }
                                        .onSuccess { res -> boostResultMsg = if (res.ok) "Boosted successfully! Balance: ${res.balance} pts" else "Boost failed" }
                                        .onFailure { boostResultMsg = it.message ?: "Boost error" }
                                }
                            }) { Text("Feature (50 pts)") }
                            TextButton(onClick = {
                                val id = boostingProductId!!
                                boostingProductId = null
                                scope.launch(kotlinx.coroutines.Dispatchers.IO) {
                                    runCatching { container.api.boostProduct(id, "city_pin") }
                                        .onSuccess { res -> boostResultMsg = if (res.ok) "City Pinned successfully! Balance: ${res.balance} pts" else "Boost failed" }
                                        .onFailure { boostResultMsg = it.message ?: "Boost error" }
                                }
                            }) { Text("City Pin (200 pts)") }
                        }
                    },
                    dismissButton = {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            TextButton(onClick = {
                                boostingProductId = null
                                onOpenPointsHub()
                            }) { Text("Earn free points") }
                            TextButton(onClick = { boostingProductId = null }) { Text("Cancel") }
                        }
                    },
                )
            }

            Column(
                Modifier
                    .fillMaxSize()
                    .verticalScroll(rememberScrollState()),
            ) {
                LogoHeader(
                    title = "Your storefront",
                    actions = {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            IconButton(onClick = onBack) {
                                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                            }
                            Surface(
                                onClick = onOpenPointsHub,
                                shape = RoundedCornerShape(50),
                                color = MaterialTheme.colorScheme.surfaceContainerLowest,
                                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                            ) {
                                Row(
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                                ) {
                                    Icon(Icons.Default.Stars, contentDescription = "Points Hub", tint = BizzOrange, modifier = Modifier.size(14.dp))
                                    Text("Points", style = MaterialTheme.typography.labelSmall)
                                }
                            }
                            Surface(
                                shape = RoundedCornerShape(50),
                                color = MaterialTheme.colorScheme.surfaceContainerLowest,
                                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                            ) {
                                Row(
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                                ) {
                                    Box(Modifier.size(8.dp).clip(CircleShape).background(WhatsAppGreen))
                                    Text("0% fee", style = MaterialTheme.typography.labelSmall)
                                }
                            }
                        }
                    },
                )

                Card(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp),
                    shape = RoundedCornerShape(20.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                    border = BorderStroke(2.dp, BizzNavy),
                ) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Row(
                            Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(4.dp),
                            ) {
                                Text(store.title, style = MaterialTheme.typography.headlineSmall)
                                if (store.isVerified) {
                                    VerifiedBadge()
                                }
                            }
                            Surface(shape = RoundedCornerShape(50), color = MaterialTheme.colorScheme.tertiaryContainer) {
                                Text(
                                    "Live",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onTertiaryContainer,
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
                                )
                            }
                        }
                        Surface(
                            onClick = { Links.open(context, storeUrl) },
                            shape = RoundedCornerShape(12.dp),
                            color = MaterialTheme.colorScheme.surfaceContainerLow,
                        ) {
                            Row(
                                Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 12.dp, vertical = 10.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                Text(
                                    storeUrl.removePrefix("https://"),
                                    style = BizzMonoSm,
                                    color = BizzNavy,
                                )
                                Icon(Icons.AutoMirrored.Filled.OpenInNew, contentDescription = "Open", tint = BizzNavy, modifier = Modifier.size(16.dp))
                            }
                        }
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedButton(
                                onClick = {
                                    val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                                    cm.setPrimaryClip(ClipData.newPlainText("Bizz Store Link", storeUrl))
                                },
                                shape = RoundedCornerShape(50),
                                border = BorderStroke(1.dp, BizzNavy),
                                modifier = Modifier.weight(1f).height(44.dp),
                            ) {
                                Icon(Icons.Default.ContentCopy, contentDescription = null, modifier = Modifier.size(16.dp), tint = BizzNavy)
                                Spacer(Modifier.size(6.dp))
                                Text("Copy link", color = BizzNavy)
                            }
                            Button(
                                onClick = { Links.share(context, "${store.title} on Bizz\n$storeUrl") },
                                shape = RoundedCornerShape(50),
                                colors = ButtonDefaults.buttonColors(containerColor = BizzOrange, contentColor = Color.White),
                                modifier = Modifier.weight(1f).height(44.dp),
                            ) {
                                Icon(Icons.Default.Share, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.size(6.dp))
                                Text("Share store")
                            }
                        }
                    }
                }

                Row(
                    Modifier
                        .fillMaxWidth()
                        .padding(16.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Card(
                        modifier = Modifier.weight(1f),
                        shape = RoundedCornerShape(20.dp),
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                    ) {
                        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text("Items live", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            Text("${data.totals.publishedCount}", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold)
                            Text("$inStockCount in stock · $soldOutCount sold out", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                    Card(
                        modifier = Modifier.weight(1f),
                        shape = RoundedCornerShape(20.dp),
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                    ) {
                        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text("WhatsApp link opens", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            Text("${data.totals.waClicks}", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold, color = WhatsAppGreen)
                            Text("${data.totals.viewCount} total views", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }

                EnquiryActivity(data.totals.viewCount, data.totals.waClicks, Modifier.padding(horizontal = 16.dp, vertical = 4.dp))

                NativeAdCard(modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp))

                Row(
                    Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp, vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Text("Your catalogue", style = MaterialTheme.typography.titleLarge)
                    Button(
                        onClick = { requireBiometric { onAddProduct() } },
                        shape = RoundedCornerShape(50),
                        colors = ButtonDefaults.buttonColors(containerColor = BizzOrange, contentColor = Color.White),
                        contentPadding = PaddingValues(horizontal = 14.dp, vertical = 6.dp),
                        modifier = Modifier.height(34.dp),
                    ) {
                        Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.size(4.dp))
                        Text("Add item", style = MaterialTheme.typography.labelLarge)
                    }
                }

                ChipRow(
                    items = listOf(
                        "in_stock" to "In stock ($inStockCount)",
                        "sold_out" to "Sold out ($soldOutCount)",
                    ),
                    selected = filter,
                    onSelect = { filter = it },
                    allLabel = "All (${state.products.size})",
                )

                boostResultMsg?.let { msg ->
                    Surface(color = MaterialTheme.colorScheme.primaryContainer, shape = RoundedCornerShape(8.dp), modifier = Modifier.padding(horizontal = 16.dp)) {
                        Text(msg, modifier = Modifier.padding(12.dp), color = MaterialTheme.colorScheme.onPrimaryContainer)
                    }
                }

                for (product in filtered) {
                    ProductRow(
                        title = product.name,
                        subtitle = Money.format(product.priceMinor, product.currency),
                        imageUrl = viewModel.imageUrl(product),
                        onClick = { onEditProduct(product.id) },
                        trailing = {
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                TextButton(onClick = { requireBiometric { boostingProductId = product.id } }) {
                                    Text("🚀 Boost")
                                }
                                StockBadge(product.stockStatus == "in_stock")
                            }
                        },
                    )
                }
                Spacer(Modifier.navigationBarsPadding().height(48.dp))
            }
        }
    }
}
