package ng.name.bizz.app.ui.screens.vendor

import android.net.Uri
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import ng.name.bizz.app.AppContainer
import ng.name.bizz.app.data.api.Category
import ng.name.bizz.app.data.api.ProductInput
import ng.name.bizz.app.data.api.ProductPatch
import ng.name.bizz.app.data.api.StoreInput
import ng.name.bizz.app.data.api.StorePatch
import ng.name.bizz.app.media.ProductImagePipeline
import ng.name.bizz.app.util.Money
import ng.name.bizz.app.util.Slug

/** One-shot outcomes the screens turn into navigation. */
sealed interface VendorFormEvent {
    data object Saved : VendorFormEvent
    data class Failed(val message: String) : VendorFormEvent
}

data class ProductFormState(
    val loading: Boolean = true,
    val existingId: String? = null,
    val name: String = "",
    val priceText: String = "",
    val description: String = "",
    val categoryId: String? = null,
    val inStock: Boolean = true,
    /** Free text: an empty box means "not counting", which is not zero. */
    val stockQuantityText: String = "",
    /** The old price, free text, for a sale. */
    val compareAtText: String = "",
    val published: Boolean = true,
    /** R2 base keys already uploaded (`products/<uuid>`). */
    val photoKeys: List<String> = emptyList(),
    val uploading: Boolean = false,
    val drafting: Boolean = false,
    val seoDraft: ng.name.bizz.app.data.api.SeoDraft? = null,
    val saving: Boolean = false,
    val error: String? = null,
    val categories: List<Category> = emptyList(),
) {
    val priceMinor: Long? get() = Money.parsePositiveMinor(priceText)
    /** Null = not counting. Zero = sold out. The distinction is the feature. */
    val stockQuantity: Int? get() = stockQuantityText.trim().toIntOrNull()?.coerceAtLeast(0)
    /** Only a real sale: strictly above the price, and only against one price. */
    val compareAtMinor: Long?
        get() {
            val now = priceMinor ?: return null
            val was = Money.parsePositiveMinor(compareAtText) ?: return null
            return if (was > now) was else null
        }
    val valid: Boolean get() = name.trim().length >= 2 && priceMinor != null && !uploading && !saving
}

/**
 * Create or edit a product. Photos are processed on the device into the three
 * WebP variants the server expects and uploaded one at a time; the form holds
 * the returned base keys and posts them with the product, exactly as the web
 * form does.
 */
