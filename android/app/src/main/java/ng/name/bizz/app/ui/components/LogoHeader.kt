package ng.name.bizz.app.ui.components

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.dp
import androidx.compose.ui.text.style.TextOverflow
import ng.name.bizz.R

/**
 * A standard header bar for Bizz screens: logo on the top left, optional title
 * text, and optional action buttons on the right. Uses the light logo in dark
 * mode and the default logo in light mode.
 */
@Composable
fun LogoHeader(
    title: String? = "Bizz",
    actions: @Composable () -> Unit = {},
    modifier: Modifier = Modifier,
) {
    val isDark = MaterialTheme.colorScheme.background.luminance() < 0.5f
    val logoRes = if (isDark) R.drawable.bizz_logo_light else R.drawable.bizz_logo
    Row(
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        // Left: logo
        Image(
            painter = painterResource(logoRes),
            contentDescription = "Bizz",
            modifier = Modifier.height(32.dp),
        )
        // Center: title
        if (title.isNullOrBlank() || title == "Bizz") {
            Spacer(Modifier.weight(1f))
        } else {
            Text(
                text = title,
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onSurface,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f).padding(horizontal = 8.dp),
            )
        }
        // Right: actions
        actions()
    }
}
