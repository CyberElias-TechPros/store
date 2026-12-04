package ng.name.bizz.app.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import ng.name.bizz.app.util.Links

/**
 * Blocking screen for a build too old to talk to the API.
 *
 * **Only shown when the server sets a non-zero minimum** — see
 * [ng.name.bizz.app.data.config.RemoteConfigStore.requiresUpdate]. That
 * asymmetry is deliberate: a gate that defaults to closed would brick every
 * install the first time the config endpoint returned something unexpected,
 * and there is no way to push a fix to a bricked app. Default open, closed
 * explicitly.
 *
 * The reason this exists at all: without it, every server-side change is a
 * silent break for the users who never update — and those are precisely the
 * users on the oldest build.
 */
@Composable
fun UpdateRequired(
    appStoreUrl: String?,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    Column(
        modifier = modifier
            .fillMaxSize()
            .safeDrawingPadding()
            .padding(horizontal = 32.dp, vertical = 32.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(
            "Update Bizz to continue",
            style = MaterialTheme.typography.headlineSmall,
            textAlign = TextAlign.Center,
        )
        Text(
            "This version can no longer talk to our servers. A newer version is " +
                "available in the Galaxy Store — installing it keeps your saved " +
                "products and your sign-in.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
        )
        Button(
            onClick = { appStoreUrl?.let { Links.open(context, it) } },
            // No URL means no way to update: show the explanation rather than a
            // button that does nothing when tapped.
            enabled = appStoreUrl != null,
            modifier = Modifier
                .fillMaxWidth()
                .height(52.dp),
            shape = RoundedCornerShape(50),
            colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.primary),
        ) {
            Text("Open Galaxy Store", style = MaterialTheme.typography.titleMedium)
        }
        if (appStoreUrl == null) {
            Text(
                "Search for \"Bizz\" in the Galaxy Store to update.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
            )
        }
    }
}
