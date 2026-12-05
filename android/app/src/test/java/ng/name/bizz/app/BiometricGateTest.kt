package ng.name.bizz.app.util

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The biometric gate owns the yes/no decision for vendor actions, so its
 * behaviour is worth pinning down: a lock that is off never blocks, a lock that
 * is on blocks until authenticated, and authentication persists for the session.
 */
class BiometricGateTest {

    @Test
    fun `lock off never requires authentication`() {
        val gate = BiometricGate().apply { biometricLocked = false }
        assertFalse(gate.requiresAuthentication())
    }

    @Test
    fun `default state is unlocked and unauthenticated`() {
        val gate = BiometricGate()
        assertFalse(gate.biometricLocked)
        assertFalse(gate.biometricAuthenticated)
        assertFalse(gate.requiresAuthentication())
    }

    @Test
    fun `lock on and not authenticated requires authentication`() {
        val gate = BiometricGate().apply {
            biometricLocked = true
            biometricAuthenticated = false
        }
        assertTrue(gate.requiresAuthentication())
    }

    @Test
    fun `lock on and already authenticated does not require authentication`() {
        val gate = BiometricGate().apply {
            biometricLocked = true
            biometricAuthenticated = true
        }
        assertFalse(gate.requiresAuthentication())
    }

    @Test
    fun `markAuthenticated clears the requirement for the rest of the session`() {
        val gate = BiometricGate().apply {
            biometricLocked = true
            biometricAuthenticated = false
        }
        assertTrue(gate.requiresAuthentication())

        gate.markAuthenticated()
        assertFalse(gate.requiresAuthentication())
    }

    @Test
    fun `markNotAuthenticated restores the requirement`() {
        val gate = BiometricGate().apply {
            biometricLocked = true
            biometricAuthenticated = true
        }
        assertFalse(gate.requiresAuthentication())

        gate.markNotAuthenticated()
        assertTrue(gate.requiresAuthentication())
    }
}
