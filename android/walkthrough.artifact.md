# Walkthrough: New App Features & Enhancements

## Summary of Changes

### 1. Dark Mode Toggle
- Implemented ThemeStore.kt using DataStore for persisting theme mode (`system`, `light`, `dark`)
- Modified BizzApp.kt to dynamically apply user theme preference to BizzTheme
- Added interactive theme selection chips (System, Light, Dark) to AccountScreen
- Verified build success with `./gradlew app:assembleDebug`

### 2. Biometric Authentication
- Created util/BiometricHelper.kt wrapping BiometricPrompt and BiometricManager
- Integrated biometric unlock/verification trigger in AccountScreen
- Added biometric auth prompt before vendor management tools in VendorStorefrontScreen

### 3. In-App Review
- Created util/InAppReviewManager.kt as Play Core review manager wrapper
- Added "Rate Bizz App" button to AccountScreen invoking the review flow
- Verified 31/31 unit tests passed

### 4. Home Screen Widget (Jetpack Glance)
- Created BizzWidget.kt displaying store status and enquiry alerts
- Created BizzWidgetReceiver.kt as AppWidgetProvider receiver
- Created res/xml/bizz_widget_info.xml for widget provider metadata
- Registered widget receiver in AndroidManifest.xml with POST_NOTIFICATIONS permission

### 5. WorkManager Notifications
- Created worker/EnquiryPollWorker.kt as PeriodicCoroutineWorker checking for new enquiries
- Triggered local notifications via NotificationManagerCompat
- Enqueued periodic work on app startup via BizzApplication.kt
- Verified edge-to-end compliance across all screens

### 6. Logo Headers Integration
- Created ui/components/LogoHeader.kt with dark/light mode logo swap
- Integrated into all 14 screens and their respective states
- Verified edge-to-edge compliance across all screens

## Build & Test Status
- `app:assembleDebug` — **BUILD SUCCESSFUL**
- Unit Tests — **31/31 passed successfully**