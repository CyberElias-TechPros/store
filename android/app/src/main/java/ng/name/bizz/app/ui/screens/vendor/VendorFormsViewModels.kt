package ng.name.bizz.app.ui.screens.vendor

import android.net.Uri
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import ng.name.bizz.app.AppContainer
import ng.name.bizz.app.data.api.Category
import ng.name.bizz.app.data.api.ProductInput
import ng.name.bizz.app.data.api.ProductPatch
import ng.name.bizz.app.data.api.StoreInput
import ng.name.bizz.app.data.api.StorePatch
import ng.name.bizz.app.data.local.LocalListingDraft
import ng.name.bizz.app.data.local.listingDraftScope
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
    val published: Boolean = false,
    val originalStatus: String? = null,
    val appealStatus: String? = null,
    val appealMessage: String = "",
    val appealError: String? = null,
    val appealBusy: Boolean = false,
    val restored: Boolean = false,
    val loadError: String? = null,
    val categoriesError: Boolean = false,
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
    val valid: Boolean get() = !loading && loadError == null && name.trim().length in 2..200 &&
        priceMinor != null && !uploading && !saving && !appealBusy && (stockQuantity ?: 0) <= 1_000_000 &&
        (!published || originalStatus == "published" || description.trim().length >= 40)
    val visibilityChange: String? get() = (if (published) "published" else "draft")
        .takeIf { originalStatus != "hidden" && it != originalStatus }
    val visibilityLocked: Boolean get() = originalStatus == "hidden"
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

    private var draftScope: String? = null
    private var requestId = LocalListingDraft().requestId
    private var loadJob: kotlinx.coroutines.Job? = null

    init { load() }

    fun load() {
        if (loadJob?.isActive == true) return
        loadJob = viewModelScope.launch {
            try {
                if (productId == null && draftScope == null) {
                    val session = container.session.session.first()
                    val scope = listingDraftScope(container.baseUrl, session?.email)
                        ?: error("Sign in to create a listing.")
                    val draft = withContext(Dispatchers.IO) { container.listingDrafts.load(scope) }
                    draftScope = scope
                    if (draft != null) {
                        requestId = draft.requestId
                        _state.update { it.copy(name = draft.name, priceText = draft.price, description = draft.description,
                            categoryId = draft.categoryId, inStock = draft.inStock, stockQuantityText = draft.quantity,
                            compareAtText = draft.compareAt, published = draft.publish, photoKeys = draft.uploadedPhotos,
                            restored = true) }
                    }
                }
                if (productId != null && _state.value.originalStatus == null) {
                    val details = container.api.vendorProductDetails(productId)
                    val product = details.product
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
                            originalStatus = product.status,
                            appealStatus = details.appealStatus,
                            photoKeys = product.images,
                        )
                    }
                }
                _state.update { it.copy(loading = false, loadError = null) }
                try {
                    val categories = container.api.categories()
                    _state.update { it.copy(categories = categories, categoriesError = false) }
                } catch (error: Exception) {
                    if (error is CancellationException) throw error
                    _state.update { it.copy(categoriesError = true) }
                }
            } catch (error: Exception) {
                if (error is CancellationException) throw error
                _state.update { it.copy(loading = false, loadError = error.message ?: "Could not load the listing.") }
            }
        }
    }

    fun setAppealMessage(message: String) = _state.update { it.copy(appealMessage = message.take(2000)) }

    fun refreshAppeal() = appealRequest { id ->
        val details = container.api.vendorProductDetails(id)
        _state.update { current ->
            val statusChanged = current.originalStatus != details.product.status
            current.copy(appealStatus = details.appealStatus, originalStatus = details.product.status,
                published = if (statusChanged) details.product.status == "published" else current.published)
        }
    }

    fun submitAppeal() {
        val current = _state.value
        val message = current.appealMessage.trim()
        if (!current.visibilityLocked || current.appealStatus == "open" || message.length !in 20..2000) return
        appealRequest { id ->
            container.api.submitProductAppeal(id, message)
            _state.update { it.copy(appealStatus = "open", appealMessage = "") }
        }
    }

    private fun appealRequest(request: suspend (String) -> Unit) {
        val id = productId ?: return
        if (_state.value.appealBusy || _state.value.saving) return
        _state.update { it.copy(appealBusy = true, appealError = null) }
        viewModelScope.launch {
            try {
                request(id)
            } catch (error: Exception) {
                if (error is CancellationException) throw error
                _state.update { it.copy(appealError = error.message ?: "Could not reach appeals. Try again.") }
            } finally {
                _state.update { it.copy(appealBusy = false) }
            }
        }
    }

    private fun edit(change: (ProductFormState) -> ProductFormState) {
        if (_state.value.saving) return
        _state.update(change)
        persistLocalDraft()
    }

    private fun persistLocalDraft() {
        val scope = draftScope ?: return
        val state = _state.value
        container.listingDrafts.save(scope, LocalListingDraft(requestId, state.name, state.priceText,
            state.description, state.categoryId, state.inStock, state.stockQuantityText, state.compareAtText,
            state.published, state.photoKeys))
    }

    fun discardLocalDraft() {
        val scope = draftScope ?: return
        if (_state.value.saving || _state.value.uploading) return
        container.listingDrafts.clear(scope)
        requestId = LocalListingDraft().requestId
        _state.update { ProductFormState(loading = false, categories = it.categories, categoriesError = it.categoriesError) }
    }

    fun setName(value: String) = edit { it.copy(name = value.take(200)) }
    fun setPrice(value: String) = edit { it.copy(priceText = value.filter { c -> c.isDigit() || c == '.' || c == ',' }.take(19)) }
    fun setDescription(value: String) = edit { it.copy(description = value.take(4000)) }
    fun setInStock(value: Boolean) = edit { it.copy(inStock = value) }
    fun setStockQuantity(value: String) =
        edit { it.copy(stockQuantityText = value.filter { c -> c.isDigit() }.take(7)) }
    fun setCompareAt(value: String) =
        edit { it.copy(compareAtText = value.filter { c -> c.isDigit() || c == '.' || c == ',' }.take(19)) }
    fun setPublished(value: Boolean) = edit { if (it.visibilityLocked) it else it.copy(published = value) }
    fun setCategory(id: String?) = edit { it.copy(categoryId = id) }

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

    fun applySeoDraft() = edit { current ->
        val draft = current.seoDraft ?: return@edit current
        current.copy(name = draft.title ?: current.name, description = draft.description ?: current.description, seoDraft = null)
    }

    /** Decode → three WebP variants → upload → remember the base key. */
    fun addPhoto(uri: Uri) {
        if (_state.value.saving || _state.value.uploading || _state.value.photoKeys.size >= 4) return
        viewModelScope.launch {
            _state.update { it.copy(uploading = true, error = null) }
            try {
                val variants = ProductImagePipeline.fromUri(container.appContext, uri)
                val key = container.api.uploadProductImage(variants)
                edit { it.copy(photoKeys = it.photoKeys + key) }
            } catch (error: Exception) {
                if (error is CancellationException) throw error
                _state.update { it.copy(error = error.message ?: "Upload failed.") }
            } finally {
                _state.update { it.copy(uploading = false) }
            }
        }
    }

    fun removePhoto(index: Int) = edit { it.copy(photoKeys = it.photoKeys.filterIndexed { i, _ -> i != index }) }

    fun submit() {
        val current = _state.value
        val price = current.priceMinor ?: return
        if (!current.valid) return
        val scope = draftScope
        persistLocalDraft()
        _state.update { it.copy(saving = true, error = null) }
        viewModelScope.launch {
            try {
                val status = if (current.published) "published" else "draft"
                val stock = if (current.inStock) "in_stock" else "out_of_stock"
                val existing = current.existingId
                if (existing == null) {
                    val currentScope = scope ?: error("Sign in to save a listing.")
                    check(currentScope == listingDraftScope(container.baseUrl, container.session.session.first()?.email)) {
                        "The signed-in account changed. Open Add product again."
                    }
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
                        requestId = requestId,
                    )
                    container.listingDrafts.clear(currentScope)
                } else {
                    container.api.patchProduct(
                        existing,
                        ProductPatch(
                            name = current.name.trim(),
                            priceMinor = price,
                            categoryId = current.categoryId,
                            stockStatus = stock,
                            stockQuantity = current.stockQuantity,
                            compareAtPriceMinor = current.compareAtMinor,
                            status = current.visibilityChange,
                            description = current.description.trim().ifEmpty { null },
                            images = current.photoKeys,
                        ),
                        clearEditorFields = true,
                    )
                }
                _events.send(VendorFormEvent.Saved)
            } catch (error: Exception) {
                if (error is CancellationException) throw error
                _state.update { it.copy(saving = false, error = error.message ?: "Could not save.") }
            }
        }
    }

    fun duplicate() {
        val current = _state.value
        val existing = current.existingId ?: return
        if (current.saving || current.visibilityLocked) return
        _state.update { it.copy(saving = true, error = null) }
        viewModelScope.launch {
            try {
                container.api.duplicateProduct(existing)
                _events.send(VendorFormEvent.Saved)
            } catch (error: Exception) {
                if (error is CancellationException) throw error
                _state.update { it.copy(saving = false, error = error.message ?: "Could not duplicate.") }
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
    val storeStatus: String? = null,
    val appealStatus: String? = null,
    val appealMessage: String = "",
    val appealError: String? = null,
    val appealBusy: Boolean = false,
    val title: String = "",
    val description: String = "",
    val city: String = "",
    val whatsapp: String = "",
    val deliveryTerms: String = "",
    val paymentTerms: String = "",
    val weeklyHours: String = "",
    val hoursZone: String = "",
    val hoursExceptions: String = "",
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
                            storeStatus = store.status,
                            title = store.title,
                            description = store.description.orEmpty(),
                            city = store.city.orEmpty(),
                            whatsapp = store.whatsappE164,
                            deliveryTerms = store.deliveryTerms.orEmpty(),
                            paymentTerms = store.paymentTerms.orEmpty(),
                            weeklyHours = store.openingHours?.weekly.orEmpty(),
                            hoursZone = store.openingHours?.timeZone.orEmpty(),
                            hoursExceptions = store.openingHours?.exceptions.orEmpty(),
                            kingschatUserId = store.kingschatUserId.orEmpty(),
                        )
                    }
                    refreshStoreAppeal()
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
    fun setAppealMessage(value: String) = _state.update { it.copy(appealMessage = value.take(2000)) }

    fun refreshStoreAppeal() = appealRequest { id ->
        val result = container.api.storeAppeal(id)
        _state.update { it.copy(storeStatus = result.storeStatus, appealStatus = result.appealStatus) }
    }

    fun submitStoreAppeal() {
        val current = _state.value
        val message = current.appealMessage.trim()
        if (current.storeStatus != "suspended" || current.appealStatus == "open" || message.length !in 20..2000) return
        appealRequest { id ->
            container.api.submitStoreAppeal(id, message)
            _state.update { it.copy(appealStatus = "open", appealMessage = "") }
        }
    }

    private fun appealRequest(request: suspend (String) -> Unit) {
        val id = _state.value.storeId ?: return
        if (_state.value.appealBusy || _state.value.saving) return
        _state.update { it.copy(appealBusy = true, appealError = null) }
        viewModelScope.launch {
            try { request(id) } catch (error: Exception) {
                if (error is CancellationException) throw error
                _state.update { it.copy(appealError = error.message ?: "Could not reach appeals. Try again.") }
            } finally { _state.update { it.copy(appealBusy = false) } }
        }
    }

    fun setWeeklyHours(value: String) = _state.update { it.copy(weeklyHours = value.take(500)) }
    fun setHoursZone(value: String) = _state.update { it.copy(hoursZone = value.take(64)) }
    fun setHoursExceptions(value: String) = _state.update { it.copy(hoursExceptions = value.take(300)) }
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
                        openingHours = if (current.weeklyHours.isBlank() && current.hoursZone.isBlank() && current.hoursExceptions.isBlank()) null
                        else ng.name.bizz.app.data.api.StoreHours(current.weeklyHours.trim(), current.hoursZone.trim(), current.hoursExceptions.trim().ifEmpty { null }),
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
