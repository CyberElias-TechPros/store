package ng.name.bizz.app.ui.screens.product

import android.net.Uri
import ng.name.bizz.app.data.local.InquiryItem
import ng.name.bizz.app.data.local.inquiryMessage

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.FavoriteBorder
import androidx.compose.material.icons.filled.Flag
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.TextButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import android.app.Activity
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import ng.name.bizz.app.ads.AdMobManager
import ng.name.bizz.app.ads.NativeAdCard
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import coil.compose.AsyncImage
import coil.request.ImageRequest
import ng.name.bizz.app.AppContainer
import ng.name.bizz.app.data.api.ProductCard
import ng.name.bizz.app.data.api.ProductDetailResponse
import ng.name.bizz.app.ui.components.ErrorState
import ng.name.bizz.app.ui.components.LoadingState
import ng.name.bizz.app.ui.components.LogoHeader
import ng.name.bizz.app.ui.components.MarketTitle
import ng.name.bizz.app.ui.components.MetaText
import ng.name.bizz.app.ui.components.ProductCard as ProductCardView
import ng.name.bizz.app.ui.components.SectionTitle
import ng.name.bizz.app.ui.components.ReportSheet
import ng.name.bizz.app.ui.components.StockBadge
import ng.name.bizz.app.ui.components.UiState
import ng.name.bizz.app.ui.theme.OnWhatsAppGreen
import ng.name.bizz.app.ui.theme.WhatsAppGreen
import ng.name.bizz.app.util.Dates
import ng.name.bizz.app.util.Links

/**
 * Product page: photo pager, price, store card, description, the WhatsApp
 * button (opens the server's tracked `/go/whatsapp/<token>` link in a Custom
 * Tab, which 302s into WhatsApp and credits the vendor), then more from the
 * same store. Related items are a plain two-column layout — never a lazy grid
 * inside a scroll.
 */
