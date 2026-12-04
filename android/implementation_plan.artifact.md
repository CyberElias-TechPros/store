# Implementation Plan: New App Features & Enhancements

We will implement 5 key features requested by the user:
1. **Biometric Authentication**: Secure vendor dashboard / sensitive actions using `androidx.biometric`.
2. **In-App Review**: Integrate Google Play / Galaxy Store in-app review API (`com.google.android.play:review-ktx`) in `AccountScreen` or rating triggers.
3. **Home Screen Widget**: Create a Jetpack Glance widget ("New Enquiry" / "Sold Out" status) with AppWidget receiver and provider configuration.
4. **Dark Mode Toggle**: Persist user theme preference (System, Light, Dark) via DataStore and provide UI toggle in `AccountScreen`.
5. **WorkManager Notifications**: Implement background periodic worker for checking new enquiries / alerts with local notification support.

---

## User Review Required

> [!IMPORTANT]
> Please review the proposed changes below. Once approved, we will proceed with implementation.

## Proposed Changes

### 1. Dependencies & Gradle (`app/build.gradle.kts`, `libs.versions.toml`)
- Add `androidx.biometric:biometric`
- Add `com.google.android.play:review-ktx`
- Add `androidx.glance:glance-appwidget` and `androidx.work:work-runtime-ktx`

### 2. Dark Mode Toggle
- **[MODIFY] [Preferences.kt](file:///C:/Users/Cyber Elias Academy/StudioProjects/store/android/app/src/main/java/ng/name/bizz/app/data/preferences/Preferences.kt)** (or equivalent app container/datastore): Add theme mode preference (`system`, `light`, `dark`).
- **[MODIFY] [BizzApp.kt](file:///C:/Users/Cyber Elias Academy/StudioProjects/store/android/app/src/main/java/ng/name/bizz/app/BizzApp.kt)**: Observe theme preference and pass `darkTheme` boolean to `BizzTheme`.
- **[MODIFY] [AccountScreen.kt](file:///C:/Users/Cyber Elias Academy/StudioProjects/store/android/app/src/main/java/ng/name/bizz/app/ui/screens/account/AccountScreen.kt)**: Add theme selector UI (System / Light / Dark).

### 3. Biometric Authentication for Vendor Dashboard
- **[NEW] [BiometricHelper.kt](file:///C:/Users/Cyber Elias Academy/StudioProjects/store/android/app/src/main/java/ng/name/bizz/app/util/BiometricHelper.kt)**: Helper utility wrapping `BiometricPrompt` for fragment/activity contexts.
- **[MODIFY] [VendorStorefrontScreen.kt](file:///C:/Users/Cyber Elias Academy/StudioProjects/store/android/app/src/main/java/ng/name/bizz/app/ui/screens/vendor/VendorStorefrontScreen.kt)** or navigation entry point: Add biometric auth prompt before unlocking vendor management tools.

### 4. In-App Review
- **[NEW] [InAppReviewManager.kt](file:///C:/Users/Cyber Elias Academy/StudioProjects/store/android/app/src/main/java/ng/name/bizz/app/util/InAppReviewManager.kt)**: Wrapper for `ReviewManagerFactory` and review flow launch.
- **[MODIFY] [AccountScreen.kt](file:///C:/Users/Cyber Elias Academy/StudioProjects/store/android/app/src/main/java/ng/name/bizz/app/ui/screens/account/AccountScreen.kt)**: Add "Rate App / Leave Review" button invoking the review manager.

### 5. Home Screen Widget (Jetpack Glance)
- **[NEW] [BizzWidget.kt](file:///C:/Users/Cyber Elias Academy/StudioProjects/store/android/app/src/main/java/ng/name/bizz/app/widget/BizzWidget.kt)**: Glance widget displaying store status / enquiries / "Sold Out" indicator.
- **[NEW] [BizzWidgetReceiver.kt](file:///C:/Users/Cyber Elias Academy/StudioProjects/store/android/app/src/main/java/ng/name/bizz/app/widget/BizzWidgetReceiver.kt)**: AppWidgetProvider receiver.
- **[NEW] [bizz_widget_info.xml](file:///C:/Users/Cyber Elias Academy/StudioProjects/store/android/app/src/main/res/xml/bizz_widget_info.xml)**: App widget provider metadata XML.
- **[MODIFY] [AndroidManifest.xml](file:///C:/Users/Cyber Elias Academy/StudioProjects/store/android/app/src/main/AndroidManifest.xml)**: Register widget receiver.

### 6. WorkManager Notifications for New Enquiries
- **[NEW] [EnquiryPollWorker.kt](file:///C:/Users/Cyber Elias Academy/StudioProjects/store/android/app/src/main/java/ng/name/bizz/app/worker/EnquiryPollWorker.kt)**: CoroutineWorker checking backend for new enquiries / updates and posting local notification via `NotificationManagerCompat`.
- **[MODIFY] [BizzApplication.kt](file:///C:/Users/Cyber Elias Academy/StudioProjects/store/android/app/src/main/java/ng/name/bizz/app/BizzApplication.kt)**: Enqueue periodic work request on app startup.

---

## Verification Plan

### Automated Tests
- Run `./gradlew app:testDebugUnitTest` to ensure no compilation or test regressions.

### Manual Verification
- Verify build success with `./gradlew app:assembleDebug`.
- Test dark mode toggle in AccountScreen.
- Test biometric prompt, in-app review, widget placement, and WorkManager background setup.
