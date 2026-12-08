package ng.name.bizz.app.ui.screens.account

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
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
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.Text
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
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
import ng.name.bizz.app.data.auth.FirebaseAuthOutcome
import ng.name.bizz.app.data.session.SignInState
import ng.name.bizz.R
import ng.name.bizz.app.ui.components.LogoHeader
import ng.name.bizz.app.ui.components.TaskPanel
import ng.name.bizz.app.util.Links

sealed interface SignInUi {
    data object Idle : SignInUi
    data object Sending : SignInUi
    data class Sent(val email: String) : SignInUi
    data class Error(val message: String, val offline: Boolean = false) : SignInUi
}

/** State of the email/password half of the screen. */
sealed interface PasswordUi {
    data object Idle : PasswordUi
    data object Busy : PasswordUi
    data class Error(val message: String) : PasswordUi
    data object ResetSent : PasswordUi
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

    /**
     * Firebase sign-in state. Kept apart from `state` so a password error
     * cannot appear under the magic-link form, and vice versa.
     */
    private val _password = MutableStateFlow<PasswordUi>(PasswordUi.Idle)
    val passwordState: StateFlow<PasswordUi> = _password.asStateFlow()

    fun signInWithPassword(email: String, password: String) {
        runFirebase { container.firebaseAuth.signInWithEmail(email, password) }
    }

    fun createAccount(email: String, password: String) {
        runFirebase { container.firebaseAuth.signUpWithEmail(email, password) }
    }

    fun signInWithGoogle() {
        runFirebase { container.firebaseAuth.signInWithGoogle(container.googleWebClientId) }
    }

    fun sendPasswordReset(email: String) {
        if (!email.contains('@')) return
        _password.value = PasswordUi.Busy
        viewModelScope.launch {
            val result = container.firebaseAuth.sendPasswordReset(email)
            _password.value = if (result.isSuccess) {
                PasswordUi.ResetSent
            } else {
                PasswordUi.Error("Could not send the reset email. Check your connection.")
            }
        }
    }

    /**
     * Firebase proves the identity; the coordinator turns the resulting ID
     * token into a Bizz session. Splitting these is what keeps one session
     * model for every way in — including the magic link above.
     */
    private fun runFirebase(block: suspend () -> FirebaseAuthOutcome) {
        _password.value = PasswordUi.Busy
        viewModelScope.launch {
            when (val outcome = block()) {
                is FirebaseAuthOutcome.Success ->
                    container.signIn.signInWithFirebaseIdToken(outcome.idToken)
                is FirebaseAuthOutcome.Cancelled -> _password.value = PasswordUi.Idle
                is FirebaseAuthOutcome.Rejected -> _password.value = PasswordUi.Error(outcome.message)
                is FirebaseAuthOutcome.Unavailable -> _password.value = PasswordUi.Error(outcome.message)
                is FirebaseAuthOutcome.WrongProvider -> _password.value = PasswordUi.Error(
                    if (outcome.provider == "google.com") {
                        "That email is registered with Google. Use Continue with Google."
                    } else {
                        "That email is registered with a password. Use the password tab."
                    },
                )
                // Not reachable from these three entry points.
                is FirebaseAuthOutcome.LinkSent,
                is FirebaseAuthOutcome.EmailNeeded ->
                    _password.value = PasswordUi.Idle
            }
        }
    }

    fun reset() {
        _state.value = SignInUi.Idle
        _password.value = PasswordUi.Idle
    }
}

