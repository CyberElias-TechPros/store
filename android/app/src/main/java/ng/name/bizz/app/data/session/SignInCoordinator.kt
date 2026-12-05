package ng.name.bizz.app.data.session

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import ng.name.bizz.app.data.api.ApiException
import ng.name.bizz.app.data.api.BizzApi
import ng.name.bizz.app.data.auth.EmailLinkStore
import ng.name.bizz.app.data.auth.FirebaseAuthOutcome
import ng.name.bizz.app.data.auth.FirebaseAuthRepository

/**
 * Where a magic-link sign-in stands, driven by the link the app receives.
 *
 * Flow: `SignInScreen` asks the server to email a link → the user taps it →
 * Android opens the app through an App Link (`/verify/app?token=…`) or the
 * `bizz://verify` fallback → `MainActivity` hands the token here → the one-time
 * token is exchanged for a session and stored. `state` is what the overlay on
 * `BizzApp` renders while that happens.
 */
sealed interface SignInState {
    data object Idle : SignInState
    data object InProgress : SignInState
    data class Success(val email: String) : SignInState
    data class Failed(val reason: String, val suspended: Boolean = false) : SignInState

    /**
     * A Firebase sign-in produced a token but the server refused it because
     * the mailbox is unproven or belongs to another provider. Distinct from
     * `Failed` because the UI must explain what to do, not just "try again".
     */
    data class NeedsAction(val kind: Action, val email: String = "") : SignInState

    /**
     * A Firebase sign-in link was opened on a device with no memory of
     * requesting it (different phone, cleared data, expired record). The user
     * must type the address it was sent to before it can be redeemed.
     */
    data class NeedsEmail(val link: String) : SignInState

    enum class Action { VERIFY_EMAIL, USE_PASSWORD, USE_GOOGLE }
}

class SignInCoordinator(
    private val api: BizzApi,
    private val session: SessionStore,
    private val firebase: FirebaseAuthRepository,
    private val emailLink: EmailLinkStore,
) {
    private val _state = MutableStateFlow<SignInState>(SignInState.Idle)
    val state: StateFlow<SignInState> = _state.asStateFlow()

    /** Tokens already consumed, so a repeated intent (re-delivered on rotate) is a no-op. */
    private val handled = LinkedHashSet<String>()

    /** Exchange a magic-link token for a session. Safe to call from any dispatcher. */
    suspend fun signInWithToken(token: String) {
        if (!handled.add(token)) return
        _state.value = SignInState.InProgress
        try {
            val result = api.exchange(token)
            session.save(SessionInfo(result.sessionToken, result.user.email, result.expiresAt))
            _state.value = SignInState.Success(result.user.email)
        } catch (error: ApiException) {
            val suspended = error.code == "SUSPENDED"
            _state.value = SignInState.Failed(error.message ?: "Sign-in failed.", suspended)
        } catch (error: Exception) {
            _state.value = SignInState.Failed(error.message ?: "Sign-in failed.")
        }
    }

    /**
     * Finish a Firebase sign-in: hand the ID token to the server and keep the
     * session it returns.
     *
     * Both email/password and Google land here, so a session is created in
     * exactly one place regardless of how the user proved who they are.
     */
    suspend fun signInWithFirebaseIdToken(idToken: String) {
        _state.value = SignInState.InProgress
        try {
            val result = api.exchangeFirebase(idToken)
            // The app keeps the server session, never the Firebase one — every
            // existing screen and guard already understands this token.
            session.save(SessionInfo(result.sessionToken, result.user.email, result.expiresAt))
            _state.value = SignInState.Success(result.user.email)
        } catch (error: ApiException) {
            _state.value = when (error.code) {
                "FIREBASE_UNVERIFIED" ->
                    SignInState.NeedsAction(SignInState.Action.VERIFY_EMAIL)
                "FIREBASE_NO_EMAIL" ->
                    SignInState.Failed("This sign-in method does not share an email address.")
                "SUSPENDED" ->
                    SignInState.Failed("This account is suspended. Contact support.", suspended = true)
                else -> SignInState.Failed(error.message ?: "Sign-in failed.")
            }
        } catch (error: Exception) {
            _state.value = SignInState.Failed(error.message ?: "Sign-in failed.")
        }
    }

    /**
     * Finish a Firebase email-link sign-in.
     *
     * The address the link was sent to is read from local storage, never from
     * the URL. If this device has no record of it, the state becomes
     * `NeedsEmail` and the screen asks — see the note on `EmailLinkStore` for
     * why guessing is not an option.
     */
    suspend fun signInWithFirebaseLink(url: String, typedEmail: String? = null) {
        if (handled.add(url)) _state.value = SignInState.InProgress
        val remembered = typedEmail?.takeIf { it.isNotBlank() } ?: emailLink.pending()

        when (val outcome = firebase.completeSignInWithLink(url, remembered)) {
            is FirebaseAuthOutcome.Success -> {
                // The link is spent either way; nothing is gained by keeping
                // the address on disk after it has been used.
                emailLink.clear()
                signInWithFirebaseIdToken(outcome.idToken)
            }
            is FirebaseAuthOutcome.EmailNeeded ->
                _state.value = SignInState.NeedsEmail(outcome.link)
            is FirebaseAuthOutcome.Rejected ->
                _state.value = SignInState.Failed(outcome.message)
            is FirebaseAuthOutcome.Unavailable ->
                _state.value = SignInState.Failed(outcome.message)
            // Firebase never returns these from link completion; the link is
            // what carries the proof, not a Google sheet or a password form.
            is FirebaseAuthOutcome.Cancelled,
            is FirebaseAuthOutcome.LinkSent,
            is FirebaseAuthOutcome.WrongProvider,
            -> _state.value = SignInState.Failed("Sign-in failed.")
        }
    }

    /** Send a Firebase sign-in link and remember the address it went to. */
    suspend fun sendFirebaseLink(email: String, continueUrl: String): Boolean {
        val normalized = email.trim().lowercase()
        return when (val outcome = firebase.sendSignInLink(normalized, continueUrl)) {
            is FirebaseAuthOutcome.LinkSent -> {
                // Stored only after Firebase accepted it, so a failed send
                // cannot leave an address behind that completes nothing.
                emailLink.remember(normalized)
                true
            }
            else -> false
        }
    }

    fun reset() {
        _state.value = SignInState.Idle
    }
}
