import org.jetbrains.kotlin.gradle.dsl.JvmTarget
import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
    // Must come last: it reads android/app/google-services.json and
    // generates the string resources FirebaseApp needs at boot.
    alias(libs.plugins.google.services)
}

/**
 * Release signing — two sources, either is enough:
 *
 *  - `android/keystore.properties` (gitignored) for local builds:
 *        storeFile=/absolute/path/bizz-release.jks
 *        storePassword=…
 *        keyAlias=…
 *        keyPassword=…
 *  - `BIZZ_KEYSTORE_PATH` / `BIZZ_KEYSTORE_PASSWORD` / `BIZZ_KEY_ALIAS` /
 *    `BIZZ_KEY_PASSWORD` for CI (.github/workflows/android.yml writes the
 *    decoded keystore to a temp file and points BIZZ_KEYSTORE_PATH at it).
 *
 * Without either, `assembleRelease` still runs but produces an *unsigned*
 * APK/AAB — useful for checking R8, not for distributing.
 */
val keystoreProperties = Properties().apply {
    val file = rootProject.file("keystore.properties")
    if (file.exists()) file.inputStream().use { load(it) }
}
fun signingValue(propertyKey: String, envName: String): String? =
    keystoreProperties.getProperty(propertyKey)?.takeIf { it.isNotBlank() } ?: System.getenv(envName)?.takeIf { it.isNotBlank() }

val releaseStorePath = signingValue("storeFile", "BIZZ_KEYSTORE_PATH")
val hasReleaseKeystore = releaseStorePath != null && file(releaseStorePath).exists()

// `-PbizzBaseUrl=https://staging.example` builds an app against another backend.
val bizzBaseUrl = (project.findProperty("bizzBaseUrl") as String?)?.trimEnd('/')?.takeIf { it.isNotEmpty() }
    ?: "https://bizz.name.ng"

/**
 * Release version, overridable from the command line so a CI job can stamp it
 * from a git tag: `-PbizzVersionCode=42 -PbizzVersionName=1.4.2`.
 *
 * Galaxy Store rejects an upload whose versionCode is not higher than the one
 * already on sale, so a forgotten bump fails the release *after* review — the
 * most expensive place to discover it.
 */
val bizzVersionCode = (project.findProperty("bizzVersionCode") as String?)?.toIntOrNull() ?: 2
val bizzVersionName = (project.findProperty("bizzVersionName") as String?) ?: "2.0.0"

