package ng.name.bizz.app.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

private val LightColors = lightColorScheme(
    primary = BizzGreen,
    onPrimary = Color.White,
    primaryContainer = BizzGreenSoft,
    onPrimaryContainer = BizzGreenDeep,
    inversePrimary = BizzGreenSoft,
    secondary = Ink,
    onSecondary = Paper,
    secondaryContainer = BizzGreenSoft,
    onSecondaryContainer = Ink,
    tertiary = AmberNote,
    onTertiary = Color.White,
    tertiaryContainer = AmberSoft,
    onTertiaryContainer = AmberNote,
    background = Paper,
    onBackground = Ink,
    surface = Card,
    onSurface = Ink,
    surfaceVariant = Paper,
    onSurfaceVariant = InkMuted,
    surfaceTint = BizzGreen,
    inverseSurface = Ink,
    inverseOnSurface = Paper,
    outline = Line,
    outlineVariant = Line,
    error = ClayDeep,
    onError = Color.White,
    errorContainer = ClaySoft,
    onErrorContainer = ClayDeep,
    surfaceContainer = Color.White,
    surfaceContainerLow = Paper,
    surfaceContainerLowest = Color.White,
    surfaceContainerHigh = Color(0xFFEAE6DA),
    surfaceContainerHighest = Color(0xFFE1DCCC),
)

private val DarkColors = darkColorScheme(
    primary = Color(0xFF7FD3AE),
    onPrimary = Color(0xFF003826),
    primaryContainer = BizzGreenDeep,
    onPrimaryContainer = BizzGreenSoft,
    secondary = Paper,
    onSecondary = Ink,
    secondaryContainer = Color(0xFF1B4A38),
    onSecondaryContainer = BizzGreenSoft,
    tertiary = Color(0xFFF5C76B),
    onTertiary = Color(0xFF3A2A05),
    background = Color(0xFF0D1F18),
    onBackground = Paper,
    surface = Color(0xFF132A21),
    onSurface = Paper,
    surfaceVariant = Color(0xFF1B3A2E),
    onSurfaceVariant = Color(0xFFB5C6BC),
    outline = Color(0xFF566D61),
    outlineVariant = Color(0xFF33584A),
    error = Color(0xFFF2A48E),
    onError = Color(0xFF4A1206),
    errorContainer = Color(0xFF7A2C1A),
    onErrorContainer = Color(0xFFF8DDD4),
    surfaceContainer = Color(0xFF162F26),
    surfaceContainerLow = Color(0xFF0D1F18),
    surfaceContainerLowest = Color(0xFF0A1812),
    surfaceContainerHigh = Color(0xFF1D3A2F),
    surfaceContainerHighest = Color(0xFF254538),
)

@Composable
fun BizzTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit,
) {
    MaterialTheme(
        colorScheme = if (darkTheme) DarkColors else LightColors,
        content = content,
    )
}
