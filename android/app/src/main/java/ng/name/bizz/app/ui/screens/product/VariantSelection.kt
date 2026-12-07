package ng.name.bizz.app.ui.screens.product

import ng.name.bizz.app.data.api.ProductVariant

/** Change only the tapped axis. An impossible combination never silently changes another axis. */
internal fun chooseVariant(
    variants: List<ProductVariant>, current: ProductVariant?, axis: String, value: String,
): ProductVariant? {
    val required = current?.options.orEmpty().associate { it.name to it.value } + (axis to value)
    val candidates = variants.filter { variant ->
        required.all { (name, wanted) -> variant.options.any { it.name == name && it.value == wanted } }
    }
    return candidates.firstOrNull { it.available } ?: candidates.firstOrNull()
}
