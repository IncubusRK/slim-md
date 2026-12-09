# Keep the @JavascriptInterface class and its methods.
-keepclassmembers class com.marklite.viewer.NativeBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class com.marklite.viewer.NativeBridge { *; }

# AndroidX WebKit
-dontwarn org.chromium.**