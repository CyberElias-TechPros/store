package ng.name.bizz.app.util

/**
 * Decides whether a vendor action may proceed without further biometric
 * authentication, and tracks whether the current session has been unlocked.
 *
 * The actual biometric prompt lives in [BiometricHelper]; this class only owns
 * the yes/no decision so it can be unit-tested without Android or Compose.
 */
class BiometricGate {
    var biometricLocked: Boolean = false
    var biometricAuthenticated: Boolean = false

    /** True when the lock is on and the user has not authenticated this session. */
    fun requiresAuthentication(): Boolean = biometricLocked && !biometricAuthenticated

    fun markAuthenticated() { biometricAuthenticated = true }
    fun markNotAuthenticated() { biometricAuthenticated = false }
}
