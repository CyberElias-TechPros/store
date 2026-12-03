package ng.name.bizz.app.data.config

import kotlinx.serialization.Serializable

/**
 * The remote-config document from `/api/v1/mobile/config`.
 *
 * **Every field has a default**, because two things go wrong otherwise:
 *
 * 1. An old APK meeting a new server. The decoder sets `ignoreUnknownKeys`, so
 *    extra fields are ignored; a *missing* field must fall back to the value
 *    baked into the APK, never to null-and-crash.
 * 2. A first launch with no network. [RemoteDefaults] is what renders, so the
 *    app never depends on this document to show correct copy.
 *
 * Nothing here can make the app do something it was not compiled to do. It is
 * values — copy, a banner, a toggle, a version gate — which is the only kind of
 * remote configuration that is allowed on this store. See
 * `docs/android-remote-updates.md` and Galaxy Store rules 1.1.8 / 1.2.8 / 3.2.2.
 */
@Serializable
data class MobileConfigDto(
    val version: Int = 1,
    val brand: BrandDto = BrandDto(),
    val supportEmail: String? = null,
    /**
     * Releases below this `versionCode` are refused and sent to the store.
     * **0 means no minimum** — the server never sends a negative, and treating
     * an absent value as 0 means a config outage can never lock anyone out.
     */
    val minSupportedVersionCode: Int = 0,
    val announcement: AnnouncementDto? = null,
    /** Where "update" sends the user. Null keeps the button, hides the action. */
    val appStoreUrl: String? = null,
)

@Serializable
data class BrandDto(
    val name: String = "Bizz",
    val domain: String = "bizz.name.ng",
)

@Serializable
data class AnnouncementDto(
    /**
     * Dismissal is stored against this id, so a copy edit does not resurrect a
     * banner the user already dismissed — but a new id does, deliberately.
     */
    val id: String = "announcement",
    val text: String = "",
    val actionLabel: String? = null,
    /**
     * One of `points`, `search`, `saved`, `account`, `open-store:<slug>`.
     *
     * A closed vocabulary: [ng.name.bizz.app.navigation.RemoteRoute] resolves
     * these and returns null for anything else, which is why a compromised
     * config still cannot navigate anywhere the app does not already go.
     */
    val actionRoute: String? = null,
) {
    val hasAction: Boolean get() = !actionLabel.isNullOrBlank() && !actionRoute.isNullOrBlank()
}

/**
 * The values compiled into the APK, used before the first successful fetch and
 * whenever the network is unavailable.
 *
 * These must stay identical to `res/values/strings.xml` where they overlap —
 * `RemoteStrings` is the single place both are read from, so drift shows up as
 * one wrong word rather than two contradicting ones.
 */
object RemoteDefaults {
    const val BRAND_NAME = "Bizz"
    const val BRAND_DOMAIN = "bizz.name.ng"
    const val SUPPORT_EMAIL = "cyberelias.tk@gmail.com"

    /** 0 = gate disabled, which is the correct default for a build that has never been reviewed. */
    const val MIN_SUPPORTED_VERSION_CODE = 0

    val config: MobileConfigDto = MobileConfigDto(
        brand = BrandDto(BRAND_NAME, BRAND_DOMAIN),
        supportEmail = SUPPORT_EMAIL,
        minSupportedVersionCode = MIN_SUPPORTED_VERSION_CODE,
        announcement = null,
        appStoreUrl = null,
    )
}
