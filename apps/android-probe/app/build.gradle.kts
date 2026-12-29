import org.jetbrains.kotlin.gradle.dsl.JvmTarget
import java.io.File

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val probeVersionCode = (project.findProperty("probeVersionCode") as String?)?.toIntOrNull() ?: 1
val probeVersionName = (project.findProperty("probeVersionName") as String?) ?: "1.0.0"
val probeKeystorePath = project.findProperty("probeKeystorePath") as String?
val probeStorePassword = project.findProperty("probeStorePassword") as String?
val probeKeyAlias = project.findProperty("probeKeyAlias") as String?
val probeKeyPassword = project.findProperty("probeKeyPassword") as String?

android {
    namespace = "com.nvnlab.coincrew.probe"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.nvnlab.coincrew.probe"
        minSdk = 28
        targetSdk = 36
        versionCode = probeVersionCode
        versionName = probeVersionName
    }

    buildFeatures {
        buildConfig = true
    }

    signingConfigs {
        if (
            !probeKeystorePath.isNullOrBlank() &&
            !probeStorePassword.isNullOrBlank() &&
            !probeKeyAlias.isNullOrBlank() &&
            !probeKeyPassword.isNullOrBlank()
        ) {
            create("probeSigning") {
                storeFile = File(probeKeystorePath)
                storePassword = probeStorePassword
                keyAlias = probeKeyAlias
                keyPassword = probeKeyPassword
            }
        }
    }

    buildTypes {
        debug {
            isDebuggable = true
            buildConfigField("boolean", "ALLOW_SHELL_PACKAGE", "true")
            signingConfigs.findByName("probeSigning")?.let {
                signingConfig = it
            }
        }
        release {
            isDebuggable = false
            isMinifyEnabled = false
            buildConfigField("boolean", "ALLOW_SHELL_PACKAGE", "false")
            signingConfigs.findByName("probeSigning")?.let {
                signingConfig = it
            }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    lint {
        abortOnError = true
        checkReleaseBuilds = true
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_17)
    }
}

dependencies {
    // Intentionally zero runtime libraries beyond Kotlin stdlib so no library can merge permissions.
    testImplementation("junit:junit:4.13.2")
}
