package ng.name.bizz.app.ui.screens.account

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.MarkEmailRead
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import ng.name.bizz.app.AppContainer
import ng.name.bizz.R
import ng.name.bizz.app.ui.components.BizzTopBar
import ng.name.bizz.app.util.Links

sealed interface SignInUi {
    data object Idle : SignInUi
    data object Sending : SignInUi
    data class Sent(val email: String) : SignInUi
    data class Error(val message: String, val offline: Boolean = false) : SignInUi
}

/**
 * Step one of sign-in: ask the server to email a magic link. The link opens
 * the app (App Link) and `SignInCoordinator` finishes the job; this screen
 * only ever shows "check your inbox".
 */
class SignInViewModel(private val container: AppContainer) : ViewModel() {
    private val _state = MutableStateFlow<SignInUi>(SignInUi.Idle)
    val state: StateFlow<SignInUi> = _state.asStateFlow()

    fun requestLink(email: String) {
        val normalized = email.trim().lowercase()
        _state.value = SignInUi.Sending
        viewModelScope.launch {
            try {
                container.api.requestMagicLink(normalized)
                _state.value = SignInUi.Sent(normalized)
            } catch (error: Exception) {
                val api = error as? ng.name.bizz.app.data.api.ApiException
                _state.value = SignInUi.Error(
                    api?.message ?: error.message ?: "Could not send the email.",
                    offline = error is java.io.IOException && api == null,
                )
            }
        }
    }

    fun reset() {
        _state.value = SignInUi.Idle
    }
}

@Composable
fun SignInScreen(container: AppContainer) {
    val viewModel: SignInViewModel = viewModel(factory = viewModelFactory { initializer { SignInViewModel(container) } })
    val state by viewModel.state.collectAsStateWithLifecycle()
    val signInState by container.signIn.state.collectAsStateWithLifecycle()
    val context = LocalContext.current
    var email by remember { mutableStateOf("") }

    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .imePadding()
            .navigationBarsPadding()
            .padding(horizontal = 24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        BizzTopBar("Sign in")
        val isDark = androidx.compose.foundation.isSystemInDarkTheme()
        val logoRes = if (isDark) R.drawable.bizz_logo_light else R.drawable.bizz_logo
        androidx.compose.foundation.Image(
            painter = androidx.compose.ui.res.painterResource(logoRes),
            contentDescription = "Bizz",
            modifier = Modifier.height(36.dp),
        )
        Text(
            "No password. Enter your email and we will send a link — open it on this phone and you are in. The same account works on bizz.name.ng.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )

        when (val s = state) {
            is SignInUi.Sent -> {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Icon(Icons.Default.MarkEmailRead, contentDescription = null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(40.dp))
                    Column {
                        Text("Check your inbox", style = MaterialTheme.typography.titleMedium)
                        Text("We sent a link to ${s.email}. It expires in 30 minutes and works once.", style = MaterialTheme.typography.bodyMedium)
                    }
                }
                Text("Link not arriving? Check spam, or request another one.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                TextButton(onClick = viewModel::reset) { Text("Use a different email") }
            }
            else -> {
                OutlinedTextField(
                    value = email,
                    onValueChange = { email = it },
                    label = { Text("Email address") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(14.dp),
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.None, keyboardType = KeyboardType.Email, imeAction = ImeAction.Send),
                    keyboardActions = KeyboardActions(onSend = { viewModel.requestLink(email) }),
                    isError = s is SignInUi.Error,
                    supportingText = (s as? SignInUi.Error)?.let { error -> { Text(if (error.offline) "You appear to be offline." else error.message) } },
                )
                Button(
                    onClick = { viewModel.requestLink(email) },
                    enabled = email.contains('@') && s != SignInUi.Sending,
                    modifier = Modifier.fillMaxWidth().height(48.dp),
                    shape = RoundedCornerShape(50),
                    colors = androidx.compose.material3.ButtonDefaults.buttonColors(
                        containerColor = ng.name.bizz.app.ui.theme.BizzOrange,
                        contentColor = androidx.compose.ui.graphics.Color.White,
                    ),
                ) {
                    if (s == SignInUi.Sending) CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onPrimary) else Text("Send sign-in link")
                }
            }
        }

        // If the app was opened from a link that failed, say so here too.
        when (val deep = signInState) {
            is ng.name.bizz.app.data.session.SignInState.Failed -> Text(
                deep.reason,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.error,
            )
            else -> Unit
        }

        Spacer(Modifier.height(8.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            TextButton(onClick = { Links.open(context, "${container.baseUrl}/merchant-rules") }) { Text("Merchant rules") }
            TextButton(onClick = { Links.open(context, "${container.baseUrl}/privacy") }) { Text("Privacy") }
            TextButton(onClick = { Links.open(context, "${container.baseUrl}/terms") }) { Text("Terms") }
        }
    }
}
