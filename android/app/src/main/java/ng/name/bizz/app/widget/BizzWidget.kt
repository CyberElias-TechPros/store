package ng.name.bizz.app.widget

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.GlanceTheme
import androidx.glance.action.actionStartActivity
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.provideContent
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Column
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import ng.name.bizz.app.MainActivity

/** The widget is a launcher, not an unverified live-store status display. */
class BizzWidget : GlanceAppWidget() {
    override suspend fun provideGlance(context: Context, id: GlanceId) {
        provideContent {
            GlanceTheme { MarketplaceWidget() }
        }
    }
}

@Composable
private fun MarketplaceWidget() {
    Column(
        modifier = GlanceModifier.fillMaxSize()
            .background(GlanceTheme.colors.primaryContainer)
            .clickable(actionStartActivity<MainActivity>())
            .padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.Vertical.CenterVertically,
        horizontalAlignment = Alignment.Horizontal.Start,
    ) {
        Text("BIZZ MARKETPLACE", style = TextStyle(fontSize = 11.sp, fontWeight = FontWeight.Bold, color = GlanceTheme.colors.onPrimaryContainer))
        Spacer(GlanceModifier.height(4.dp))
        Text("Open Bizz", style = TextStyle(fontSize = 18.sp, fontWeight = FontWeight.Bold, color = GlanceTheme.colors.onPrimaryContainer))
        Text("Browse local storefronts", style = TextStyle(fontSize = 12.sp, color = GlanceTheme.colors.onPrimaryContainer), maxLines = 1)
    }
}