android {
    namespace = "ng.name.bizz"
    compileSdk = 36

    signingConfigs {
        if (hasReleaseKeystore) {
            create("release") {
                storeFile = file(releaseStorePath)
                storePassword = signingValue("storePassword", "BIZZ_KEYSTORE_PASSWORD")
                keyAlias = signingValue("keyAlias", "BIZZ_KEY_ALIAS")
                keyPassword = signingValue("keyPassword", "BIZZ_KEY_PASSWORD")
            }
        }
    }

    flavorDimensions.add("store")
    productFlavors {
        create("samsung") {
            dimension = "store"
            applicationId = "ng.name.bizz"
            manifestPlaceholders["ADMOB_APP_ID"] = "ca-app-pub-5010473500037610~1661892727"
            buildConfigField("String", "ADMOB_APP_ID", "\"ca-app-pub-5010473500037610~1661892727\"")
            buildConfigField("String", "ADMOB_BANNER", "\"ca-app-pub-5010473500037610/7490640760\"")
            buildConfigField("String", "ADMOB_NATIVE", "\"ca-app-pub-5010473500037610/8935743088\"")
            buildConfigField("String", "ADMOB_INTERSTITIAL", "\"ca-app-pub-5010473500037610/2292502014\"")
            buildConfigField("String", "ADMOB_APP_OPEN", "\"ca-app-pub-5010473500037610/2002510366\"")
            buildConfigField("String", "ADMOB_REWARDED", "\"ca-app-pub-5010473500037610/7728607624\"")
            buildConfigField("String", "ADMOB_REWARDED_INTERSTITIAL", "\"ca-app-pub-5010473500037610/9807252887\"")
            if (hasReleaseKeystore) signingConfig = signingConfigs.getByName("release")
        }
        create("play") {
            dimension = "store"
            applicationId = "ng.name.bizz.play"
            manifestPlaceholders["ADMOB_APP_ID"] = "ca-app-pub-9117572925263537~2247927681"
            buildConfigField("String", "ADMOB_APP_ID", "\"ca-app-pub-9117572925263537~2247927681\"")
            buildConfigField("String", "ADMOB_BANNER", "\"ca-app-pub-9117572925263537/7308682675\"")
            buildConfigField("String", "ADMOB_NATIVE", "\"ca-app-pub-9117572925263537/3732012704\"")
            buildConfigField("String", "ADMOB_INTERSTITIAL", "\"ca-app-pub-9117572925263537/6462117821\"")
            buildConfigField("String", "ADMOB_APP_OPEN", "\"ca-app-pub-9117572925263537/9475293975\"")
            buildConfigField("String", "ADMOB_REWARDED", "\"ca-app-pub-9117572925263537/8242103351\"")
            buildConfigField("String", "ADMOB_REWARDED_INTERSTITIAL", "\"ca-app-pub-9117572925263537/2303768000\"")
            val playClientId = providers.gradleProperty("bizzGoogleWebClientId2").orNull?.takeIf { it.isNotBlank() }
                ?: providers.environmentVariable("BIZZ_GOOGLE_WEB_CLIENT_ID_2").orNull?.takeIf { it.isNotBlank() }
                // Public client ID from the Play flavor's Firebase config.
                ?: "1097680947873-g7glqako5vjh19bdqfqrospsfuh4hr5f.apps.googleusercontent.com"
            require(playClientId.matches(Regex("1097680947873-[a-zA-Z0-9_-]+[.]apps[.]googleusercontent[.]com"))) {
                "The Play Google OAuth client ID must belong to the Play Firebase project."
            }
            buildConfigField("String", "GOOGLE_WEB_CLIENT_ID", "\"$playClientId\"")
        }
    }

    defaultConfig {
        applicationId = "ng.name.bizz"
        minSdk = 24
        targetSdk = 36
        /**
         * Bump for every upload. Galaxy Store refuses a binary whose versionCode
         * is not higher than the one on sale, and the server's force-update gate
         * compares against it — so this must be a real, increasing integer and
         * not a hand-edited constant that gets forgotten.
         *
         * Override from CI without touching the file:
         *   ./gradlew assembleRelease -PbizzVersionCode=42 -PbizzVersionName=1.4.2
         */
        versionCode = bizzVersionCode
        versionName = bizzVersionName
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        vectorDrawables.useSupportLibrary = true
        resourceConfigurations += listOf("en")

        buildConfigField("String", "BASE_URL", "\"$bizzBaseUrl\"")
        // Exposed so the app can compare itself to the server's minimum without
        // reading the PackageManager at runtime.
        buildConfigField("int", "VERSION_CODE", "$bizzVersionCode")
        buildConfigField("String", "APP_LINK_HOST", "\"${bizzBaseUrl.removePrefix("https://").removePrefix("http://")}\"")
        /**
         * The **web** OAuth client id from the Firebase project, used by Google
         * Sign-In. Google mints the ID token against this client; the Android
         * client only proves package + signature. Supplied by
         * `-PbizzGoogleWebClientId=…` or the `BIZZ_GOOGLE_WEB_CLIENT_ID` env var
         * so the id is not baked into a public repository.
         *
         * Empty means the Google button is disabled at runtime with a clear
         * message rather than crashing the sign-in screen.
         */
        val googleWebClientId = (project.findProperty("bizzGoogleWebClientId") as String?)
            ?.takeIf { it.isNotBlank() }
            ?: System.getenv("BIZZ_GOOGLE_WEB_CLIENT_ID")
            ?: "171614619556-d4l6r0l4iku36sf34o5se4diu9nctl6o.apps.googleusercontent.com"
        buildConfigField("String", "GOOGLE_WEB_CLIENT_ID", "\"$googleWebClientId\"")
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
        debug {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    packaging {
        resources.excludes += setOf(
            "/META-INF/{AL2.0,LGPL2.1}",
            "META-INF/LICENSE*",
            "META-INF/NOTICE*",
            "META-INF/DEPENDENCIES",
            "META-INF/versions/9/OSGI-INF/MANIFEST.MF",
        )
    }

    testOptions {
        unitTests.isReturnDefaultValues = true
    }

    lint {
        abortOnError = false
        warningsAsErrors = false
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_17)
    }
}

dependencies {
    val composeBom = platform(libs.compose.bom)
    implementation(composeBom)
    androidTestImplementation(composeBom)

    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.core.splashscreen)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.navigation.compose)
    implementation(libs.androidx.datastore.preferences)
    implementation(libs.androidx.exifinterface)
    implementation(libs.androidx.browser)
    implementation(libs.google.material)

    implementation(libs.compose.ui)
    implementation(libs.compose.ui.graphics)
    implementation(libs.compose.ui.tooling.preview)
    implementation(libs.compose.material3)
    implementation(libs.compose.material.icons.extended)

    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.kotlinx.coroutines.play.services)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.okhttp)
    implementation(libs.okhttp.logging)
    implementation(libs.coil.compose)
    implementation(libs.play.services.ads)
    implementation(libs.androidx.biometric)
    implementation(libs.play.review.ktx)
    implementation(libs.androidx.glance.appwidget)
    implementation(libs.androidx.work.runtime.ktx)
    implementation(libs.firebase.messaging)

    // Firebase. The BoM governs versions for every artifact below.
    implementation(platform(libs.firebase.bom))
    implementation(libs.firebase.auth)
    implementation(libs.firebase.firestore)

    // Google Sign-In through Credential Manager.
    implementation(libs.androidx.credentials)
    implementation(libs.androidx.credentials.play.services)
    implementation(libs.googleid)

    debugImplementation(libs.compose.ui.tooling)
    debugImplementation(libs.compose.ui.test.manifest)

    testImplementation(libs.junit)
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.robolectric)
    testImplementation(libs.androidx.test.core)
}
