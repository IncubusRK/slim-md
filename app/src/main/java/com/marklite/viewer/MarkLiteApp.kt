package com.marklite.viewer

import android.app.Application
import android.content.pm.ApplicationInfo
import android.webkit.WebView

class MarkLiteApp : Application() {

    override fun onCreate() {
        super.onCreate()

        // Colour schemes are painted at runtime from themes.json, so the app does not
        // force an AppCompat night mode: resources keep following the system defaults
        // and every Activity repaints itself from the active palette.
        Prefs.get(this)

        val debuggable = (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0
        if (debuggable) {
            WebView.setWebContentsDebuggingEnabled(true)
        }

        // Housekeeping off the main thread: shared images/PNGs older than three days.
        Thread({
            CacheCleaner.pruneShared(cacheDir)
        }, "ml-cache-cleanup").start()
    }
}