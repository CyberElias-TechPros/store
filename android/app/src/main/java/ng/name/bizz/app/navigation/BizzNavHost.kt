package ng.name.bizz.app.navigation

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.navigation.NavHostController
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.navArgument
import ng.name.bizz.app.AppContainer
import ng.name.bizz.app.ui.screens.account.AccountScreen
import ng.name.bizz.app.ui.screens.browse.CityScreen
import ng.name.bizz.app.ui.screens.browse.StoreScreen
import ng.name.bizz.app.ui.screens.home.HomeScreen
import ng.name.bizz.app.ui.screens.product.ProductDetailScreen
import ng.name.bizz.app.ui.screens.saved.SavedScreen
import ng.name.bizz.app.ui.screens.search.SearchScreen
import ng.name.bizz.app.ui.screens.vendor.PointsHubScreen
import ng.name.bizz.app.ui.screens.vendor.ProductFormScreen
import ng.name.bizz.app.ui.screens.vendor.StoreFormScreen
import ng.name.bizz.app.ui.screens.vendor.RequestsScreen
import ng.name.bizz.app.ui.screens.vendor.StoreSettingsScreen
import ng.name.bizz.app.ui.screens.vendor.VendorStorefrontScreen

/**
 * The whole graph. Four tabs (home, search, saved, account) plus the detail,
 * vendor, and points screens that push on top. Back is always `popBackStack`.
 */
@Composable
fun BizzNavHost(navController: NavHostController, container: AppContainer, modifier: Modifier = Modifier) {
    NavHost(navController = navController, startDestination = Routes.HOME, modifier = modifier) {
        composable(Routes.HOME) {
            HomeScreen(
                container = container,
                onOpenProduct = { navController.navigate(Routes.product(it.slug)) },
                onOpenSearch = { navController.navigateTab(Routes.search()) },
                onOpenCategory = { slug -> navController.navigateTab(Routes.search(category = slug)) },
                onOpenCity = { slug -> navController.navigate(Routes.city(slug)) },
            )
        }
        composable(
            Routes.SEARCH,
            arguments = listOf(
                navArgument("category") { type = NavType.StringType; defaultValue = "" },
                navArgument("city") { type = NavType.StringType; defaultValue = "" },
            ),
        ) { entry ->
            SearchScreen(
                container = container,
                category = entry.arguments?.getString("category")?.ifEmpty { null },
                city = entry.arguments?.getString("city")?.ifEmpty { null },
                onOpenProduct = { navController.navigate(Routes.product(it.slug)) },
            )
        }
        composable(Routes.SAVED) {
            SavedScreen(container = container, onOpenProduct = { navController.navigate(Routes.product(it.slug)) })
        }
        composable(Routes.ACCOUNT) {
            AccountScreen(
                container = container,
                onAddProduct = { navController.navigate(Routes.productForm(null)) },
                onEditProduct = { id -> navController.navigate(Routes.productForm(id)) },
                onOpenStoreForm = { navController.navigate(Routes.STORE_FORM) },
                onOpenStoreSettings = { navController.navigate(Routes.STORE_SETTINGS) },
                onOpenRequests = { navController.navigate(Routes.REQUESTS) },
                onOpenStorefront = { navController.navigate(Routes.VENDOR_STOREFRONT) },
                onOpenPointsHub = { navController.navigate(Routes.POINTS_HUB) },
            )
        }
        composable(Routes.PRODUCT, arguments = listOf(
            navArgument("slug") { type = NavType.StringType },
            navArgument("variant") { type = NavType.StringType; nullable = true; defaultValue = null },
        )) { entry ->
            val slug = entry.arguments?.getString("slug").orEmpty()
            ProductDetailScreen(
                container = container,
                slug = slug,
                initialVariant = entry.arguments?.getString("variant"),
                onBack = { navController.popBackStack() },
                onOpenProduct = { navController.navigate(Routes.product(it.slug)) },
                onOpenStore = { storeSlug -> navController.navigate(Routes.store(storeSlug)) },
            )
        }
        composable(Routes.STORE, arguments = listOf(navArgument("slug") { type = NavType.StringType })) { entry ->
            StoreScreen(
                container = container,
                slug = entry.arguments?.getString("slug").orEmpty(),
                onBack = { navController.popBackStack() },
                onOpenProduct = { navController.navigate(Routes.product(it.slug)) },
            )
        }
        composable(Routes.CITY, arguments = listOf(navArgument("slug") { type = NavType.StringType })) { entry ->
            CityScreen(
                container = container,
                slug = entry.arguments?.getString("slug").orEmpty(),
                onBack = { navController.popBackStack() },
                onOpenProduct = { navController.navigate(Routes.product(it.slug)) },
                onOpenStore = { storeSlug -> navController.navigate(Routes.store(storeSlug)) },
            )
        }
        composable(
            Routes.PRODUCT_FORM,
            arguments = listOf(navArgument("productId") { type = NavType.StringType; nullable = true; defaultValue = null }),
        ) { entry ->
            ProductFormScreen(
                container = container,
                productId = entry.arguments?.getString("productId"),
                onBack = { navController.popBackStack() },
            )
        }
        composable(Routes.REQUESTS) {
            RequestsScreen(container = container, onBack = { navController.popBackStack() })
        }
        composable(Routes.STORE_SETTINGS) {
            StoreSettingsScreen(container = container, onBack = { navController.popBackStack() })
        }
        composable(Routes.STORE_FORM) {
            StoreFormScreen(container = container, onBack = { navController.popBackStack() })
        }
        composable(Routes.VENDOR_STOREFRONT) {
            VendorStorefrontScreen(
                container = container,
                onBack = { navController.popBackStack() },
                onAddProduct = { navController.navigate(Routes.productForm(null)) },
                onEditProduct = { id -> navController.navigate(Routes.productForm(id)) },
                onOpenPointsHub = { navController.navigate(Routes.POINTS_HUB) },
            )
        }
        composable(Routes.POINTS_HUB) {
            PointsHubScreen(
                container = container,
                onBack = { navController.popBackStack() },
            )
        }
    }
}

/** Tab switches should not stack: pop back to the start, then go, restoring the tab's state. */
fun NavHostController.navigateTab(route: String) {
    navigate(route) {
        popUpTo(graph.startDestinationId) { saveState = true }
        launchSingleTop = true
        restoreState = true
    }
}
