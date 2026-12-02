package ng.name.bizz.app.data.session

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import ng.name.bizz.app.data.api.ApiException
import ng.name.bizz.app.data.api.BizzApi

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
}

class SignInCoordinator(private val api: BizzApi, private val session: SessionStore) {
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

    fun reset() {
        _state.value = SignInState.Idle
    }
}
