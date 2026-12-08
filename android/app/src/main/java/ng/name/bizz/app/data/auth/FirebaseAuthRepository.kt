package ng.name.bizz.app.data.auth

import android.content.Context
import android.util.Log
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.firebase.FirebaseApp
import com.google.firebase.auth.ActionCodeSettings
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.FirebaseAuthActionCodeException
import com.google.firebase.auth.FirebaseAuthException
import com.google.firebase.auth.FirebaseAuthInvalidCredentialsException
import com.google.firebase.auth.FirebaseAuthInvalidUserException
import com.google.firebase.auth.FirebaseAuthUserCollisionException
import com.google.firebase.auth.FirebaseAuthWeakPasswordException
import com.google.firebase.auth.GoogleAuthProvider
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.NoCredentialException
import kotlinx.coroutines.tasks.await
import ng.name.bizz.R

/** Why a Firebase sign-in attempt did not produce an ID token. */
sealed interface FirebaseAuthOutcome {
    data class Success(val idToken: String, val email: String) : FirebaseAuthOutcome

    /** Wrong password, unknown address, weak password — shown verbatim. */
    data class Rejected(val message: String) : FirebaseAuthOutcome

    /**
     * The account exists under a different provider. Google → email/password
     * and the reverse, which Firebase will not quietly merge. `provider` is
     * "google.com" or "password" so the UI can say which one to use.
     */
    data class WrongProvider(val email: String, val provider: String) : FirebaseAuthOutcome

    /** The user closed the Google sheet. Not an error — show nothing. */
    data object Cancelled : FirebaseAuthOutcome

    /** No Google account on the device, or Play Services is missing. */
    data class Unavailable(val message: String) : FirebaseAuthOutcome

    /** A sign-in link was emailed. No ID token yet — the user must click it. */
    data object LinkSent : FirebaseAuthOutcome

    /**
     * The link was opened where we have no memory of the address it was sent
     * to (different device, cleared data, stale). The caller must ask for it.
     */
    data class EmailNeeded(val link: String) : FirebaseAuthOutcome
}

/**
 * Firebase Authentication for the app: email/password and Google Sign-In.
 *
 * This class ends at "here is a Firebase ID token". Exchanging that token for a
 * Bizz session belongs to `SignInCoordinator`, so there is exactly one place
 * that knows how sessions are created and one place that knows how identities
 * are proven.
 *
 * No Firebase state is persisted here beyond what the SDK keeps itself; the
 * session the app actually uses is still the server's httpOnly-equivalent
 * token in `SessionStore`.
 */
class FirebaseAuthRepository(private val context: Context) {

    private val auth: FirebaseAuth
        get() = FirebaseAuth.getInstance()

    init {
        // google-services.json is compiled in by the google-services plugin, so
        // the default app initialises itself. An explicit getInstance() throws
        // with a clear message if that file is missing from a build.
        if (FirebaseApp.getApps(context).isEmpty()) {
            FirebaseApp.initializeApp(context)
        }
    }

    /** Create an account with email + password. Returns an ID token on success. */
    suspend fun signUpWithEmail(email: String, password: String): FirebaseAuthOutcome =
        runAuth {
            auth.createUserWithEmailAndPassword(email.trim(), password).await()
        }

    /** Sign in to an existing email + password account. */
    suspend fun signInWithEmail(email: String, password: String): FirebaseAuthOutcome =
        runAuth {
            auth.signInWithEmailAndPassword(email.trim(), password).await()
        }

    /**
     * Google Sign-In through Credential Manager.
     *
     * `serverClientId` must be the *web* OAuth client id from the Firebase
     * project, not the Android one: Google issues the ID token for the web
     * client and Firebase verifies the audience against it. The Android client
     * only proves the request came from this package/signature.
     */
    suspend fun signInWithGoogle(serverClientId: String): FirebaseAuthOutcome {
        if (serverClientId.isBlank()) {
            return FirebaseAuthOutcome.Unavailable(
                "Google Sign-In requires your Firebase Web Client ID. Set it with `-PbizzGoogleWebClientId=...` (see docs/firebase-setup.md).",
            )
        }

        val option = GetGoogleIdOption.Builder()
            .setServerClientId(serverClientId)
            // Only offer accounts already on the device; typing a new address
            // inside the sheet would need the full OAuth consent flow.
            .setFilterByAuthorizedAccounts(false)
            .setAutoSelectEnabled(false)
            .build()

        val request = GetCredentialRequest.Builder()
            .addCredentialOption(option)
            .build()

        val credential = try {
            CredentialManager.create(context)
                .getCredential(context, request)
                .credential
        } catch (cancelled: GetCredentialCancellationException) {
            return FirebaseAuthOutcome.Cancelled
        } catch (none: NoCredentialException) {
            return FirebaseAuthOutcome.Unavailable(
                "No Google account found on this device. Add one in Android settings.",
            )
        } catch (error: Exception) {
            Log.w(TAG, "Credential Manager failed", error)
            return FirebaseAuthOutcome.Unavailable("Google Sign-In is unavailable right now.")
        }

        if (credential !is CustomCredential ||
            credential.type != GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
        ) {
            return FirebaseAuthOutcome.Unavailable("Google returned an unexpected credential.")
        }

        val googleId = try {
            GoogleIdTokenCredential.createFrom(credential.data)
        } catch (error: Exception) {
            Log.w(TAG, "Malformed Google credential", error)
            return FirebaseAuthOutcome.Unavailable("Google Sign-In failed. Try again.")
        }

        return runAuth {
            auth.signInWithCredential(GoogleAuthProvider.getCredential(googleId.idToken, null)).await()
        }
    }

