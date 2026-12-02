package ng.name.bizz.app.ui.screens.account

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import ng.name.bizz.app.AppContainer
import ng.name.bizz.app.data.api.MeResponse
import ng.name.bizz.app.data.api.ProductPatch
import ng.name.bizz.app.data.api.VendorProduct
import ng.name.bizz.app.ui.components.UiState
import ng.name.bizz.app.ui.screens.toUiError

data class AccountUiState(
    val me: UiState<MeResponse> = UiState.Loading,
    val products: List<VendorProduct> = emptyList(),
    val productsLoading: Boolean = false,
    val productsError: String? = null,
    val busyProductId: String? = null,
)

/**
 * The signed-in vendor's dashboard: profile, store, totals ("do next"),
 * product list with quick stock/publish toggles. Mirrors the web's
 * `/dashboard` and `/dashboard/products`, over the same endpoints.
 */
class AccountViewModel(private val container: AppContainer) : ViewModel() {
    private val _state = MutableStateFlow(AccountUiState())
    val state: StateFlow<AccountUiState> = _state.asStateFlow()

    val session = container.session.session

    fun load(force: Boolean = false) {
        if (!force && _state.value.me is UiState.Success && _state.value.products.isNotEmpty()) return
        viewModelScope.launch {
            _state.update { it.copy(me = UiState.Loading) }
            try {
                val me = container.api.me()
                _state.update { it.copy(me = UiState.Success(me), productsError = null) }
                if (me.stores.isNotEmpty()) loadProducts()
            } catch (error: Exception) {
                if (error is ng.name.bizz.app.data.api.ApiException && error.isUnauthorized) container.session.invalidate()
                _state.update { it.copy(me = error.toUiError()) }
            }
        }
    }

    private suspend fun loadProducts() {
        _state.update { it.copy(productsLoading = true) }
        try {
            val products = container.api.myProducts()
            _state.update { it.copy(products = products, productsLoading = false) }
        } catch (error: Exception) {
            _state.update { it.copy(productsLoading = false, productsError = error.message ?: "Could not load products.") }
        }
    }

    fun refresh() = load(force = true)

    /** Stock toggle — the one edit vendors do most; optimistic, rolled back on failure. */
    fun setInStock(product: VendorProduct, inStock: Boolean) {
        val previous = _state.value.products
        _state.update { s ->
            s.copy(
                busyProductId = product.id,
                products = s.products.map { if (it.id == product.id) it.copy(stockStatus = if (inStock) "in_stock" else "out_of_stock") else it },
            )
        }
        viewModelScope.launch {
            try {
                container.api.patchProduct(product.id, ProductPatch(stockStatus = if (inStock) "in_stock" else "out_of_stock"))
            } catch (error: Exception) {
                _state.update { it.copy(products = previous) }
            } finally {
                _state.update { it.copy(busyProductId = null) }
            }
        }
    }

    fun setPublished(product: VendorProduct, published: Boolean) {
        val status = if (published) "published" else "draft"
        val previous = _state.value.products
        _state.update { s ->
            s.copy(
                busyProductId = product.id,
                products = s.products.map { if (it.id == product.id) it.copy(status = status) else it },
            )
        }
        viewModelScope.launch {
            try {
                container.api.patchProduct(product.id, ProductPatch(status = status))
            } catch (error: Exception) {
                _state.update { it.copy(products = previous) }
            } finally {
                _state.update { it.copy(busyProductId = null) }
            }
        }
    }

    fun duplicate(product: VendorProduct) {
        viewModelScope.launch {
            runCatching { container.api.duplicateProduct(product.id) }.onSuccess { refresh() }
        }
    }

    fun signOut() {
        viewModelScope.launch {
            runCatching { container.api.logout() }
            container.session.clear()
            _state.value = AccountUiState()
        }
    }

    fun imageUrl(product: VendorProduct): String? =
        container.api.productImageUrl(product.images.firstOrNull(), "thumb")
}
