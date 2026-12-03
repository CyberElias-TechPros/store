package ng.name.bizz.app

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import ng.name.bizz.app.data.session.SignInState
import ng.name.bizz.app.navigation.BizzNavHost
import ng.name.bizz.app.navigation.DeepLink
import ng.name.bizz.app.navigation.Routes
import ng.name.bizz.app.navigation.navigateTab
import ng.name.bizz.app.ui.components.OfflineBanner
import ng.name.bizz.app.ui.theme.BizzTheme

/**
 * Root: theme, scaffold with a bottom bar on the four tabs, the nav host,
 * the offline banner, and the sign-in overlay that follows from a magic-link
 * tap. Deep links are consumed once here and handed to the nav host.
 */
@Composable
fun BizzApp(
    container: AppContainer,
    deepLink: DeepLink?,
    onDeepLinkConsumed: () -> Unit,
) {
    BizzTheme {
        val navController = rememberNavController()
        val backStackEntry by navController.currentBackStackEntryAsState()
        val currentDestination = backStackEntry?.destination
        val currentRoute = currentDestination?.route.orEmpty()
        val showBottomBar = Tab.entries.any { it.routeMatches(currentRoute) }

        val session by container.session.session.collectAsStateWithLifecycle(initialValue = container.session.current)
        val online by container.network.isOnline.collectAsStateWithLifecycle(initialValue = true)
        val signInState by container.signIn.state.collectAsStateWithLifecycle()
        val snackbar = remember { SnackbarHostState() }

        LaunchedEffect(deepLink) {
            when (val link = deepLink) {
                is DeepLink.VerifyToken -> container.signIn.signInWithToken(link.token)
                is DeepLink.Product -> navController.navigate(Routes.product(link.slug)) { launchSingleTop = true }
                is DeepLink.Store -> navController.navigate(Routes.store(link.slug)) { launchSingleTop = true }
                null -> Unit
            }
            if (deepLink != null) onDeepLinkConsumed()
        }
        LaunchedEffect(signInState) {
            when (val state = signInState) {
                is SignInState.Success -> {
                    snackbar.showSnackbar("Signed in as ${state.email}")
                    navController.navigateTab(Routes.ACCOUNT)
                    container.signIn.reset()
                }
                else -> Unit
            }
        }

        Box(Modifier.fillMaxSize()) {
        Scaffold(
            containerColor = MaterialTheme.colorScheme.background,
            contentWindowInsets = WindowInsets(0, 0, 0, 0), // bars handle their own insets
            snackbarHost = { SnackbarHost(snackbar) },
            bottomBar = {
                if (showBottomBar) {
                    Column(Modifier.windowInsetsPadding(WindowInsets.navigationBars)) {
                        androidx.compose.material3.HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                        NavigationBar(
                            containerColor = MaterialTheme.colorScheme.surfaceContainerLowest,
                        ) {
                            Tab.entries.forEach { tab ->
                                val selected = tab.routeMatches(currentRoute)
                                NavigationBarItem(
                                    selected = selected,
                                    onClick = { navController.navigateTab(tab.route) },
                                    icon = { Icon(tab.icon, contentDescription = tab.label) },
                                    label = { Text(tab.label) },
                                    colors = androidx.compose.material3.NavigationBarItemDefaults.colors(
                                        selectedIconColor = ng.name.bizz.app.ui.theme.BizzOrange,
                                        selectedTextColor = ng.name.bizz.app.ui.theme.BizzOrange,
                                        indicatorColor = MaterialTheme.colorScheme.surfaceVariant,
                                        unselectedIconColor = MaterialTheme.colorScheme.onSurfaceVariant,
                                        unselectedTextColor = MaterialTheme.colorScheme.onSurfaceVariant,
                                    ),
                                )
                            }
                        }
                    }
                }
            },
        ) { padding ->
            Column(
                Modifier
                    .fillMaxSize()
                    .windowInsetsPadding(WindowInsets.statusBars)
                    .padding(padding),
            ) {
                if (!online) OfflineBanner()
                BizzNavHost(navController = navController, container = container, modifier = Modifier.fillMaxSize())
            }
        }

        when (val state = signInState) {
            SignInState.InProgress -> Surface(
                modifier = Modifier.fillMaxSize().zIndex(10f),
                color = Color.Black.copy(alpha = 0.6f),
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        CircularProgressIndicator(color = MaterialTheme.colorScheme.primary)
                        Text("Signing you in…", modifier = Modifier.padding(top = 12.dp), color = Color.White)
                    }
                }
            }
            is SignInState.Failed -> AlertDialog(
                onDismissRequest = { container.signIn.reset() },
                confirmButton = { TextButton(onClick = { container.signIn.reset() }) { Text("OK") } },
                title = { Text(if (state.suspended) "Account suspended" else "Sign-in link not valid") },
                text = { Text(state.reason) },
            )
            else -> Unit
        }
        }
    }
}

private enum class Tab(val label: String, val icon: androidx.compose.ui.graphics.vector.ImageVector, val route: String, val routePrefix: String) {
    HOME("Home", Icons.Default.Home, Routes.HOME, "home"),
    SEARCH("Search", Icons.Default.Search, Routes.search(), "search"),
    SAVED("Saved", Icons.Default.Favorite, Routes.SAVED, "saved"),
    ACCOUNT("Account", Icons.Default.Person, Routes.ACCOUNT, "account");

    fun routeMatches(current: String): Boolean = current.startsWith(routePrefix)
}