    /**
     * Email the user a Firebase sign-in link.
     *
     * `handleCodeInApp = true` is mandatory for sign-in links: unlike a password
     * reset, the session has to end up inside the app. It also makes Firebase
     * address the mail to *this app* rather than a web page, which is what lets
     * the intent filter in AndroidManifest.xml claim it.
     *
     * `url` is where the user lands if the app is not installed; it must be a
     * domain listed under Authentication → Settings → Authorized domains.
     */
    suspend fun sendSignInLink(email: String, continueUrl: String): FirebaseAuthOutcome {
        val settings = ActionCodeSettings.newBuilder()
            .setUrl(continueUrl)
            .setHandleCodeInApp(true)
            .setAndroidPackageName(context.packageName, true /* installIfNotAvailable */, null)
            .build()

        return try {
            auth.sendSignInLinkToEmail(email.trim(), settings).await()
            FirebaseAuthOutcome.LinkSent
        } catch (error: Exception) {
            Log.w(TAG, "Could not send sign-in link", error)
            FirebaseAuthOutcome.Unavailable("Could not send the link. Check your connection.")
        }
    }

    /**
     * Complete the sign-in started by [sendSignInLink].
     *
     * @param link the full URL the intent delivered.
     * @param rememberedEmail the address from [EmailLinkStore], or null if this
     *   device has no record of requesting it.
     */
    suspend fun completeSignInWithLink(link: String, rememberedEmail: String?): FirebaseAuthOutcome {
        if (!auth.isSignInWithEmailLink(link)) {
            return FirebaseAuthOutcome.Rejected("That link is not a sign-in link.")
        }
        // No remembered address: ask rather than guess. Firebase compares the
        // address the caller supplies against the one the link was sent to and
        // fails the attempt if they differ, so a guess cannot succeed.
        if (rememberedEmail.isNullOrBlank()) {
            return FirebaseAuthOutcome.EmailNeeded(link)
        }

        return runAuth { auth.signInWithEmailLink(rememberedEmail, link).await() }
    }

    /** Send the "reset your password" email. Firebase never reveals whether the address exists. */
    suspend fun sendPasswordReset(email: String): Result<Unit> = runCatching {
        auth.sendPasswordResetEmail(email.trim()).await()
    }

    /** The signed-in Firebase user's email, if any. */
    fun currentEmail(): String? = auth.currentUser?.email

    fun signOut() {
        auth.signOut()
    }

    /**
     * Run a Firebase call and map its result to an outcome.
     *
     * Forcing a token refresh matters: the cached ID token is valid for an
     * hour, but the server cross-checks `email_verified`, and a freshly
     * created account is unverified until the link is clicked.
     */
    private suspend fun runAuth(block: suspend () -> com.google.firebase.auth.AuthResult): FirebaseAuthOutcome {
        return try {
            val result = block()
            val user = result.user
            if (user == null) {
                return FirebaseAuthOutcome.Unavailable("Sign-in did not complete. Try again.")
            }
            val token = user.getIdToken(true).await()?.token
                ?: return FirebaseAuthOutcome.Unavailable("Could not get a sign-in token.")
            FirebaseAuthOutcome.Success(token, user.email ?: "")
        } catch (error: FirebaseAuthWeakPasswordException) {
            FirebaseAuthOutcome.Rejected("Use at least 6 characters for your password.")
        } catch (error: FirebaseAuthUserCollisionException) {
            // The address is already registered with another provider.
            FirebaseAuthOutcome.WrongProvider(error.email ?: "", "password")
        } catch (error: FirebaseAuthInvalidCredentialsException) {
            FirebaseAuthOutcome.Rejected("That email and password do not match.")
        } catch (error: FirebaseAuthInvalidUserException) {
            FirebaseAuthOutcome.Rejected("No account uses that email address.")
        } catch (error: FirebaseAuthActionCodeException) {
            // Covers expired, already-used and malformed oobCode values.
            FirebaseAuthOutcome.Rejected(
                "That link has expired or was already used. Request a new one.",
            )
        } catch (error: FirebaseAuthException) {
            Log.w(TAG, "Firebase auth error: ${error.errorCode}", error)
            FirebaseAuthOutcome.Rejected(error.message ?: "Sign-in failed.")
        } catch (error: Exception) {
            Log.w(TAG, "Firebase auth failed", error)
            FirebaseAuthOutcome.Unavailable(
                context.getString(R.string.firebase_auth_failed),
            )
        }
    }

    private companion object {
        const val TAG = "FirebaseAuth"
    }
}
