package ng.name.bizz.app.ui.components

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import ng.name.bizz.app.ui.theme.Alata

/** A marketplace screen title, whether on the canvas or on a tinted panel. */
@Composable
fun MarketTitle(title: String, modifier: Modifier = Modifier) {
    Text(
        text = title,
        style = MaterialTheme.typography.displaySmall.copy(
            fontFamily = Alata,
            fontWeight = FontWeight.Normal,
        ),
        modifier = modifier.semantics { heading() },
    )
}
