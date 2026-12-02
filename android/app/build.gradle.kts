import org.jetbrains.kotlin.gradle.dsl.JvmTarget
import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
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

android {
    namespace = "ng.name.bizz"
    compileSdk = 36

    defaultConfig {
        applicationId = "ng.name.bizz"
        minSdk = 24
        targetSdk = 36
        versionCode = 1
        versionName = "1.0.0"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        vectorDrawables.useSupportLibrary = true
        resourceConfigurations += listOf("en")

        buildConfigField("String", "BASE_URL", "\"$bizzBaseUrl\"")
        buildConfigField("String", "APP_LINK_HOST", "\"${bizzBaseUrl.removePrefix("https://").removePrefix("http://")}\"")
    }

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

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            if (hasReleaseKeystore) signingConfig = signingConfigs.getByName("release")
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
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.okhttp)
    implementation(libs.okhttp.logging)
    implementation(libs.coil.compose)
    implementation(libs.play.services.ads)

    debugImplementation(libs.compose.ui.tooling)
    debugImplementation(libs.compose.ui.test.manifest)

    testImplementation(libs.junit)
    testImplementation(libs.kotlinx.coroutines.test)
}
