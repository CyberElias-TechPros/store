package ng.name.bizz.app.ui.screens.vendor

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@Composable
internal fun EnquiryActivity(views: Int, handoffs: Int, modifier: Modifier = Modifier) {
    Column(modifier, verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text("Listing activity", style = MaterialTheme.typography.titleMedium)
        Text("$views product views → $handoffs WhatsApp link opens", style = MaterialTheme.typography.bodyMedium)
        Text("These are activity counts, not messages sent or sales. Reward points are shown separately in Points.",
            style = MaterialTheme.typography.bodySmall)
    }
}