class ProductFormViewModel(
    private val container: AppContainer,
    private val productId: String?,
) : ViewModel() {
    private val _state = MutableStateFlow(ProductFormState(existingId = productId))
    val state: StateFlow<ProductFormState> = _state.asStateFlow()

    private val _events = Channel<VendorFormEvent>(Channel.BUFFERED)
    val events: Flow<VendorFormEvent> = _events.receiveAsFlow()

    init {
        load()
    }

    private fun load() {
        viewModelScope.launch {
            try {
                val categories = container.api.categories()
                _state.update { it.copy(categories = categories) }
                if (productId != null) {
                    val product = container.api.vendorProduct(productId)
                    _state.update {
                        it.copy(
                            name = product.name,
                            priceText = Money.format(product.priceMinor, product.currency).filter { c -> c.isDigit() || c == ',' || c == '.' },
                            description = product.description.orEmpty(),
                            categoryId = product.categoryId,
                            inStock = product.stockStatus == "in_stock",
                            stockQuantityText = product.stockQuantity?.toString().orEmpty(),
                            compareAtText = product.compareAtPriceMinor
                                ?.let { minor -> Money.format(minor, product.currency) }
                                ?.filter { c -> c.isDigit() || c == ',' || c == '.' }
                                .orEmpty(),
                            published = product.status == "published",
                            photoKeys = product.images,
                        )
                    }
                }
                _state.update { it.copy(loading = false) }
            } catch (error: Exception) {
                _state.update { it.copy(loading = false, error = error.message ?: "Could not load.") }
            }
        }
    }

    fun setName(value: String) = _state.update { it.copy(name = value) }
    fun setPrice(value: String) = _state.update { it.copy(priceText = value.filter { c -> c.isDigit() || c == '.' || c == ',' }) }
    fun setDescription(value: String) = _state.update { it.copy(description = value) }
    fun setInStock(value: Boolean) = _state.update { it.copy(inStock = value) }
    fun setStockQuantity(value: String) =
        _state.update { it.copy(stockQuantityText = value.filter { c -> c.isDigit() }.take(7)) }
    fun setCompareAt(value: String) =
        _state.update { it.copy(compareAtText = value.filter { c -> c.isDigit() || c == '.' || c == ',' }) }
    fun setPublished(value: Boolean) = _state.update { it.copy(published = value) }
    fun setCategory(id: String?) = _state.update { it.copy(categoryId = id) }

    fun generateSeoDraft(includePhotos: Boolean, includeVisualSearch: Boolean) {
        val id = _state.value.existingId ?: return
        if (_state.value.drafting) return
        viewModelScope.launch {
            _state.update { it.copy(drafting = true, seoDraft = null, error = null) }
            try {
                val draft = container.api.generateSeoDraft(id, includePhotos = includePhotos, includeVisualSearch = includeVisualSearch)
                _state.update { it.copy(seoDraft = draft) }
            } catch (error: Exception) {
                if (error is kotlinx.coroutines.CancellationException) throw error
                _state.update { it.copy(error = error.message ?: "Couldn't draft listing copy.") }
            } finally {
                _state.update { it.copy(drafting = false) }
            }
        }
    }

    fun dismissSeoDraft() = _state.update { it.copy(seoDraft = null) }

    fun applySeoDraft() = _state.update { current ->
        val draft = current.seoDraft ?: return@update current
        current.copy(name = draft.title ?: current.name, description = draft.description ?: current.description, seoDraft = null)
    }

    /** Decode → three WebP variants → upload → remember the base key. */
    fun addPhoto(uri: Uri) {
        if (_state.value.uploading || _state.value.photoKeys.size >= 4) return
        viewModelScope.launch {
            _state.update { it.copy(uploading = true, error = null) }
            try {
                val variants = ProductImagePipeline.fromUri(container.appContext, uri)
                val key = container.api.uploadProductImage(variants)
                _state.update { it.copy(photoKeys = it.photoKeys + key) }
            } catch (error: Exception) {
                _state.update { it.copy(error = error.message ?: "Upload failed.") }
            } finally {
                _state.update { it.copy(uploading = false) }
            }
        }
    }

    fun removePhoto(index: Int) = _state.update { it.copy(photoKeys = it.photoKeys.filterIndexed { i, _ -> i != index }) }

    fun submit() {
        val current = _state.value
        val price = current.priceMinor ?: return
        if (!current.valid) return
        viewModelScope.launch {
            _state.update { it.copy(saving = true, error = null) }
            try {
                val status = if (current.published) "published" else "draft"
                val stock = if (current.inStock) "in_stock" else "out_of_stock"
                val existing = current.existingId
                if (existing == null) {
                    container.api.createProduct(
                        ProductInput(
                            name = current.name.trim(),
                            priceMinor = price,
                            categoryId = current.categoryId,
                            stockStatus = stock,
                            stockQuantity = current.stockQuantity,
                            compareAtPriceMinor = current.compareAtMinor,
                            status = status,
                            description = current.description.trim().ifEmpty { null },
                            images = current.photoKeys,
                        ),
                    )
                } else {
                    container.api.patchProduct(
                        existing,
                        ProductPatch(
                            name = current.name.trim(),
                            priceMinor = price,
                            categoryId = current.categoryId,
                            stockStatus = stock,
                            // Sent through `jsonOut`, so a null here *clears*
                            // the count rather than leaving the old number.
                            stockQuantity = current.stockQuantity,
                            compareAtPriceMinor = current.compareAtMinor,
                            status = status,
                            description = current.description.trim().ifEmpty { null },
                            images = current.photoKeys,
                        ),
                    )
                }
                _events.send(VendorFormEvent.Saved)
            } catch (error: Exception) {
                _state.update { it.copy(saving = false, error = error.message ?: "Could not save.") }
            }
        }
    }

    fun duplicate() {
        val existing = _state.value.existingId ?: return
        viewModelScope.launch {
            try {
                container.api.duplicateProduct(existing)
                _events.send(VendorFormEvent.Saved)
            } catch (error: Exception) {
                _state.update { it.copy(error = error.message ?: "Could not duplicate.") }
            }
        }
    }

    fun photoUrl(baseKey: String): String? = container.api.productImageUrl(baseKey, "thumb")
}

