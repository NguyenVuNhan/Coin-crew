import org.jetbrains.kotlin.gradle.dsl.JvmTarget
import java.io.File

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val trialVersionCode = (project.findProperty("trialVersionCode") as String?)?.toIntOrNull() ?: 1
val trialVersionName = (project.findProperty("trialVersionName") as String?) ?: "1.0.0"
val trialKeystorePath = project.findProperty("trialKeystorePath") as String?
val trialStorePassword = project.findProperty("trialStorePassword") as String?
val trialKeyAlias = project.findProperty("trialKeyAlias") as String?
val trialKeyPassword = project.findProperty("trialKeyPassword") as String?

val verifyGeneratedAssets by tasks.registering {
    val readerFile = file("src/main/assets/reader.js")
    val casesFile = file("src/main/assets/cases.json")
    doLast {
        if (!readerFile.exists() || !casesFile.exists()) {
            throw GradleException(
                "Missing generated assets (${readerFile.name} / ${casesFile.name}). " +
                    "Run `node apps/android-trial/scripts/build-reader.mjs` first.",
            )
        }
    }
}

tasks.named("preBuild") {
    dependsOn(verifyGeneratedAssets)
}

android {
    namespace = "com.nvnlab.coincrew.trial"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.nvnlab.coincrew.trial"
        minSdk = 28
        targetSdk = 36
        versionCode = trialVersionCode
        versionName = trialVersionName
    }

    buildFeatures {
        buildConfig = true
    }

    signingConfigs {
        if (
            !trialKeystorePath.isNullOrBlank() &&
            !trialStorePassword.isNullOrBlank() &&
            !trialKeyAlias.isNullOrBlank() &&
            !trialKeyPassword.isNullOrBlank()
        ) {
            create("trialSigning") {
                storeFile = File(trialKeystorePath)
                storePassword = trialStorePassword
                keyAlias = trialKeyAlias
                keyPassword = trialKeyPassword
            }
        }
    }

    buildTypes {
        debug {
            isDebuggable = true
            signingConfigs.findByName("trialSigning")?.let {
                signingConfig = it
            }
        }
        release {
            isDebuggable = false
            isMinifyEnabled = false
            signingConfigs.findByName("trialSigning")?.let {
                signingConfig = it
            }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    testOptions {
        unitTests.isReturnDefaultValues = true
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
    implementation("androidx.javascriptengine:javascriptengine:1.1.1")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}
