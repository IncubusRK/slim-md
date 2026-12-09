# Keep the @JavascriptInterface class and its methods.
-keepclassmembers class com.strofa.viewer.NativeBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class com.strofa.viewer.NativeBridge { *; }

# AndroidX WebKit
-dontwarn org.chromium.**