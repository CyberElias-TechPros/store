# Project Progress Context

## Recent Changes: Advanced App Features & Enhancements

### New Features & Modules
1. **Dark Mode Toggle**:
   - **`data/local/ThemeStore.kt`**: DataStore preferences for persisting theme mode (`system`, `light`, `dark`).
   - **`BizzApp.kt`**: Dynamically applies user theme preference to `BizzTheme`.
   - **`AccountScreen.kt`**: Interactive theme selection chips (System, Light, Dark).

2. **Biometric Authentication**:
   - **`util/BiometricHelper.kt`**: Utility wrapping `BiometricPrompt` and `BiometricManager` for secure vendor authentication.
   - **`AccountScreen.kt`**: Biometric unlock/verification trigger.

3. **In-App Review**:
   - **`util/InAppReviewManager.kt`**: Play Core review manager wrapper for requesting and launching in-app review flows.
   - **`AccountScreen.kt`**: "Rate Bizz App" button.

4. **Home Screen Widget (Jetpack Glance)**:
   - **`widget/BizzWidget.kt`**: Glance widget displaying store status and enquiry alerts.
   - **`widget/BizzWidgetReceiver.kt`**: AppWidgetProvider receiver.
   - **`res/xml/bizz_widget_info.xml`**: Widget provider metadata.
   - **`AndroidManifest.xml`**: Registered widget receiver and `POST_NOTIFICATIONS` permission.

5. **WorkManager Notifications**:
   - **`worker/EnquiryPollWorker.kt`**: Periodic CoroutineWorker checking for new enquiries and triggering local notifications via `NotificationManagerCompat`.
   - **`BizzApplication.kt`**: Enqueued periodic work on app startup.

---

### Previous Milestone: Bizz Logo Headers
- **`ui/components/LogoHeader.kt`**: Reusable header with dark/light mode logo swap.
- Integrated into all 14 screens and their respective states.
- Edge-to-edge compliance verified across all screens.

### Build & Test Status
- `app:assembleDebug` — **BUILD SUCCESSFUL**
- Unit Tests — **31/31 passed successfully**
