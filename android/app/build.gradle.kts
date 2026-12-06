plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
}
android {
    namespace = "com.example.companion"
    compileSdk = 36
    buildToolsVersion = "36.0.0"
    defaultConfig {
        applicationId = "com.example.companion"
        minSdk = 31
        targetSdk = 36
        versionCode = 3
        versionName = "0.3.0"
        val buildLabel = providers.gradleProperty("buildLabel").orElse("v0.3-fixes").get()
        buildConfigField("String", "BUILD_LABEL", "\"$buildLabel\"")
    }
    buildFeatures { compose = true; buildConfig = true }
    buildTypes {
        debug {
            // Configurable local port only. Never point demo at a remote host.
            val port = providers.gradleProperty("demoPort").orElse("8001").get().toInt()
            require(port in 1024..65535) { "demoPort must be 1024..65535" }
            buildConfigField("String", "DEMO_API_URL", "\"http://127.0.0.1:$port/demo/snapshot\"")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}
dependencies {
    implementation(platform("androidx.compose:compose-bom:2024.12.01"))
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.lifecycle:lifecycle-viewmodel-ktx:2.8.7")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.8.7")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    // 1.0.45036 ships a broken AAR that references org.webrtc.Environment but omits
    // the class, so PeerConnectionFactory.builder() throws NoClassDefFoundError at
    // runtime. 1.0.48013 is the closest fixed version with an identical API surface.
    implementation("com.infobip:google-webrtc:1.0.48013")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
    testImplementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:1.9.0")
}