@Composable
fun SignInScreen(container: AppContainer) {
    val viewModel: SignInViewModel = viewModel(factory = viewModelFactory { initializer { SignInViewModel(container) } })
    val state by viewModel.state.collectAsStateWithLifecycle()
    val signInState by container.signIn.state.collectAsStateWithLifecycle()
    val passwordState by viewModel.passwordState.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var email by remember { mutableStateOf("") }
    var secret by remember { mutableStateOf("") }
    var tab by remember { mutableStateOf(0) }
    var creatingAccount by remember { mutableStateOf(false) }
    val playFlavor = ng.name.bizz.BuildConfig.FLAVOR == "play"
    val passwordBusy = passwordState == PasswordUi.Busy || signInState == SignInState.InProgress

    Column(
        Modifier
            .fillMaxSize()
            .imePadding()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        LogoHeader(title = "Sign in")
        TaskPanel(
            "YOUR BIZZ ACCOUNT",
            if (creatingAccount && tab == 0) "Create an account" else "Sign in to Bizz",
            "Use the same account on this device and at bizz.name.ng.",
        )

        // Password first: it is the fast path and it sends no email. The magic
        // link stays as the second tab — it needs no password to remember, and
        // it is the only option that works before a Firebase provider is
        // configured in the console.
        TabRow(selectedTabIndex = tab) {
            Tab(
                selected = tab == 0,
                onClick = { tab = 0; viewModel.reset() },
                text = { Text(if (playFlavor) "Google" else if (creatingAccount) "Create account" else "Password") },
            )
            Tab(
                selected = tab == 1,
                onClick = { tab = 1; viewModel.reset() },
                text = { Text("Email me a link") },
            )
        }

        if (tab == 0) {
            if (playFlavor) {
                (passwordState as? PasswordUi.Error)?.let {
                    Text(it.message, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error)
                }
                Button(onClick = viewModel::signInWithGoogle, enabled = !passwordBusy, modifier = Modifier.fillMaxWidth()) {
                    if (passwordBusy) CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
                    else Text("Continue with Google")
                }
            } else if (passwordState == PasswordUi.ResetSent) {
                TaskPanel("PASSWORD RECOVERY", "Check your inbox", "If that address has an account, a reset link is on its way.")
                TextButton(onClick = viewModel::reset) { Text("Back to sign in") }
            } else {
                OutlinedTextField(
                    value = email,
                    onValueChange = { email = it },
                    label = { Text("Email address") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(14.dp),
                    keyboardOptions = KeyboardOptions(
                        capitalization = KeyboardCapitalization.None,
                        keyboardType = KeyboardType.Email,
                        imeAction = ImeAction.Next,
                    ),
                )
                OutlinedTextField(
                    value = secret,
                    onValueChange = { secret = it },
                    label = { Text("Password") },
                    singleLine = true,
                    visualTransformation = PasswordVisualTransformation(),
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(14.dp),
                    supportingText = { Text("At least 6 characters") },
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                    keyboardActions = KeyboardActions(
                        onDone = {
                            if (creatingAccount) viewModel.createAccount(email, secret)
                            else viewModel.signInWithPassword(email, secret)
                        },
                    ),
                )

                (passwordState as? PasswordUi.Error)?.let {
                    Text(it.message, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error)
                }

                Button(
                    onClick = {
                        if (creatingAccount) viewModel.createAccount(email, secret)
                        else viewModel.signInWithPassword(email, secret)
                    },
                    enabled = email.contains('@') && secret.length >= 6 && !passwordBusy,
                    modifier = Modifier.fillMaxWidth().height(48.dp),
                    shape = RoundedCornerShape(50),
                    colors = androidx.compose.material3.ButtonDefaults.buttonColors(
                        containerColor = MaterialTheme.colorScheme.primary,
                        contentColor = MaterialTheme.colorScheme.onPrimary,
                    ),
                ) {
                    if (passwordBusy) {
                        CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onPrimary)
                    } else {
                        Text(if (creatingAccount) "Create account" else "Sign in")
                    }
                }

                Text("or", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                OutlinedButton(
                    onClick = viewModel::signInWithGoogle,
                    enabled = !passwordBusy,
                    modifier = Modifier.fillMaxWidth().height(48.dp),
                    shape = RoundedCornerShape(50),
                ) { Text("Continue with Google") }

                Row(horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                    TextButton(onClick = { creatingAccount = !creatingAccount; viewModel.reset() }) {
                        Text(if (creatingAccount) "I already have an account" else "Create an account")
                    }
                    TextButton(
                        onClick = { viewModel.sendPasswordReset(email) },
                        enabled = email.contains('@') && !passwordBusy,
                    ) { Text("Forgot password?") }
                }
            }
        } else when (val s = state) {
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
                        containerColor = MaterialTheme.colorScheme.primary,
                        contentColor = MaterialTheme.colorScheme.onPrimary,
                    ),
                ) {
                    if (s == SignInUi.Sending) CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onPrimary) else Text("Send sign-in link")
                }
            }
        }

        // A Firebase sign-in link opened where the address is unknown. Ask for
        // it — Firebase rejects the attempt if it does not match the one the
        // link was sent to, so this cannot be used to sign in as someone else.
        (signInState as? SignInState.NeedsEmail)?.let { needs ->
            Text(
                "This sign-in link was sent to an address this phone does not remember. Type it to continue.",
                style = MaterialTheme.typography.bodyMedium,
            )
            OutlinedTextField(
                value = email,
                onValueChange = { email = it },
                label = { Text("Email the link was sent to") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(14.dp),
                keyboardOptions = KeyboardOptions(
                    capitalization = KeyboardCapitalization.None,
                    keyboardType = KeyboardType.Email,
                    imeAction = ImeAction.Done,
                ),
            )
            Button(
                onClick = { scope.launch { container.signIn.signInWithFirebaseLink(needs.link, email) } },
                enabled = email.contains('@'),
                modifier = Modifier.fillMaxWidth().height(48.dp),
                shape = RoundedCornerShape(50),
            ) { Text("Continue") }
        }

        // If the app was opened from a link that failed, say so here too.
        when (val deep = signInState) {
            is ng.name.bizz.app.data.session.SignInState.Failed -> Text(
                deep.reason,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.error,
            )
            is SignInState.NeedsAction -> Text(
                when (deep.kind) {
                    SignInState.Action.VERIFY_EMAIL ->
                        "Check your inbox and click the verification link, then sign in again."
                    SignInState.Action.USE_PASSWORD ->
                        "This email is registered with a password. Use the password tab."
                    SignInState.Action.USE_GOOGLE ->
                        "This email is registered with Google. Use Continue with Google."
                },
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
        Spacer(Modifier.height(24.dp))
    }
}