data class StoreFormState(
    val businessName: String = "",
    val slug: String = "",
    val slugEdited: Boolean = false,
    val slugCheck: String? = null,
    val slugAvailable: Boolean? = null,
    val city: String = "",
    val whatsapp: String = "+234",
    val categoryId: String? = null,
    val description: String = "",
    val logoKey: String? = null,
    val rulesAccepted: Boolean = false,
    val uploadingLogo: Boolean = false,
    val saving: Boolean = false,
    val checkingSlug: Boolean = false,
    val error: String? = null,
    val categories: List<Category> = emptyList(),
) {
    val valid: Boolean
        get() = businessName.trim().length >= 2 && Slug.isValidStoreSlug(slug) && whatsappIsValid(whatsapp) &&
            rulesAccepted && !uploadingLogo && !saving && city.trim().length >= 2
}

/** Same E.164 rule as `stores/schema.ts`: `+` then 8–15 digits. */
fun whatsappIsValid(value: String): Boolean {
    val trimmed = value.replace(Regex("[\\s()-]"), "")
    return Regex("^\\+[1-9]\\d{7,14}$").matches(trimmed)
}

/** Onboarding: open a store. One store per merchant in v1 — the server enforces it. */
class StoreFormViewModel(private val container: AppContainer) : ViewModel() {
    private val _state = MutableStateFlow(StoreFormState())
    val state: StateFlow<StoreFormState> = _state.asStateFlow()

    private val _events = Channel<VendorFormEvent>(Channel.BUFFERED)
    val events: Flow<VendorFormEvent> = _events.receiveAsFlow()

    init {
        viewModelScope.launch {
            runCatching { container.api.categories() }.onSuccess { list -> _state.update { it.copy(categories = list) } }
        }
    }

    fun setBusinessName(value: String) = _state.update {
        it.copy(businessName = value, slug = if (it.slugEdited) it.slug else Slug.slugify(value), slugAvailable = null, slugCheck = null)
    }

    fun setSlug(value: String) = _state.update {
        it.copy(slug = Slug.slugify(value).take(60), slugEdited = true, slugAvailable = null, slugCheck = null)
    }

    fun setCity(value: String) = _state.update { it.copy(city = value) }
    fun setWhatsapp(value: String) = _state.update { it.copy(whatsapp = value) }
    fun setDescription(value: String) = _state.update { it.copy(description = value) }
    fun setCategory(id: String?) = _state.update { it.copy(categoryId = id) }
    fun setRulesAccepted(value: Boolean) = _state.update { it.copy(rulesAccepted = value) }

    fun checkSlug() {
        val slug = _state.value.slug
        if (!Slug.isValidStoreSlug(slug)) return
        viewModelScope.launch {
            _state.update { it.copy(checkingSlug = true) }
            try {
                val result = container.api.checkSlug(slug)
                _state.update {
                    it.copy(
                        checkingSlug = false,
                        slugAvailable = result.available,
                        slugCheck = if (result.available) "bizz.name.ng/store/$slug is available" else "Taken — try ${result.suggestion ?: "another"}",
                    )
                }
            } catch (error: Exception) {
                _state.update { it.copy(checkingSlug = false, slugCheck = error.message) }
            }
        }
    }

    fun addLogo(uri: Uri) {
        if (_state.value.uploadingLogo) return
        viewModelScope.launch {
            _state.update { it.copy(uploadingLogo = true, error = null) }
            try {
                val jpeg = ProductImagePipeline.logoFromUri(container.appContext, uri)
                val key = container.api.uploadLogo(jpeg)
                _state.update { it.copy(logoKey = key) }
            } catch (error: Exception) {
                _state.update { it.copy(error = error.message ?: "Logo upload failed.") }
            } finally {
                _state.update { it.copy(uploadingLogo = false) }
            }
        }
    }

    fun submit() {
        val current = _state.value
        if (!current.valid) return
        viewModelScope.launch {
            _state.update { it.copy(saving = true, error = null) }
            try {
                container.api.createStore(
                    StoreInput(
                        businessName = current.businessName.trim(),
                        slug = current.slug,
                        city = current.city.trim(),
                        whatsappE164 = current.whatsapp.replace(Regex("[\\s()-]"), ""),
                        categoryId = current.categoryId,
                        description = current.description.trim().ifEmpty { null },
                        logoKey = current.logoKey,
                        rulesAccepted = true,
                    ),
                )
                _events.send(VendorFormEvent.Saved)
            } catch (error: Exception) {
                _state.update { it.copy(saving = false, error = error.message ?: "Could not create the store.") }
            }
        }
    }

