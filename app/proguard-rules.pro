# Keep the @JavascriptInterface class and its methods.
-keepclassmembers class com.slimmd.viewer.NativeBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class com.slimmd.viewer.NativeBridge { *; }

# AndroidX WebKit
-dontwarn org.chromium.**