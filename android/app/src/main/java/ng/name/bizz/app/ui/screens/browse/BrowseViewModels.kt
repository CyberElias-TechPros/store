package ng.name.bizz.app.ui.screens.browse

import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.launch
import ng.name.bizz.app.AppContainer
import ng.name.bizz.app.data.api.CityResponse
import ng.name.bizz.app.data.api.ProductCard
import ng.name.bizz.app.data.api.StoreResponse
import ng.name.bizz.app.ui.screens.LoadViewModel

/** A store page and a city page are both "a list of cards under a header". */
abstract class BrowseViewModel<T>(protected val container: AppContainer) : LoadViewModel<T>() {
    fun toggleSave(card: ProductCard) {
        viewModelScope.launch { container.favorites.toggle(card) }
    }
}

class StoreViewModel(container: AppContainer, private val slug: String) : BrowseViewModel<StoreResponse>(container) {
    override suspend fun fetch(): StoreResponse = container.api.store(slug)
}

class CityViewModel(container: AppContainer, private val slug: String) : BrowseViewModel<CityResponse>(container) {
    override suspend fun fetch(): CityResponse = container.api.city(slug)
}