    fun logoUrl(): String? = container.api.mediaUrl(_state.value.logoKey)
}

data class StoreSettingsState(
    val loading: Boolean = true,
    val storeId: String? = null,
    val slug: String = "",
    val title: String = "",
    val description: String = "",
    val city: String = "",
    val whatsapp: String = "",
    val deliveryTerms: String = "",
    val paymentTerms: String = "",
    val kingschatUserId: String = "",
    val saving: Boolean = false,
    val error: String? = null,
) {
    val valid: Boolean get() = title.trim().length >= 2 && whatsappIsValid(whatsapp) && !saving
}

/**
 * Edit the shop's settings from the phone.
 *
 * The app could open a store and could never change one afterwards — the vendor
 * had to find a browser to fix a typo in their own address. `PATCH /stores/:id`
 * existed the whole time; the client simply had no screen and no call.
 *
 * One rule drives the whole thing: what the vendor types is what gets sent,
 * including empty. Empty means "remove it", not "leave it alone", so clearing
 * the delivery terms in this form really does clear them on the storefront.
 * That is why [StorePatch] goes out through the write encoder.
 */
class StoreSettingsViewModel(private val container: AppContainer) : ViewModel() {
    private val _state = MutableStateFlow(StoreSettingsState())
    val state: StateFlow<StoreSettingsState> = _state.asStateFlow()

    private val _events = Channel<VendorFormEvent>(Channel.BUFFERED)
    val events: Flow<VendorFormEvent> = _events.receiveAsFlow()

    init {
        viewModelScope.launch {
            try {
                val store = container.api.myStores().firstOrNull()
                if (store == null) {
                    _state.update { it.copy(loading = false, error = "You do not have a store yet.") }
                } else {
                    _state.update {
                        it.copy(
                            loading = false,
                            storeId = store.id,
                            slug = store.slug,
                            title = store.title,
                            description = store.description.orEmpty(),
                            city = store.city.orEmpty(),
                            whatsapp = store.whatsappE164,
                            deliveryTerms = store.deliveryTerms.orEmpty(),
                            paymentTerms = store.paymentTerms.orEmpty(),
                            kingschatUserId = store.kingschatUserId.orEmpty(),
                        )
                    }
                }
            } catch (error: Exception) {
                _state.update { it.copy(loading = false, error = error.message ?: "Could not load your store.") }
            }
        }
    }

    fun setTitle(value: String) = _state.update { it.copy(title = value) }
    fun setDescription(value: String) = _state.update { it.copy(description = value.take(1000)) }
    fun setCity(value: String) = _state.update { it.copy(city = value) }
    fun setWhatsapp(value: String) = _state.update { it.copy(whatsapp = value) }
    fun setDeliveryTerms(value: String) = _state.update { it.copy(deliveryTerms = value.take(400)) }
    fun setPaymentTerms(value: String) = _state.update { it.copy(paymentTerms = value.take(400)) }
    fun setKingschatUserId(value: String) =
        _state.update { it.copy(kingschatUserId = value.trim().take(64)) }

    fun submit() {
        val current = _state.value
        val id = current.storeId ?: return
        if (!current.valid) return
        viewModelScope.launch {
            _state.update { it.copy(saving = true, error = null) }
            try {
                container.api.patchStore(
                    id,
                    StorePatch(
                        title = current.title.trim(),
                        description = current.description.trim().ifEmpty { null },
                        city = current.city.trim().ifEmpty { null },
                        whatsappE164 = current.whatsapp.replace(Regex("[\\s()-]"), ""),
                        deliveryTerms = current.deliveryTerms.trim().ifEmpty { null },
                        paymentTerms = current.paymentTerms.trim().ifEmpty { null },
                        kingschatUserId = current.kingschatUserId.trim().ifEmpty { null },
                    ),
                )
                _events.send(VendorFormEvent.Saved)
            } catch (error: Exception) {
                _state.update { it.copy(saving = false, error = error.message ?: "Could not save.") }
            }
        }
    }
}
