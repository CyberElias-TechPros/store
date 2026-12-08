package ng.name.bizz.app.ui.screens.account

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.OpenInNew
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Stars
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import ng.name.bizz.app.AppContainer
import ng.name.bizz.app.ads.NativeAdCard
import ng.name.bizz.app.ui.components.ErrorState
import ng.name.bizz.app.ui.components.LogoHeader
import ng.name.bizz.app.ui.components.TaskPanel
import ng.name.bizz.app.ui.components.LoadingState
import ng.name.bizz.app.ui.components.MetaText
import ng.name.bizz.app.ui.components.ProductRow
import ng.name.bizz.app.ui.components.SectionTitle
import ng.name.bizz.app.ui.components.StatTile
import ng.name.bizz.app.ui.components.StockBadge
import ng.name.bizz.app.ui.components.UiState
import ng.name.bizz.app.ui.theme.AmberSoft
import ng.name.bizz.app.ui.theme.BizzGreenSoft
import ng.name.bizz.app.ui.theme.ClaySoft
import ng.name.bizz.app.util.Dates
import ng.name.bizz.app.util.Links
import ng.name.bizz.app.util.Money
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.viewModelFactory
import androidx.lifecycle.viewmodel.initializer

/**
 * Account tab. Signed out → sign-in. Signed in → the vendor dashboard:
 * totals, "do next", the product list with stock/publish toggles, recent chats,
 * and the door to the product and store forms.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AccountScreen(
    container: AppContainer,
    onAddProduct: () -> Unit,
    onEditProduct: (String) -> Unit,
    onOpenStoreForm: () -> Unit,
    onOpenStorefront: () -> Unit = {},
    /** Edit the shop's own settings. Separate from `onOpenStorefront`, which
     *  opens the public page — one is "look at my shop", the other is "change
     *  it", and they used to be the same gesture. */
    onOpenStoreSettings: () -> Unit = {},
    /** The vendor inbox: people who tapped to chat. */
    onOpenRequests: () -> Unit = {},
    onOpenPointsHub: () -> Unit = {},
) {
    val session by container.session.session.collectAsState(initial = container.session.current)
    val signedIn = session != null

    if (!signedIn) {
        SignInScreen(container)
        return
    }

    val viewModel: AccountViewModel = viewModel(
        factory = viewModelFactory { initializer { AccountViewModel(container) } },
    )
    LaunchedEffect(session?.token) { viewModel.load() }
    val state by viewModel.state.collectAsStateWithLifecycle()
    val context = LocalContext.current

    when (val me = state.me) {
        UiState.Loading -> Column(Modifier.fillMaxSize()) { LogoHeader(title = "Your store"); LoadingState() }
        is UiState.Error -> Column(Modifier.fillMaxSize()) {
            LogoHeader(title = "Your store")
            ErrorState(me.message, me.offline, onRetry = { viewModel.load(force = true) })
        }
        is UiState.Success -> {
            val data = me.data
            Scaffold(
                containerColor = MaterialTheme.colorScheme.background,
                contentWindowInsets = androidx.compose.foundation.layout.WindowInsets(0, 0, 0, 0),
                floatingActionButton = {
                    if (data.stores.isNotEmpty()) {
                        androidx.compose.material3.ExtendedFloatingActionButton(
                            onClick = onAddProduct,
                            containerColor = MaterialTheme.colorScheme.primary,
                            contentColor = MaterialTheme.colorScheme.onPrimary,
                            shape = RoundedCornerShape(50),
                            icon = { Icon(Icons.Default.Add, contentDescription = null) },
                            text = { Text("Add product") },
                        )
                    }
                },
            ) { padding ->
                Column(
                    Modifier
                        .fillMaxSize()
                        .padding(padding)
                        .verticalScroll(rememberScrollState()),
                ) {
                    LogoHeader(
                        title = "Your store",
                        actions = { TextButton(onClick = viewModel::signOut) { Text("Sign out") } },
                    )

                    Text(
                        session?.email.orEmpty(),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(horizontal = 16.dp),
                    )

                    val store = data.stores.firstOrNull()
                    if (store == null) {
                        NoStore(onOpenStoreForm)
                        return@Column
                    }

                    TaskPanel(
                        "SELLER TOOLS", "Shop counter", "Manage your catalogue, storefront and recorded enquiries.",
                        modifier = Modifier.padding(horizontal = 16.dp),
                    )
                    StoreHeader(store.slug, store.title, store.city, container, onOpenStorefront)
                    // A durable way in. The header opens the public page; this
                    // is where the vendor fixes a typo, changes their WhatsApp
                    // number or turns KingsChat notifications on.
                    // Three actions, two rows: at phone width three buttons in
                    // a row truncate to "Shop set…", "Reque…", "Add pro…".
                    Column(
                        Modifier.fillMaxWidth().padding(horizontal = 16.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedButton(onClick = onOpenRequests, modifier = Modifier.weight(1f)) {
                                Text("Requests")
                            }
                            OutlinedButton(onClick = onOpenStoreSettings, modifier = Modifier.weight(1f)) {
                                Text("Shop settings")
                            }
                        }
                        OutlinedButton(onClick = onAddProduct, modifier = Modifier.fillMaxWidth()) {
                            Text("Add product")
                        }
                    }

                    Row(
                        Modifier.padding(16.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        StatTile("${data.totals.viewCount}", "Views", Modifier.weight(1f))
                        StatTile("${data.totals.waClicks}", "Chat opens", Modifier.weight(1f))
                        StatTile("${data.totals.publishedCount}/${data.totals.productCount}", "Published", Modifier.weight(1f))
                    }

                    PointsHubEntryCard(onClick = onOpenPointsHub)
                    NativeAdCard(modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp))

                    ng.name.bizz.app.ui.screens.vendor.EnquiryActivity(data.totals.viewCount, data.totals.waClicks)

                    if (data.totals.nextMoves.isNotEmpty()) {
                        SectionTitle("Do next")
                        for (move in data.totals.nextMoves) {
                            Card(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 16.dp, vertical = 4.dp)
                                    .clickable { onEditProduct(move.id) },
                                colors = CardDefaults.cardColors(
                                    containerColor = when (move.kind) {
                                        "sold_out" -> ClaySoft
                                        "draft" -> AmberSoft
                                        else -> BizzGreenSoft
                                    },
                                ),
                            ) {
                                Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Text(move.name, style = MaterialTheme.typography.titleSmall, maxLines = 1)
                                    Text(move.detail, style = MaterialTheme.typography.bodySmall)
                                    Text(move.action, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
                                }
                            }
                        }
                    }

                    SectionTitle(
                        "Products",
                        trailing = { TextButton(onClick = viewModel::refresh) { Text("Refresh") } },
                    )
                    if (state.products.isEmpty() && state.productsLoading) {
                        LoadingState(Modifier.fillMaxWidth().height(120.dp))
                    } else if (state.products.isEmpty()) {
                        Text(
                            state.productsError ?: "No products yet — add your first one.",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(horizontal = 16.dp),
                        )
                    }
                    for (product in state.products) {
                        ProductRow(
                            title = product.name,
                            subtitle = Money.format(product.priceMinor, product.currency),
                            imageUrl = viewModel.imageUrl(product),
                            onClick = { onEditProduct(product.id) },
                            trailing = {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Column(horizontalAlignment = Alignment.End) {
                                        Text(
                                            if (product.status == "published") "Published" else "Draft",
                                            style = MaterialTheme.typography.labelSmall,
                                            color = if (product.status == "published") MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
                                        )
                                        MetaText("${product.viewCount} views", "${product.waClicks} link opens")
                                        if (product.status == "published") {
                                            StockToggle(
                                                checked = product.stockStatus == "in_stock",
                                                enabled = state.busyProductId != product.id,
                                                onCheckedChange = { viewModel.setInStock(product, it) },
                                            )
                                        } else {
                                            TextButton(onClick = { viewModel.setPublished(product, true) }, enabled = state.busyProductId != product.id) {
                                                Text("Publish", style = MaterialTheme.typography.labelMedium)
                                            }
                                        }
                                    }
                                }
                            },
                        )
                    }

                    if (data.totals.recentEnquiries.isNotEmpty()) {
                        SectionTitle("Recent enquiries")
                        for (enquiry in data.totals.recentEnquiries) {
                            Column(Modifier.padding(horizontal = 16.dp, vertical = 6.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text(
                                    enquiry.productName ?: "A product of yours",
                                    style = MaterialTheme.typography.bodyMedium,
                                    fontWeight = FontWeight.Medium,
                                    maxLines = 1,
                                )
                                MetaText(
                                    Dates.timeAgo(enquiry.createdAt) ?: "recently",
                                    enquiry.referrerHost?.let { "from $it" },
                                )
                            }
                        }
                    }

                    SectionTitle("Device preferences & security")
                    Column(Modifier.padding(horizontal = 16.dp, vertical = 4.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        val coroutineScope = androidx.compose.runtime.rememberCoroutineScope()
                        val currentTheme by container.themeStore.themeMode.collectAsStateWithLifecycle(initialValue = "system")

                        Text("Theme Mode", style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            androidx.compose.material3.FilterChip(
                                selected = currentTheme == "system",
                                onClick = { coroutineScope.launch { container.themeStore.setThemeMode("system") } },
                                label = { Text("System") },
                            )
                            androidx.compose.material3.FilterChip(
                                selected = currentTheme == "light",
                                onClick = { coroutineScope.launch { container.themeStore.setThemeMode("light") } },
                                label = { Text("Light") },
                            )
                            androidx.compose.material3.FilterChip(
                                selected = currentTheme == "dark",
                                onClick = { coroutineScope.launch { container.themeStore.setThemeMode("dark") } },
                                label = { Text("Dark") },
                            )
                        }

                        Spacer(Modifier.height(8.dp))
                        val biometricLocked by container.themeStore.biometricLocked.collectAsStateWithLifecycle(initialValue = false)
                        Row(
                            Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(Modifier.weight(1f)) {
                                Text("Biometric Dashboard Lock", style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
                                Text("Require fingerprint / face unlock when accessing vendor tools", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                            Switch(
                                checked = biometricLocked,
                                onCheckedChange = { checked ->
                                    if (checked) {
                                        val activity = context as? androidx.fragment.app.FragmentActivity
                                        if (activity != null) {
                                            ng.name.bizz.app.util.BiometricHelper.prompt(
                                                activity = activity,
                                                title = "Enable Biometric Lock",
                                                subtitle = "Confirm your identity to enable biometric security",
                                                onSuccess = {
                                                    coroutineScope.launch { container.themeStore.setBiometricLocked(true) }
                                                    android.widget.Toast.makeText(context, "Biometric lock enabled", android.widget.Toast.LENGTH_SHORT).show()
                                                },
                                                onError = { err ->
                                                    android.widget.Toast.makeText(context, "Authentication failed: $err", android.widget.Toast.LENGTH_SHORT).show()
                                                },
                                            )
                                        }
                                    } else {
                                        coroutineScope.launch { container.themeStore.setBiometricLocked(false) }
                                    }
                                },
                            )
                        }

                        Spacer(Modifier.height(8.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                            Button(onClick = {
                                ng.name.bizz.app.util.InAppReviewManager.launchReview(context)
                            }) {
                                Text("Rate Bizz App")
                            }

                            OutlinedButton(onClick = {
                                val activity = context as? androidx.fragment.app.FragmentActivity
                                if (activity != null) {
                                    ng.name.bizz.app.util.BiometricHelper.prompt(
                                        activity = activity,
                                        onSuccess = { android.widget.Toast.makeText(context, "Biometric Authenticated!", android.widget.Toast.LENGTH_SHORT).show() },
                                        onError = { err -> android.widget.Toast.makeText(context, "Error: $err", android.widget.Toast.LENGTH_SHORT).show() },
                                    )
                                }
                            }) {
                                Text("Test Biometric Unlock")
                            }
                        }
                    }

                    SectionTitle("Bizz")
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .horizontalScroll(rememberScrollState())
                            .padding(horizontal = 16.dp, vertical = 8.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        OutlinedButton(onClick = { Links.open(context, "${container.baseUrl}/terms") }) { Text("Terms") }
                        OutlinedButton(onClick = { Links.open(context, "${container.baseUrl}/privacy") }) { Text("Privacy") }
                        OutlinedButton(onClick = { Links.open(context, "${container.baseUrl}/merchant-rules") }) { Text("Rules") }
                    }
                    Spacer(Modifier.height(48.dp))
                }
            }
        }
    }
}

@Composable
private fun PointsHubEntryCard(onClick: () -> Unit) {
    Card(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 4.dp)
            .clickable(onClick = onClick),
        shape = RoundedCornerShape(18.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
    ) {
        Row(
            modifier = Modifier.padding(14.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Icon(
                Icons.Default.Stars,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.primary,
                modifier = Modifier.size(28.dp),
            )
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text("Points & Rewards Hub", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                Text(
                    "Daily check-in, watch reward ads, and invite vendors to earn free product boosts.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            Text("Open", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
        }
    }
}

@Composable
private fun NoStore(onOpenStoreForm: () -> Unit) {
    Column(Modifier.fillMaxWidth().padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
        TaskPanel(
            "YOUR ACCOUNT", "Start selling on Bizz",
            "Open a storefront when you are ready. Buyers can browse it and contact you on WhatsApp.",
        )
        Button(onClick = onOpenStoreForm) { Text("Open a store") }
    }
}

@Composable
private fun StoreHeader(slug: String, title: String, city: String?, container: AppContainer, onEdit: () -> Unit) {
    val context = LocalContext.current
    Card(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp)
            .clickable(onClick = onEdit),
        shape = RoundedCornerShape(20.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
        border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
    ) {
        Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Column(Modifier.weight(1f)) {
                Text(title, style = MaterialTheme.typography.titleMedium, maxLines = 1)
                Text(
                    "${container.baseUrl.removePrefix("https://")}/store/$slug" + (city?.let { " · $it" } ?: ""),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                )
            }
            Surface(shape = RoundedCornerShape(10.dp), color = MaterialTheme.colorScheme.primaryContainer) {
                Text(
                    "View shop",
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.onPrimaryContainer,
                    modifier = Modifier
                        .clickable { Links.open(context, "${container.baseUrl}/store/$slug") }
                        .padding(horizontal = 10.dp, vertical = 6.dp),
                )
            }
            Icon(Icons.AutoMirrored.Filled.OpenInNew, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun StockToggle(checked: Boolean, enabled: Boolean, onCheckedChange: (Boolean) -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        StockBadge(checked)
        Spacer(Modifier.width(6.dp))
        Switch(checked = checked, onCheckedChange = onCheckedChange, enabled = enabled)
    }
}
