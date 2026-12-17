import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.ksp)
}

// Current git branch at build time; "unknown" when git is unavailable or HEAD is detached.
// (Project.exec was removed in Gradle 9; providers.exec is the configuration-time replacement.)
val gitBranch: String = try {
    providers.exec {
        commandLine("git", "rev-parse", "--abbrev-ref", "HEAD")
    }.standardOutput.asText.get().trim()
        .takeIf { it.isNotEmpty() && it != "HEAD" } ?: "unknown"
} catch (_: Exception) {
    "unknown"
}

// Shytstore distribution: versions are independent of upstream and host git tags.

android {
    namespace = "com.mpx.player"
    compileSdk = 36
    // Installed platform package is android-36-ext19 (API 36 + extension level 19).
    compileSdkExtension = 19

    // Modified for the independently signed Shytstore distribution.
    defaultConfig {
        applicationId = "com.awwsheeshh.mpxplayer"
        minSdk = 24
        targetSdk = 34
        // Do not derive our version from the enclosing Sheesh's Phone git tags.
        // Release automation must explicitly provide these properties.
        versionCode = providers.gradleProperty("shytstoreVersionCode").orNull?.toInt() ?: 1
        versionName = providers.gradleProperty("shytstoreVersionName").orNull ?: "1.0.0-dev"

        buildConfigField("String", "GIT_BRANCH", "\"$gitBranch\"")

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        // NOTE: no ndk abiFilters here — ABI splits below govern which ABIs
        // are packaged, and AGP rejects abiFilters when splits are set.
    }

    flavorDimensions += "store"
    productFlavors {
        create("github") {
            dimension = "store"
            // Modified: upstream APKs use a different signing key.
            buildConfigField("boolean", "SELF_UPDATE_ENABLED", "false")
        }
        create("fdroid") {
            dimension = "store"
            buildConfigField("boolean", "SELF_UPDATE_ENABLED", "false")
        }
    }

    testOptions {
        unitTests.isReturnDefaultValues = true
    }

    sourceSets {
        getByName("test") {
            java.directories.add("src/testFixtures/java")
            kotlin.directories.add("src/testFixtures/java")
        }
        getByName("androidTest") {
            java.directories.add("src/testFixtures/java")
            kotlin.directories.add("src/testFixtures/java")
        }
    }

    splits {
        abi {
            isEnable = true
            reset()
            include("arm64-v8a", "armeabi-v7a")
            // Modified for Shytstore: produce one APK containing both ARM ABIs.
            // This does not add x86 support; verify native libraries before release.
            isUniversalApk = true
        }
    }

    buildTypes {
        // Minified test build: R8 + resource shrinking, still signed with the
        // debug key, so no release key is needed. Produces per-ABI splits
        // (app-arm64-v8a-minified.apk, app-armeabi-v7a-minified.apk).
        create("minified") {
            initWith(getByName("debug"))
            isDebuggable = false
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            signingConfig = signingConfigs.getByName("debug")
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }
    compileOptions {
        isCoreLibraryDesugaringEnabled = true
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlin {
        compilerOptions {
            jvmTarget = JvmTarget.JVM_17
        }
    }
    buildFeatures {
        buildConfig = true
        compose = true
    }
    composeCompiler {
        includeComposeMappingFile.set(false)
    }
    packaging {
        // Native libs (mpv) are extracted at install time
        // (useLegacyPackaging). AGP 9 refuses
        // android:extractNativeLibs="true" in the manifest — this is the
        // build-script equivalent.
        jniLibs {
            useLegacyPackaging = true
        }
        resources {
            excludes += listOf("/META-INF/{AL2.0,LGPL2.1}", "/META-INF/DEPENDENCIES", "/META-INF/LICENSE*", "/META-INF/NOTICE*")
        }
    }
    lint {
        checkReleaseBuilds = false
    }
}

dependencies {
    val composeBom = platform(libs.androidx.compose.bom)
    implementation(composeBom)
    androidTestImplementation(composeBom)

    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    // ViewModel + viewModelScope for the Phase 2 ViewModels.
    implementation(libs.androidx.lifecycle.viewmodel.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.graphics)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.material.icons.extended)
    implementation(libs.androidx.navigation.compose)
    implementation(libs.androidx.media)
    // MPV engine dependency (Issue #52)
    implementation(libs.mpv.android.lib) {
        exclude(group = "org.jetbrains.kotlin")
        exclude(group = "androidx.appcompat")
    }
    // Haze 2.0 visual effects (M2.5 UI revolution)
    implementation(libs.haze)
    // NewPipeExtractor for direct YouTube stream extraction (F-Droid friendly, pure JVM)
    coreLibraryDesugaring("com.android.tools:desugar_jdk_libs_nio:2.1.5")
    implementation("com.github.teamnewpipe:NewPipeExtractor:v0.27.1")
    // Data layer dependency (Room persistence)
    implementation(libs.room.runtime)
    implementation(libs.room.ktx)
    ksp(libs.room.compiler)

    // Koin 4.2.2 dependency injection (migration Phase 1).
    // koin-android: startKoin + androidContext + module DSL.
    // koin-compose / koin-compose-viewmodel: koinInject / koinViewModel
    // for the ViewModel phase (Phase 2); declared here so the
    // dependency set is complete from the start.
    implementation(libs.koin.android)
    implementation(libs.koin.compose)
    implementation(libs.koin.compose.viewmodel)
    debugImplementation(libs.androidx.compose.ui.tooling)
    debugImplementation(libs.androidx.compose.ui.test.manifest)
    androidTestImplementation(libs.androidx.compose.ui.test.junit4)

    // Unit tests (migration Phase 2a — first test source set in the repo).
    // ViewModels are tested with fakes, no mocking framework.
    testImplementation(libs.junit)
    // kotlinx-coroutines-test aligned to the coroutines-core version
    // the project resolves (1.10.2, seeded in the local Maven repo).
    testImplementation(libs.kotlinx.coroutines.test)
}