@Composable
fun ProductDetailScreen(
    container: AppContainer,
    slug: String,
    initialVariant: String? = null,
    onBack: () -> Unit,
    onOpenProduct: (ProductCard) -> Unit,
    onOpenStore: (String) -> Unit,
) {
    val viewModel: ProductDetailViewModel =
        viewModel(factory = viewModelFactory { initializer { ProductDetailViewModel(container, slug) } })
    val context = LocalContext.current
    LaunchedEffect(slug) { viewModel.load() }
    val state by viewModel.state.collectAsStateWithLifecycle()
    val saved by viewModel.saved.collectAsStateWithLifecycle()
    val favorites by container.favorites.favorites.collectAsState(initial = emptyList())
    val savedIds = favorites.map { it.id }.toSet()
    var reporting by remember { mutableStateOf(false) }
    var reportedMessage by remember { mutableStateOf<String?>(null) }

    val successForReport = (state as? UiState.Success<ProductDetailResponse>)?.data?.product
    if (reporting && successForReport != null) {
        ReportSheet(
            container = container,
            targetType = "product",
            targetId = successForReport.id,
            targetName = successForReport.name,
            onDismiss = { reporting = false },
            onReported = { already ->
                reporting = false
                reportedMessage = if (already) {
                    "You had already reported this — thank you."
                } else {
                    "Reported. A moderator will look at it."
                }
            },
        )
    }
    // A plain alert rather than a snackbar: the report request is asynchronous
    // and the buyer may have already navigated back, and losing the "we got it"
    // is the one thing that makes people report twice.
    reportedMessage?.let { message ->
        AlertDialog(
            onDismissRequest = { reportedMessage = null },
            confirmButton = {
                TextButton(onClick = { reportedMessage = null }) { Text("OK") }
            },
            text = { Text(message) },
        )
    }

    val loadedSlug = (state as? UiState.Success<ProductDetailResponse>)?.data?.product?.slug
    DisposableEffect(loadedSlug) {
        onDispose {
            if (loadedSlug != null) {
                (context as? Activity)?.let { AdMobManager.maybeShowInterstitial(it) }
            }
        }
    }

    val successProduct = (state as? UiState.Success<ProductDetailResponse>)?.data?.product
    var chosenVariantId by rememberSaveable(slug, initialVariant) { mutableStateOf<String?>(null) }
    val chosenVariant = successProduct?.variants?.let { variants ->
        if (chosenVariantId == null) variants.firstOrNull { initialVariant != null && it.handle.equals(initialVariant, ignoreCase = true) }
        else variants.firstOrNull { it.id == chosenVariantId }
    }
    val shareProduct = {
        successProduct?.let { product ->
            val options = chosenVariant?.options?.joinToString(", ") { it.value }
            val title = if (options.isNullOrBlank()) product.name else "${product.name} ($options)"
            Links.shareLink(context, title, withVariant(product.webUrl, chosenVariant?.handle),
                chosenVariant?.priceLabel ?: product.priceLabel)
        }
        Unit
    }
    // The selected option can be unavailable even when the listing is live.
    val canBuy = successProduct?.inStock == true && chosenVariant?.available != false
    val baskets by container.inquiryBasket.stores.collectAsStateWithLifecycle()
    var showBasket by rememberSaveable(slug) { mutableStateOf(false) }
    val basketStore = successProduct?.store
    val basketItems = basketStore?.let { baskets[it.slug] }.orEmpty()
    if (showBasket && basketStore != null) {
        AlertDialog(
            onDismissRequest = { showBasket = false },
            title = { MarketTitle("Enquiry list") },
            text = {
                Column(Modifier.heightIn(max = 320.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(basketStore.title, style = MaterialTheme.typography.titleMedium)
                    Text("Prices and stock are estimates until the seller confirms them. Bizz takes no payment.")
                    if (basketItems.isEmpty()) Text("No items selected.")
                    basketItems.forEach { item ->
                        Surface(shape = MaterialTheme.shapes.medium, color = MaterialTheme.colorScheme.surfaceContainerLowest) {
                            Row(Modifier.fillMaxWidth().padding(start = 12.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                                Text("${item.title} × ${item.quantity}", Modifier.weight(1f))
                                TextButton(onClick = { container.inquiryBasket.removeOne(basketStore.slug, item.key) }) { Text("Remove one") }
                            }
                        }
                    }
                }
            },
            confirmButton = {
                val phone = basketStore.whatsappE164.filter { it in '0'..'9' }
                Button(enabled = basketItems.isNotEmpty() && phone.length in 8..15, colors = ButtonDefaults.buttonColors(containerColor = WhatsAppGreen, contentColor = OnWhatsAppGreen), onClick = {
                    val url = Uri.parse("https://wa.me/$phone").buildUpon()
                        .appendQueryParameter("text", inquiryMessage(basketItems, basketStore.webUrl)).build()
                    Links.open(context, url.toString())
                    showBasket = false
                }) { Text("Open WhatsApp") }
            },
            dismissButton = { TextButton(onClick = { showBasket = false }) { Text("Keep browsing") } },
        )
    }
    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        contentWindowInsets = androidx.compose.foundation.layout.WindowInsets(0, 0, 0, 0),
        topBar = {
            LogoHeader(
                title = successProduct?.store?.title ?: "Product",
                actions = {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        IconButton(onClick = onBack) {
                            Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                        }
                        IconButton(onClick = viewModel::toggleSaveCurrent) {
                            Icon(
                                if (saved) Icons.Default.Favorite else Icons.Default.FavoriteBorder,
                                contentDescription = if (saved) "Remove from saved" else "Save",
                                tint = if (saved) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface,
                            )
                        }
                        successProduct?.let {
                            IconButton(onClick = shareProduct) {
                                Icon(Icons.Default.Share, contentDescription = "Share product")
                            }
                            // Report lives beside Share, not buried in a menu:
                            // the buyer who needs it is looking at something
                            // wrong and should not have to hunt. On the web this
                            // is a link in the page footer, which is exactly the
                            // place nobody finds it from a phone.
                            IconButton(onClick = { reporting = true }) {
                                Icon(Icons.Default.Flag, contentDescription = "Report this listing")
                            }
                        }
                    }
                },
            )
        },
        bottomBar = {
            successProduct?.let { product ->
                product.whatsapp.url?.let { href ->
                    Surface(color = MaterialTheme.colorScheme.surfaceContainerLowest) {
                        Column(Modifier.fillMaxWidth().navigationBarsPadding()) {
                            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                            val variantName = chosenVariant?.options?.joinToString(", ") { it.value }
                            val label = if (canBuy) {
                                "${product.ctaLabel ?: "Enquire"} on WhatsApp"
                            } else {
                                "${product.ctaLabel?.takeIf { !product.inStock } ?: "Ask about availability"} on WhatsApp"
                            }
                            val trackedVariant = chosenVariant?.handle.takeIf { product.whatsapp.tracked }
                            Button(
                                onClick = { Links.open(context, withVariant(href, trackedVariant)) },
                                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp)
                                    .heightIn(min = 48.dp),
                                shape = CircleShape,
                                colors = ButtonDefaults.buttonColors(containerColor = WhatsAppGreen, contentColor = OnWhatsAppGreen),
                            ) {
                                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                    Text(label, style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center)
                                    if (!variantName.isNullOrBlank()) {
                                        Text(variantName, style = MaterialTheme.typography.labelMedium, maxLines = 2,
                                            overflow = TextOverflow.Ellipsis, textAlign = TextAlign.Center)
                                    }
                                }
                            }
                        }
                    }
                }
            }
        },
    ) { padding ->
        when (val detail = state) {
            UiState.Loading -> Column(Modifier.fillMaxSize().padding(padding).navigationBarsPadding()) { LoadingState() }
            is UiState.Error -> Column(Modifier.fillMaxSize().padding(padding).navigationBarsPadding()) {
                ErrorState(detail.message, detail.offline, onRetry = { viewModel.load(force = true) })
            }
            is UiState.Success -> {
                val product = detail.data.product
                Column(Modifier.fillMaxSize().padding(padding).verticalScroll(rememberScrollState())) {
                    Box(Modifier.padding(horizontal = 16.dp).clip(MaterialTheme.shapes.medium)) {
                        PhotoPager(context, product.photoUrls, product.name)
                    }

                    Column(Modifier.padding(horizontal = 16.dp, vertical = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        MarketTitle(product.name)
                        OutlinedButton(onClick = shareProduct) {
                            Icon(Icons.Default.Share, contentDescription = null)
                            Spacer(Modifier.width(8.dp))
                            Text("Share product link")
                        }
                        // The price, the crossed-out one if there is a sale,
                        // and the discount. All three conditions were settled
                        // on the server: `compareAtPriceLabel` only exists when
                        // the old price was genuinely higher, so this row
                        // cannot claim a discount that is an increase.
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Text(
                                chosenVariant?.priceLabel?.takeIf { it.isNotBlank() } ?: product.priceLabel,
                                style = MaterialTheme.typography.displaySmall.copy(fontFamily = ng.name.bizz.app.ui.theme.SourceCodePro),
                                color = if (product.inStock) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            product.compareAtPriceLabel?.let { was ->
                                Text(
                                    was,
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    textDecoration = TextDecoration.LineThrough,
                                )
                            }
                            product.percentOff?.let { off ->
                                Surface(
                                    shape = RoundedCornerShape(50),
                                    color = MaterialTheme.colorScheme.errorContainer,
                                ) {
                                    Text(
                                        "-$off%",
                                        style = MaterialTheme.typography.labelMedium,
                                        fontWeight = FontWeight.Bold,
                                        color = MaterialTheme.colorScheme.onErrorContainer,
                                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
                                    )
                                }
                            }
                        }
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            StockBadge(canBuy, product.availabilityLabel.takeIf { chosenVariant?.available != false })
                            product.category?.let { category ->
                                Text(
                                    category.name ?: category.slug,
                                    style = MaterialTheme.typography.labelLarge,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }
                        if (product.variants.isNotEmpty()) {
                            VariantChips(
                                variants = product.variants,
                                chosenId = chosenVariant?.id,
                                onChoose = { chosenVariantId = it },
                            )
                        }
                        MetaText(
                            product.viewCount.takeIf { it > 0 }?.let { "$it views" },
                            Dates.timeAgo(product.publishedAt)?.let { "listed $it" },
                        )

                        Card(
                            modifier = Modifier.fillMaxWidth().clickable { onOpenStore(product.store.slug) },
                            shape = MaterialTheme.shapes.medium,
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                            border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                        ) {
                            Row(
                                Modifier.padding(12.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(12.dp),
                            ) {
                                StoreLogo(context, product.store.logoUrl)
                                Column(Modifier.weight(1f)) {
                                    Text(product.store.title, style = MaterialTheme.typography.titleSmall)
                                    Text(
                                        listOfNotNull(product.store.city, "${product.store.productCount} products").joinToString(" · "),
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                                Text("View store", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
                            }
                        }

                        if (product.details.isNotEmpty()) {
                            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                product.details.forEach { detail ->
                                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                        Text(
                                            detail.label,
                                            style = MaterialTheme.typography.bodyMedium,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        )
                                        Text(detail.value, style = MaterialTheme.typography.bodyMedium)
                                    }
                                }
                            }
                        }

                        product.description?.takeIf { it.isNotBlank() }?.let { description ->
                            Text(description, style = MaterialTheme.typography.bodyMedium)
                        }

                        if (canBuy && product.listingType == "goods" && product.priceType == "fixed" &&
                            (product.variants.isEmpty() || chosenVariant != null)) {
                            OutlinedButton(onClick = {
                                val variant = chosenVariant
                                val options = variant?.options?.joinToString(", ") { it.value }
                                container.inquiryBasket.add(product.store.slug, InquiryItem(
                                    key = "${product.id}:${variant?.id.orEmpty()}",
                                    title = if (options == null) product.name else "${product.name} ($options)",
                                    url = withVariant(product.webUrl, variant?.handle),
                                    priceMinor = variant?.priceMinor ?: product.priceMinor,
                                    currency = product.currency,
                                ))
                                showBasket = true
                            }) { Text("Add to WhatsApp enquiry") }
                        }
                        if (basketItems.isNotEmpty()) {
                            TextButton(onClick = { showBasket = true }) { Text("View enquiry (${basketItems.sumOf { it.quantity }})") }
                        }

                        OutlinedButton(
                            onClick = { Links.open(context, product.webUrl) },
                            modifier = Modifier.fillMaxWidth(),
                            shape = RoundedCornerShape(50),
                        ) {
                            Text("View on bizz.name.ng")
                        }
                    }

                    NativeAdCard(modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp))

                    if (detail.data.related.isNotEmpty()) {
                        SectionTitle("More from this store")
                        Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            detail.data.related.chunked(2).forEach { pair ->
                                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                    pair.forEach { card ->
                                        ProductCardView(
                                            product = card,
                                            saved = card.id in savedIds,
                                            onOpen = onOpenProduct,
                                            onToggleSave = viewModel::toggleSave,
                                            modifier = Modifier.weight(1f),
                                        )
                                    }
                                    if (pair.size == 1) Spacer(Modifier.weight(1f))
                                }
                            }
                        }
                    }
                    Spacer(Modifier.height(16.dp))
                }
            }
        }
    }
}

