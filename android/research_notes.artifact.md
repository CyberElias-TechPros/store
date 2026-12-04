# Research Notes: New App Features & Enhancements

## Biometric Authentication Research

### AndroidX Biometric Library
- **Version**: 1.3.0 (latest stable at time of research)
- **Key Classes**: BiometricPrompt, BiometricManager, PromptInfo.Builder
- **Supported Devices**: Android 6.0 (API 23) and higher
- **Fallback Behavior**: Unlimited attempts without hardware security

### Implementation Notes
- BiometricPrompt requires ExecutorService for callback handling
- PromptInfo should include title, description, and negative button text
- Use BiometricManager.canAuthenticate() to check authentication capabilities
- Requires RECEIVE_SMS permission for OTP-based fallback (if applicable)

## In-App Review Research

### Google Play Core Library
- **Version**: 1.9.4 (latest stable)
- **Key Classes**: ReviewManagerFactory, ReviewManager
- **Flow Types**: IMMEDIATE (async) and DEFERRED (user initiated)
- **IMMEDIATE Flow**: Shows inline review UI without leaving app

### Implementation Notes
- Must check billing client availability before requesting review
- Review flow can only be initiated once per 24-hour period
- Requires Google Play Services on the device
- Add onReviewFinishedListener to handle user cancellation

## Jetpack Glance Widget Research

### Glance AppWidget Library
- **Version**: 1.2.0 (latest stable)
- **Key Components**: GlanceWidget, GlanceAppWidgetService, AppWidgetProvider
- **Container Sizes**: SMALL, LARGE (defined in XML resources)
- **Remote Views**: Required for widget content updates

### Implementation Notes
- Widget provider XML must include minimum width/height in dp
- onUpdate() method in AppWidgetService for periodic updates
- Use WorkManager for background update scheduling
- Configuration activity optional for user customization

## DataStore Preferences Research

### Proto vs Preferences DataStore
- **Proto DataStore**: Type-safe, schema-based configuration
- **Preferences DataStore**: Simple key-value pairs, easier implementation
- **Migration**: Can migrate from SharedPreferences using Encoder/Decoder

### Implementation Notes
- Key-value operations are suspend functions
- Use DataStore.appendingFlow() for observable flows
- Default values provided during DataStore initialization
- Migration tool available via Migration2

## WorkManager Research

### CoroutineWorker Implementation
- **Version**: 1.0.0 (latest stable)
- **Key Classes**: CoroutineWorker, PeriodicWorkRequestBuilder, WorkManager
- **Input/Output**: Data object for worker inputs and results
- **Periodic Scheduling**: Minimum 15 seconds interval, maximum 7 days

### Implementation Notes
- WorkManager runs within app process lifetime
- Use.setForegroundInfo() for foreground service notifications
- Constraints: network type, charging status, device idle mode
- Enqueue on app startup via Application.onCreate()

## Summary of Findings
- All researched libraries have stable releases as of Q4 2024
- No breaking changes expected in upcoming Android releases
- Best practices aligned with official Android developer documentation