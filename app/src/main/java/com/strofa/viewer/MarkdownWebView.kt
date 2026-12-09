package com.strofa.viewer

import android.content.Context
import android.graphics.Color
import android.util.AttributeSet
import android.view.MotionEvent
import android.view.ViewGroup
import android.view.ScaleGestureDetector
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebViewAssetLoader
import java.util.Locale

class MarkdownWebView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
    defStyleAttr: Int = 0,
) : WebView(context, attrs, defStyleAttr) {

    /** Invoked (throttled to one animation frame) when pinch changes the font scale. */
    var onFontScaleChange: ((scale: Float, focusY: Float) -> Unit)? = null

    /** Current font scale, kept in sync by ViewerActivity. */
    var scaleValue: Float = 1f

    private var pendingScale = 1f
    private var pendingFocusY = 0f
    private var scaleScheduled = false
    private var multiTouch = false

    private val scaleDetector = ScaleGestureDetector(context, object : ScaleGestureDetector.SimpleOnScaleGestureListener() {
        override fun onScaleBegin(detector: ScaleGestureDetector): Boolean {
            multiTouch = true
            return true
        }

        override fun onScale(detector: ScaleGestureDetector): Boolean {
            val factor = detector.scaleFactor
            if (!factor.isFinite() || factor <= 0f) return true
            scaleValue = (scaleValue * factor).coerceIn(Prefs.MIN_FONT_SCALE, Prefs.MAX_FONT_SCALE)
            pendingScale = scaleValue
            pendingFocusY = if (detector.focusY.isFinite()) detector.focusY.coerceAtLeast(0f) else 0f
            scheduleScaleUpdate()
            return true
        }

        override fun onScaleEnd(detector: ScaleGestureDetector) {
            multiTouch = false
        }
    })

    init {
        isVerticalScrollBarEnabled = false
        isHorizontalScrollBarEnabled = false
        overScrollMode = OVER_SCROLL_NEVER
        setBackgroundColor(Color.TRANSPARENT)
        configureSettings()
    }

    fun configureSettings() {
        settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            setSupportZoom(false)
            builtInZoomControls = false
            displayZoomControls = false
            textZoom = 100
            mediaPlaybackRequiresUserGesture = true
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            javaScriptCanOpenWindowsAutomatically = false
            setSupportMultipleWindows(false)
            loadsImagesAutomatically = true
            blockNetworkImage = false
            defaultTextEncodingName = "utf-8"
            cacheMode = WebSettings.LOAD_DEFAULT
        }
    }

    override fun onTouchEvent(event: MotionEvent): Boolean {
        val action = event.actionMasked
        if (action == MotionEvent.ACTION_DOWN) multiTouch = false
        if (action == MotionEvent.ACTION_POINTER_DOWN) multiTouch = true

        if (multiTouch || event.pointerCount > 1) {
            scaleDetector.onTouchEvent(event)
            if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) {
                multiTouch = false
            }
            if (scaleDetector.isInProgress || event.pointerCount > 1) {
                return true
            }
        }
        return super.onTouchEvent(event)
    }

    private fun scheduleScaleUpdate() {
        if (scaleScheduled) return
        scaleScheduled = true
        postOnAnimation {
            scaleScheduled = false
            if (isAttachedToWindow) {
                onFontScaleChange?.invoke(pendingScale, pendingFocusY)
            }
        }
    }

    fun destroySafely() {
        (parent as? ViewGroup)?.removeView(this)
        stopLoading()
        removeJavascriptInterface("Native")
        webViewClient = WebViewClient()
        destroy()
    }
}

/**
 * Intercepts the virtual asset host, routes external links outside and reports
 * page lifecycle events back to the Activity.
 */
class MarkdownWebViewClient(
    private val loader: WebViewAssetLoader,
    private val onPageFinished: (String?) -> Unit,
    private val onPageError: (String?, String?) -> Unit,
    private val onExternalUrl: (String) -> Unit,
) : WebViewClient() {

    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
        loader.shouldInterceptRequest(request.url)

    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
        val url = request.url
        val scheme = url.scheme?.lowercase(Locale.ROOT) ?: return true
        val host = url.host.orEmpty()
        if (scheme == "https" && host.equals(WebContent.HOST, ignoreCase = true)) {
            return false
        }
        if (scheme == "http" || scheme == "https" || scheme == "mailto" || scheme == "tel") {
            onExternalUrl(url.toString())
            return true
        }
        return true
    }

    override fun onPageFinished(view: WebView, url: String?) {
        onPageFinished(url)
    }

    override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
        if (request.isForMainFrame) {
            onPageError(request.url?.toString(), error.description?.toString())
        }
    }
}