@Composable
private fun PhotoPager(context: android.content.Context, urls: List<String>, name: String) {
    if (urls.isEmpty()) {
        Box(
            Modifier
                .fillMaxWidth()
                .aspectRatio(1f)
                .background(MaterialTheme.colorScheme.surfaceContainerHigh),
        )
        return
    }
    val pagerState = rememberPagerState(pageCount = { urls.size })
    if (urls.size > 1) {
        LaunchedEffect(pagerState.currentPage) {
            kotlinx.coroutines.delay(4000)
            val next = (pagerState.currentPage + 1) % urls.size
            pagerState.animateScrollToPage(next)
        }
    }
    Box {
        HorizontalPager(state = pagerState, modifier = Modifier.fillMaxWidth().aspectRatio(1f)) { page ->
            AsyncImage(
                model = ImageRequest.Builder(context).data(urls[page]).crossfade(true).build(),
                contentDescription = name,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
            )
        }
        if (urls.size > 1) {
            Row(
                Modifier
                    .align(Alignment.BottomCenter)
                    .padding(12.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                repeat(urls.size) { index ->
                    Box(
                        Modifier
                            .size(if (index == pagerState.currentPage) 8.dp else 6.dp)
                            .clip(CircleShape)
                            .background(if (index == pagerState.currentPage) Color.White else Color.White.copy(alpha = 0.5f)),
                    )
                }
            }
        }
    }
}

@Composable
private fun StoreLogo(context: android.content.Context, url: String?) {
    Box(
        Modifier
            .size(44.dp)
            .clip(RoundedCornerShape(12.dp))
            .background(MaterialTheme.colorScheme.surfaceContainerHigh),
        contentAlignment = Alignment.Center,
    ) {
        if (url != null) {
            AsyncImage(
                model = ImageRequest.Builder(context).data(url).crossfade(true).build(),
                contentDescription = null,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
            )
        }
    }
}

/**
 * Size/colour combinations, as chips.
 *
 * The rule that matters is the dimming one, and it is the same rule the website
 * applies: a value is struck through only when *no* combination containing it
 * is available. Dimming a "XL" because XL-indigo is gone, when XL-ochre is on
 * the shelf, would take a sale away from the vendor for no reason — and a
 * shopper who taps it anyway finds out the size exists after all.
 *
 * A sold-out combination stays tappable on purpose. Seeing "XL · Indigo — sold
 * out" and still being able to ask about it is the honest interaction; a
 * disabled chip with no explanation is not.
 */
@Composable
private fun VariantChips(
    variants: List<ng.name.bizz.app.data.api.ProductVariant>,
    chosenId: String?,
    onChoose: (String) -> Unit,
) {
    // Axes in first-seen order, so the chips match how the vendor listed them.
    val axes = remember(variants) {
        val order = mutableListOf<String>()
        val values = mutableMapOf<String, MutableList<String>>()
        for (variant in variants) {
            for (option in variant.options) {
                if (option.name !in values) {
                    values[option.name] = mutableListOf()
                    order += option.name
                }
                if (option.value !in values.getValue(option.name)) {
                    values.getValue(option.name) += option.value
                }
            }
        }
        order.map { name -> name to values.getValue(name) }
    }

    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        for ((axis, values) in axes) {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    axis.uppercase(),
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (value in values) {
                        val current = variants.firstOrNull { it.id == chosenId }
                        val target = chooseVariant(variants, current, axis, value)
                        val pressed = current?.options?.any { it.name == axis && it.value == value } == true
                        FilterChip(
                            selected = pressed,
                            onClick = { target?.let { onChoose(it.id) } },
                            label = { Text(value) },
                            enabled = target != null,
                            colors = FilterChipDefaults.filterChipColors(
                                selectedContainerColor = MaterialTheme.colorScheme.primary,
                                selectedLabelColor = MaterialTheme.colorScheme.onPrimary,
                            ),
                        )
                    }
                }
            }
        }
        chosenId?.let { id ->
            variants.firstOrNull { it.id == id && !it.available }?.let {
                Text(
                    "That combination is sold out — you can still ask about it.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.error,
                )
            }
        }
    }
}

private fun withVariant(url: String, handle: String?): String =
    if (handle.isNullOrBlank()) url else Uri.parse(url).buildUpon().appendQueryParameter("variant", handle).build().toString()
