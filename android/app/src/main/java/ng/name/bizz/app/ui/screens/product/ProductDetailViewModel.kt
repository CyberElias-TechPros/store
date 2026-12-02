package ng.name.bizz.app.ui.screens.product

import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import ng.name.bizz.app.AppContainer
import ng.name.bizz.app.data.api.ProductCard
import ng.name.bizz.app.data.api.ProductDetailResponse
import ng.name.bizz.app.data.api.StoreRef
import ng.name.bizz.app.ui.components.UiState
import ng.name.bizz.app.ui.screens.LoadViewModel

class ProductDetailViewModel(
    private val container: AppContainer,
    val slug: String,
) : LoadViewModel<ProductDetailResponse>() {
    private var counted = false

    override suspend fun fetch(): ProductDetailResponse {
        val detail = container.api.product(slug)
        // One view per screen load, as the web product page's loader does.
        if (!counted) {
            counted = true
            runCatching { container.api.recordView(detail.product.id) }
        }
        return detail
    }

    val saved: StateFlow<Boolean> = container.favorites.favorites
        .map { list -> list.any { it.slug == slug } }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), false)

    /** Heart on the header: saves (or removes) the product being viewed. */
    fun toggleSaveCurrent() {
        val detail = (state.value as? UiState.Success<ProductDetailResponse>)?.data?.product ?: return
        toggleSave(detail.toCard())
    }

    /** Hearts on the related-products row. */
    fun toggleSave(card: ProductCard) {
        viewModelScope.launch { container.favorites.toggle(card) }
    }
}

fun ng.name.bizz.app.data.api.ProductDetail.toCard(): ProductCard = ProductCard(
    id = id,
    slug = slug,
    name = name,
    priceMinor = priceMinor,
    currency = currency,
    priceLabel = priceLabel,
    stockStatus = stockStatus,
    image = image,
    store = StoreRef(store.slug, store.title, store.city),
)
