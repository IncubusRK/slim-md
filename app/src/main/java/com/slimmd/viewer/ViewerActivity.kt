package com.slimmd.viewer

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.res.Configuration
import android.graphics.drawable.ColorDrawable
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.ActionMode
import android.view.KeyEvent
import android.view.Menu
import android.view.MenuItem
import android.view.View
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import android.widget.ImageButton
import android.widget.ImageView
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.widget.AppCompatButton
import androidx.appcompat.widget.Toolbar
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import org.json.JSONException
import org.json.JSONObject
import org.json.JSONTokener
import java.io.File
import java.io.IOException
import java.util.Locale

class ViewerActivity : AppCompatActivity() {

    private lateinit var prefs: Prefs
    private lateinit var catalog: ThemeCatalog
    private lateinit var palette: Palette
    private lateinit var reader: DocumentReader
    private lateinit var recents: RecentsStore

    private lateinit var rootView: View
    private lateinit var toolbar: Toolbar
    private lateinit var webView: MarkdownWebView
    private lateinit var renderHint: ProgressBar
    private lateinit var loadingView: View
    private lateinit var loadingProgress: ProgressBar
    private lateinit var loadingText: TextView
    private lateinit var errorView: View
    private lateinit var errorIcon: ImageView
    private lateinit var errorTitle: TextView
    private lateinit var errorMessage: TextView
    private lateinit var errorRetry: AppCompatButton
    private lateinit var errorRemove: AppCompatButton
    private lateinit var searchPanel: View
    private lateinit var searchInput: EditText
    private lateinit var searchCounter: TextView
    private lateinit var searchPrev: ImageButton
    private lateinit var searchNext: ImageButton
    private lateinit var searchClose: ImageButton

    private val main = Handler(Looper.getMainLooper())

    private var source: DocumentSource? = null
    private var prepared: DocumentReader.Prepared? = null
    private var lastIntent: Intent? = null

    private var rendered = false
    private var booted = false
    private var loadFailed = false
    private var prepareFailed = false

    private var appliedFont: String = Prefs.FONT_SANS
    private var appliedScale: Float = Prefs.DEFAULT_FONT_SCALE

    private var timeoutRunnable: Runnable? = null
    private var searchRunnable: Runnable? = null

    private var searchVisible = false

    private var lastPosition: String? = null
    private var restorePending = false
    private var pendingRotationPosition: String? = null
    private var captureOnPause = false
    private var failedUri: Uri? = null

    private var backCallback: OnBackPressedCallback? = null
    private var loadGeneration = 0
    private var pageGeneration = 0

    override fun onCreate(savedInstanceState: Bundle?) {
        prefs = Prefs.get(this)
        catalog = ThemeCatalog.get(this)
        palette = catalog.palette(
            prefs.resolvedSchemeId(resources.configuration),
            prefs.effectiveBrightness(resources.configuration),
        )
        appliedFont = prefs.fontFamily
        appliedScale = prefs.fontScale

        setTheme(R.style.Theme_SlimMD_Viewer)
        super.onCreate(savedInstanceState)
        UiKit.edgeToEdge(this)
        window.setBackgroundDrawable(ColorDrawable(palette.bg))
        window.decorView.setBackgroundColor(palette.bg)
        setContentView(R.layout.activity_viewer)

        reader = DocumentReader(this)
        recents = RecentsStore(this)

        bindViews()
        setupToolbar()
        setupWebView()
        setupSearch()
        setupError()
        setupBack()
        UiKit.applySystemBarInsets(rootView)

        if (savedInstanceState != null) {
            lastPosition = savedInstanceState.getString(KEY_POSITION)
            restorePending = !lastPosition.isNullOrBlank()
        }

        applyUiTheme()
        loadDocument(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        restorePending = false
        lastPosition = null
        loadDocument(intent)
    }

    private fun bindViews() {
        rootView = findViewById(R.id.root)
        toolbar = findViewById(R.id.toolbar)
        webView = findViewById(R.id.webview)
        renderHint = findViewById(R.id.render_hint)
        loadingView = findViewById(R.id.loading_view)
        loadingProgress = findViewById(R.id.loading_progress)
        loadingText = findViewById(R.id.loading_text)
        errorView = findViewById(R.id.error_view)
        errorIcon = findViewById(R.id.error_icon)
        errorTitle = findViewById(R.id.error_title)
        errorMessage = findViewById(R.id.error_message)
        errorRetry = findViewById(R.id.error_retry)
        errorRemove = findViewById(R.id.error_remove)
        searchPanel = findViewById(R.id.search_panel)
        searchInput = findViewById(R.id.search_input)
        searchCounter = findViewById(R.id.search_counter)
        searchPrev = findViewById(R.id.search_prev)
        searchNext = findViewById(R.id.search_next)
        searchClose = findViewById(R.id.search_close)
    }

    private fun setupToolbar() {
        toolbar.navigationContentDescription = getString(R.string.action_back)
        toolbar.setNavigationOnClickListener { finish() }
        toolbar.inflateMenu(R.menu.menu_viewer)
        toolbar.setOnMenuItemClickListener { item ->
            when (item.itemId) {
                R.id.action_search -> {
                    toggleSearch()
                    true
                }
                R.id.action_settings -> {
                    startActivity(Intent(this, SettingsActivity::class.java))
                    true
                }
                R.id.action_more -> {
                    showOverflowMenu()
                    true
                }
                else -> false
            }
        }
    }

    private fun setupWebView() {
        webView.configureSettings()
        webView.scaleValue = prefs.fontScale
        webView.onFontScaleChange = { scale, focusY -> onPinchScale(scale, focusY) }

        val bridge = NativeBridge(
            appContext = applicationContext,
            cacheDir = cacheDir,
            mainHandler = main,
            userAgent = webView.settings.userAgentString.orEmpty(),
            localRootProvider = { source?.takeIf { it.isLocalFile }?.parentDir },
            onEvent = ::onNativeEvent,
            onShareFile = ::shareFile,
            onOpenExternal = ::openExternal,
            onError = { message -> Toast.makeText(this, message, Toast.LENGTH_LONG).show() },
        )
        webView.addJavascriptInterface(bridge, "Native")

        val loader = WebContent.createAssetLoader(
            context = this,
            docsDir = File(cacheDir, DocumentReader.DOCS_DIR),
            localRootProvider = { source?.takeIf { it.isLocalFile }?.parentDir },
        )
        webView.webViewClient = MarkdownWebViewClient(
            loader = loader,
            onPageFinished = { url -> if (isCurrentPage(url)) onPageFinished() },
            onPageError = { url, description -> if (isCurrentPage(url)) onPageError(description) },
            onExternalUrl = ::openExternal,
        )
    }

    private fun setupSearch() {
        searchInput.addTextChangedListener(object : android.text.TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) = Unit
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) = Unit
            override fun afterTextChanged(s: android.text.Editable?) {
                scheduleSearch(s?.toString().orEmpty())
            }
        })
        searchInput.setOnEditorActionListener { _, actionId, event ->
            val enter = event != null && event.keyCode == KeyEvent.KEYCODE_ENTER &&
                event.action == KeyEvent.ACTION_DOWN
            if (actionId == EditorInfo.IME_ACTION_SEARCH || enter) {
                findNext()
                true
            } else {
                false
            }
        }
        searchPrev.setOnClickListener { findPrev() }
        searchNext.setOnClickListener { findNext() }
        searchClose.setOnClickListener { closeSearch() }
    }

    private fun setupError() {
        errorRetry.setOnClickListener {
            if (prepareFailed) {
                lastIntent?.let { loadDocument(it) }
            } else {
                hideError()
                rendered = false
                booted = false
                loadFailed = false
                showLoading(getString(R.string.loading_rendering))
                renderHint.visibility = View.VISIBLE
                webView.scaleValue = prefs.fontScale
                loadViewerPage()
                scheduleTimeout()
            }
        }
        errorRemove.setOnClickListener {
            val uri = failedUri
            if (uri != null) {
                forgetRecent(uri)
                toast(R.string.toast_removed)
            }
            failedUri = null
            errorRemove.visibility = View.GONE
        }
    }

    private fun setupBack() {
        val callback = object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (searchVisible) {
                    closeSearch()
                    return
                }
                if (!booted || loadFailed) {
                    finishWithBack()
                    return
                }
                webView.evaluateJavascript("window.ML ? !!ML.closeTopOverlay() : false") { value ->
                    if (value != "true") finishWithBack()
                }
            }
        }
        backCallback = callback
        onBackPressedDispatcher.addCallback(this, callback)
    }

    private fun finishWithBack() {
        backCallback?.isEnabled = false
        onBackPressedDispatcher.onBackPressed()
    }

    // ---- document loading ----

    private sealed interface LoadResult {
        data class Success(
            val source: DocumentSource,
            val prepared: DocumentReader.Prepared,
        ) : LoadResult

        data class Failure(
            val message: String,
            val security: Boolean = false,
            val uri: Uri? = null,
            val autoRemoveFromRecents: Boolean = false,
        ) : LoadResult

        object Empty : LoadResult
    }

    private fun loadDocument(newIntent: Intent?) {
        if (newIntent == null) {
            if (source == null) {
                toast(R.string.error_empty_uri)
                finish()
            }
            return
        }
        lastIntent = Intent(newIntent)
        val generation = ++loadGeneration

        prepareFailed = false
        loadFailed = false
        rendered = false
        booted = false
        failedUri = null
        cancelTimeout()
        renderHint.visibility = View.GONE
        showLoading(getString(R.string.loading_opening))

        Thread {
            val result = try {
                val parsed = DocumentSourceFactory.fromIntent(this, newIntent)
                if (parsed == null) {
                    LoadResult.Empty
                } else {
                    try {
                        LoadResult.Success(parsed, reader.prepare(parsed))
                    } catch (e: DocumentException) {
                        LoadResult.Failure(
                            message = e.message ?: getString(R.string.error_read),
                            security = e.security,
                            uri = parsed.uri,
                            autoRemoveFromRecents = e.security || e.missing,
                        )
                    }
                }
            } catch (e: DocumentException) {
                LoadResult.Failure(
                    e.message ?: getString(R.string.error_unsupported),
                    e.security,
                    autoRemoveFromRecents = e.security || e.missing,
                )
            } catch (e: Exception) {
                LoadResult.Failure(getString(R.string.error_read))
            }
            runOnUiThread {
                if (generation == loadGeneration && !isDestroyed && !isFinishing) {
                    applyLoadResult(result)
                }
            }
        }.start()
    }

    private fun applyLoadResult(result: LoadResult) {
        when (result) {
            is LoadResult.Success -> {
                val newSource = result.source
                source = newSource
                prepared = result.prepared
                prepareFailed = false
                loadFailed = false
                rendered = false
                booted = false
                failedUri = null

                UiKit.setToolbarTitle(toolbar, newSource.displayName)
                toolbar.subtitle = null

                newSource.uri?.let { uri ->
                    if (prefs.historyEnabled) {
                        UriPermissions.persistRead(this, uri)
                        recents.add(
                            uri = uri.toString(),
                            name = newSource.displayName,
                            path = if (newSource.isLocalFile) uri.path else null,
                        )
                    }
                }

                hideError()
                closeSearch()
                appliedScale = prefs.fontScale
                webView.scaleValue = appliedScale
                showLoading(getString(R.string.loading_rendering))
                renderHint.visibility = View.VISIBLE
                loadViewerPage()
                scheduleTimeout()
            }
            is LoadResult.Failure -> {
                prepareFailed = true
                val uri = result.uri
                val wasInRecents = uri != null && recents.contains(uri.toString())
                if (result.autoRemoveFromRecents && uri != null) {
                    // Only genuinely lost access (revoked grant / deleted file) cleans itself up.
                    forgetRecent(uri)
                    failedUri = null
                    showError(result.message, showRemove = false)
                } else {
                    failedUri = uri
                    showError(result.message, showRemove = wasInRecents)
                }
            }
            LoadResult.Empty -> {
                toast(R.string.error_empty_uri)
                finish()
            }
        }
    }

    private fun forgetRecent(uri: Uri) {
        recents.remove(uri.toString())
        if (uri.scheme == "content") {
            UriPermissions.releaseRead(this, uri)
        }
    }

    private fun onPageFinished() {
        if (prepared == null) return
        bootDocument()
    }

    private fun loadViewerPage() {
        pageGeneration++
        webView.loadUrl("${WebContent.INDEX_URL}?g=$pageGeneration")
    }

    /** Ignores page callbacks that belong to a previous document load. */
    private fun isCurrentPage(url: String?): Boolean {
        if (url.isNullOrBlank()) return false
        val generation = Uri.parse(url).getQueryParameter("g")?.toIntOrNull() ?: return false
        return generation == pageGeneration
    }

    private fun onPageError(description: String?) {
        if (rendered) return
        cancelTimeout()
        showError(description?.takeIf { it.isNotBlank() } ?: getString(R.string.error_render))
    }

    private fun bootDocument() {
        val doc = prepared ?: return
        booted = true
        rendered = false
        hideError()

        val name = source?.displayName ?: getString(R.string.untitled)
        val localImages = source?.hasLocalImages == true
        val script = buildString {
            append("(function(){")
            append("if(!window.ML){try{if(window.Native){Native.postMessage(JSON.stringify({type:'error',message:")
            append(JSONObject.quote(getString(R.string.error_renderer_missing)))
            append("}));}}catch(e){}return;}")
            append("ML.boot({")
            append("docsUrl:").append(JSONObject.quote("/docs/${doc.docId}.md")).append(',')
            append("name:").append(JSONObject.quote(name)).append(',')
            append("scheme:").append(JSONObject.quote(palette.schemeId)).append(',')
            append("brightness:").append(JSONObject.quote(palette.brightness)).append(',')
            append("font:").append(JSONObject.quote(prefs.fontFamily)).append(',')
            append("fontScale:").append(fmt(prefs.fontScale)).append(',')
            append("localImages:").append(if (localImages) "true" else "false").append(',')
            append("baseUrl:").append(JSONObject.quote("/local/"))
            append("});})();")
        }
        webView.evaluateJavascript(script, null)
        // The page is now on its own background: reveal the JS skeleton instead of
        // covering it with the native spinner for the whole render.
        hideLoading()
        renderHint.visibility = View.VISIBLE
        scheduleTimeout()
    }

    // ---- native bridge & page events ----

    private fun onNativeEvent(event: JSONObject) {
        val eventDocId = event.optString("docId")
        val currentDocId = prepared?.docId
        if (eventDocId.isNotEmpty() && eventDocId != currentDocId) {
            return
        }
        when (event.optString("type")) {
            "rendered" -> {
                rendered = true
                loadFailed = false
                cancelTimeout()
                hideLoading()
                hideError()
                renderHint.visibility = View.GONE
                if (prefs.fontFamily != appliedFont) {
                    appliedFont = prefs.fontFamily
                }
                if (prefs.fontScale != appliedScale) {
                    appliedScale = prefs.fontScale
                    webView.scaleValue = appliedScale
                    pushFontScale(appliedScale, 0f)
                }
                pushAppearance()
                pushFont()
                if (restorePending) {
                    restorePending = false
                    main.postDelayed({ restorePosition(lastPosition) }, 60)
                }
                if (searchVisible) {
                    performSearch(searchInput.text?.toString().orEmpty())
                }
            }
            "error" -> {
                rendered = false
                cancelTimeout()
                val message = event.optString("message").takeIf { it.isNotBlank() }
                    ?: getString(R.string.error_render)
                showError(message)
            }
            "title" -> {
                val title = event.optString("title")
                if (title.isNotBlank() && title != toolbar.title) {
                    toolbar.subtitle = title
                }
            }
        }
    }

    private fun scheduleTimeout() {
        cancelTimeout()
        val runnable = Runnable {
            if (!rendered && !loadFailed) {
                showError(getString(R.string.error_timeout))
            }
        }
        timeoutRunnable = runnable
        main.postDelayed(runnable, RENDER_TIMEOUT_MS)
    }

    private fun cancelTimeout() {
        timeoutRunnable?.let { main.removeCallbacks(it) }
        timeoutRunnable = null
    }

    // ---- appearance ----

    private fun currentPalette(): Palette = catalog.palette(
        prefs.resolvedSchemeId(resources.configuration),
        prefs.effectiveBrightness(resources.configuration),
    )

    private fun applyUiTheme() {
        val p = palette
        UiKit.applyBars(this, p)
        window.decorView.setBackgroundColor(p.bg)
        rootView.setBackgroundColor(p.bg)

        UiKit.styleToolbar(toolbar, p, withBack = true)
        UiKit.tintMenu(toolbar, p)

        webView.setBackgroundColor(p.bg)

        searchPanel.setBackgroundColor(p.surface)
        searchInput.setTextColor(p.fg)
        searchInput.setHintTextColor(p.muted)
        searchInput.background = UiKit.roundedBackground(this, p.bg, 20f, 1f, p.border)
        searchInput.textCursorDrawable?.setTint(p.accent)
        searchCounter.setTextColor(p.muted)
        UiKit.tintImage(searchPrev, p.fg)
        UiKit.tintImage(searchNext, p.fg)
        UiKit.tintImage(searchClose, p.fg)

        loadingView.setBackgroundColor(p.bg)
        loadingText.setTextColor(p.muted)
        loadingProgress.indeterminateTintList = android.content.res.ColorStateList.valueOf(p.accent)
        renderHint.indeterminateTintList = android.content.res.ColorStateList.valueOf(p.accent)

        errorView.setBackgroundColor(p.bg)
        errorIcon.imageTintList = android.content.res.ColorStateList.valueOf(p.muted)
        errorTitle.setTextColor(p.fg)
        errorMessage.setTextColor(p.muted)
        errorRetry.background = UiKit.primaryButtonBackground(this, p)
        errorRetry.setTextColor(p.onAccent)
        errorRemove.backgroundTintList = null
        errorRemove.background = UiKit.roundedBackground(this, android.graphics.Color.TRANSPARENT, 24f, 1f, p.border)
        errorRemove.setTextColor(p.accent)

        if (::toolbar.isInitialized) {
            UiKit.ellipsizeTitle(toolbar)
        }
    }

    private fun pushAppearance() {
        if (!rendered) return
        eval(
            "window.ML && ML.setAppearance(" +
                JSONObject.quote(palette.schemeId) + "," + JSONObject.quote(palette.brightness) + ")"
        )
    }

    private fun pushFont() {
        if (!rendered) return
        eval("window.ML && ML.setFont(" + JSONObject.quote(prefs.fontFamily) + ")")
    }

    private fun pushFontScale(scale: Float, focusY: Float) {
        if (!rendered) return
        eval("window.ML && ML.setFontScale(${fmt(scale)}, ${fmt(focusY)})")
    }

    private fun syncAppearance() {
        val fresh = currentPalette()
        if (fresh.schemeId != palette.schemeId || fresh.brightness != palette.brightness) {
            palette = fresh
            applyUiTheme()
            pushAppearance()
        } else {
            palette = fresh
        }
        if (prefs.fontFamily != appliedFont) {
            appliedFont = prefs.fontFamily
            pushFont()
        }
        if (prefs.fontScale != appliedScale) {
            appliedScale = prefs.fontScale
            webView.scaleValue = appliedScale
            pushFontScale(appliedScale, 0f)
        }
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        val fresh = catalog.palette(
            prefs.resolvedSchemeId(newConfig),
            prefs.effectiveBrightness(newConfig),
        )
        val appearanceChanged =
            fresh.schemeId != palette.schemeId || fresh.brightness != palette.brightness
        palette = fresh
        applyUiTheme()
        if (appearanceChanged) pushAppearance()
        ViewCompat.requestApplyInsets(rootView)

        // System rotation / resize: remember where we were and let the renderer keep its
        // own anchor. After the WebView gets its new size, refresh the saved position.
        if (lastPosition != null) {
            pendingRotationPosition = lastPosition
        }
        if (rendered) {
            main.postDelayed({ capturePosition() }, 220)
        }
    }

    // ---- search ----

    private fun toggleSearch() {
        if (searchVisible) closeSearch() else openSearch()
    }

    private fun openSearch() {
        searchVisible = true
        searchPanel.visibility = View.VISIBLE
        searchInput.requestFocus()
        searchInput.selectAll()
        searchInput.post { showKeyboard(searchInput) }
    }

    private fun closeSearch() {
        val wasVisible = searchVisible
        searchVisible = false
        searchPanel.visibility = View.GONE
        hideKeyboard(searchInput)
        searchInput.clearFocus()
        searchInput.setText("")
        searchCounter.text = ""
        searchRunnable?.let { main.removeCallbacks(it) }
        searchRunnable = null
        if (wasVisible) {
            eval("window.ML && ML.closeSearch()")
        }
    }

    private fun scheduleSearch(query: String) {
        searchRunnable?.let { main.removeCallbacks(it) }
        val runnable = Runnable { performSearch(query) }
        searchRunnable = runnable
        main.postDelayed(runnable, 220)
    }

    private fun performSearch(query: String) {
        if (!rendered) {
            searchCounter.text = ""
            return
        }
        if (query.isBlank()) {
            eval("window.ML && ML.closeSearch()")
            searchCounter.text = ""
            return
        }
        evalJson("ML.search(" + JSONObject.quote(query) + ")") { updateSearchCounter(it) }
    }

    private fun findNext() {
        if (!rendered) return
        evalJson("ML.findNext()") { updateSearchCounter(it) }
    }

    private fun findPrev() {
        if (!rendered) return
        evalJson("ML.findPrev()") { updateSearchCounter(it) }
    }

    private fun updateSearchCounter(result: JSONObject?) {
        val total = result?.optInt("total", 0) ?: 0
        val index = result?.optInt("index", 0) ?: 0
        searchCounter.text = getString(R.string.search_counter, index, total)
    }

    private fun showKeyboard(view: View) {
        val imm = getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager ?: return
        imm.showSoftInput(view, InputMethodManager.SHOW_IMPLICIT)
    }

    private fun hideKeyboard(view: View) {
        val imm = getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager ?: return
        imm.hideSoftInputFromWindow(view.windowToken, 0)
    }

    // ---- toolbar overflow ----

    private fun showOverflowMenu() {
        val items = listOf(
            OverflowPopup.Item(getString(R.string.menu_rotate)) { rotateScreen() },
            OverflowPopup.Item(getString(R.string.menu_share)) { shareDocument() },
            OverflowPopup.Item(getString(R.string.menu_copy_all)) { copyAllMarkdown() },
            OverflowPopup.Item(getString(R.string.licenses_title)) {
                UiDialogs.showLicenses(this, palette)
            },
            OverflowPopup.Item(getString(R.string.menu_about)) {
                UiDialogs.showAbout(this, palette)
            },
        )
        OverflowPopup.show(this, toolbar, palette, items)
    }

    private fun rotateScreen() {
        val target = if (resources.configuration.orientation == Configuration.ORIENTATION_LANDSCAPE) {
            ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
        } else {
            ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE
        }
        if (!rendered) {
            requestedOrientation = target
            return
        }
        capturePosition { position ->
            pendingRotationPosition = position
            requestedOrientation = target
        }
    }

    // ---- ActionMode: copy / share selection ----

    override fun startActionMode(callback: ActionMode.Callback?, type: Int): ActionMode? {
        if (callback == null) return super.startActionMode(null, type)
        val wrapped =
            if (callback is SelectionActionModeCallback) callback else SelectionActionModeCallback(callback)
        return super.startActionMode(wrapped, type)
    }

    override fun startActionMode(callback: ActionMode.Callback?): ActionMode? {
        if (callback == null) return super.startActionMode(null)
        val wrapped =
            if (callback is SelectionActionModeCallback) callback else SelectionActionModeCallback(callback)
        return super.startActionMode(wrapped)
    }

    private inner class SelectionActionModeCallback(
        private val delegate: ActionMode.Callback,
    ) : ActionMode.Callback {

        override fun onCreateActionMode(mode: ActionMode, menu: Menu): Boolean {
            if (!delegate.onCreateActionMode(mode, menu)) return false
            addSelectionItems(menu)
            return true
        }

        override fun onPrepareActionMode(mode: ActionMode, menu: Menu): Boolean {
            val changed = delegate.onPrepareActionMode(mode, menu)
            addSelectionItems(menu)
            return changed
        }

        override fun onActionItemClicked(mode: ActionMode, item: MenuItem): Boolean =
            when (item.itemId) {
                MENU_COPY_MARKDOWN -> {
                    copySelectionMarkdown()
                    mode.finish()
                    true
                }
                MENU_SHARE_FRAGMENT -> {
                    shareSelectionMarkdown()
                    mode.finish()
                    true
                }
                else -> delegate.onActionItemClicked(mode, item)
            }

        override fun onDestroyActionMode(mode: ActionMode) {
            delegate.onDestroyActionMode(mode)
        }

        private fun addSelectionItems(menu: Menu) {
            if (menu.findItem(MENU_COPY_MARKDOWN) == null) {
                menu.add(Menu.NONE, MENU_COPY_MARKDOWN, 100, R.string.action_copy_markdown)
                    .setShowAsAction(MenuItem.SHOW_AS_ACTION_NEVER)
            }
            if (menu.findItem(MENU_SHARE_FRAGMENT) == null) {
                menu.add(Menu.NONE, MENU_SHARE_FRAGMENT, 101, R.string.action_share_fragment)
                    .setShowAsAction(MenuItem.SHOW_AS_ACTION_NEVER)
            }
        }
    }

    private fun copySelectionMarkdown() {
        withSelectionMarkdown { markdown ->
            when {
                markdown.isNullOrBlank() -> toast(R.string.toast_no_selection)
                markdown.length > TEXT_SHARE_LIMIT -> toast(R.string.text_too_large)
                copyToClipboard("Markdown", markdown) -> toast(R.string.toast_copied)
                else -> toast(R.string.text_too_large)
            }
        }
    }

    private fun shareSelectionMarkdown() {
        withSelectionMarkdown { markdown ->
            if (markdown.isNullOrBlank()) {
                toast(R.string.toast_no_selection)
                return@withSelectionMarkdown
            }
            if (markdown.length > TEXT_SHARE_LIMIT) {
                toast(R.string.text_too_large)
                return@withSelectionMarkdown
            }
            val send = Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                putExtra(Intent.EXTRA_TEXT, markdown)
            }
            try {
                startActivity(Intent.createChooser(send, getString(R.string.action_share_fragment)))
            } catch (e: RuntimeException) {
                toast(R.string.toast_open_failed)
            }
        }
    }

    private fun withSelectionMarkdown(callback: (String?) -> Unit) {
        if (!::webView.isInitialized) {
            callback(null)
            return
        }
        webView.evaluateJavascript("window.ML ? ML.getSelectionMarkdown() : ''") { value ->
            callback(decodeJsString(value))
        }
    }

    private fun decodeJsString(raw: String?): String? {
        if (raw.isNullOrBlank() || raw == "null") return null
        return try {
            JSONTokener(raw).nextValue() as? String
        } catch (e: JSONException) {
            null
        }
    }

    private fun copyAllMarkdown() {
        val text = prepared?.text ?: return
        when {
            text.length > TEXT_SHARE_LIMIT -> toast(R.string.text_too_large)
            copyToClipboard("Markdown", text) -> toast(R.string.toast_copied)
            else -> toast(R.string.text_too_large)
        }
    }

    private fun copyToClipboard(label: String, text: String): Boolean {
        if (text.length > TEXT_SHARE_LIMIT) return false
        val manager = getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager ?: return false
        return try {
            manager.setPrimaryClip(ClipData.newPlainText(label, text))
            true
        } catch (e: RuntimeException) {
            false
        }
    }

    // ---- sharing ----

    private fun shareDocument() {
        val doc = prepared ?: return
        val name = FileNames.sanitize(source?.displayName, "document.md", ".md")
        Thread {
            val target = File(File(cacheDir, "shared"), name)
            val ok = try {
                val dir = target.parentFile
                if (dir == null) {
                    false
                } else {
                    if (!dir.exists() && !dir.mkdirs()) false
                    doc.file.copyTo(target, overwrite = true)
                    true
                }
            } catch (e: IOException) {
                false
            }
            runOnUiThread {
                if (isFinishing || isDestroyed) return@runOnUiThread
                if (ok) shareFile(target, "text/markdown") else toast(R.string.toast_share_failed)
            }
        }.start()
    }

    private fun shareFile(file: File, mime: String) {
        if (isFinishing || isDestroyed) return
        // Opportunistic cleanup; the file being shared is explicitly preserved.
        Thread({ CacheCleaner.pruneShared(cacheDir, keep = file) }, "ml-cache-cleanup").start()
        val uri = try {
            FileProvider.getUriForFile(this, "$packageName.files", file)
        } catch (e: IllegalArgumentException) {
            toast(R.string.toast_share_failed)
            return
        }
        val send = Intent(Intent.ACTION_SEND).apply {
            type = mime
            putExtra(Intent.EXTRA_STREAM, uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            clipData = ClipData.newUri(contentResolver, file.name, uri)
        }
        try {
            startActivity(Intent.createChooser(send, getString(R.string.share_chooser_title)))
        } catch (e: ActivityNotFoundException) {
            toast(R.string.toast_open_failed)
        }
    }

    private fun openExternal(url: String) {
        val uri = runCatching { Uri.parse(url) }.getOrNull() ?: return
        val scheme = uri.scheme?.lowercase(Locale.ROOT) ?: return
        if (scheme != "http" && scheme != "https" && scheme != "mailto" && scheme != "tel") return
        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
        } catch (e: ActivityNotFoundException) {
            toast(R.string.toast_open_failed)
        }
    }

    // ---- font scale ----

    private fun onPinchScale(scale: Float, focusY: Float) {
        prefs.fontScale = scale
        appliedScale = scale
        pushFontScale(scale, focusY)
    }

    // ---- position ----

    private fun capturePosition(onResult: ((String?) -> Unit)? = null) {
        if (!rendered || !::webView.isInitialized) {
            onResult?.invoke(lastPosition)
            return
        }
        webView.evaluateJavascript("window.ML ? ML.getPosition() : null") { value ->
            val normalized = normalizePosition(value)
            if (normalized != null) lastPosition = normalized
            onResult?.invoke(lastPosition)
        }
    }

    private fun normalizePosition(value: String?): String? {
        val trimmed = value?.trim().orEmpty()
        if (trimmed.isEmpty() || trimmed == "null") return null
        return if (trimmed.startsWith("{")) trimmed else null
    }

    private fun restorePosition(position: String?) {
        if (position.isNullOrBlank() || !position.startsWith("{")) return
        if (!rendered) return
        eval("window.ML && ML.restorePosition($position)")
    }

    override fun onPause() {
        super.onPause()
        if (::webView.isInitialized) webView.onPause()
        if (rendered) {
            captureOnPause = true
            capturePosition()
        }
    }

    override fun onResume() {
        super.onResume()
        if (::webView.isInitialized) webView.onResume()
        syncAppearance()
        if (captureOnPause) {
            captureOnPause = false
            restorePosition(lastPosition)
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        lastPosition?.let { outState.putString(KEY_POSITION, it) }
    }

    override fun onDestroy() {
        main.removeCallbacksAndMessages(null)
        cancelTimeout()
        if (::webView.isInitialized) {
            webView.destroySafely()
        }
        super.onDestroy()
    }

    // ---- helpers ----

    private fun eval(script: String) {
        if (!::webView.isInitialized) return
        webView.evaluateJavascript(script, null)
    }

    private fun evalJson(expression: String, callback: (JSONObject?) -> Unit) {
        if (!::webView.isInitialized) {
            callback(null)
            return
        }
        val script = "(function(){try{return window.ML?$expression:null}catch(e){return null}})()"
        webView.evaluateJavascript(script) { value ->
            callback(parseJsonObject(value))
        }
    }

    private fun parseJsonObject(value: String?): JSONObject? {
        if (value.isNullOrBlank() || value == "null") return null
        return try {
            JSONObject(value)
        } catch (e: JSONException) {
            null
        }
    }

    private fun showLoading(text: String) {
        loadingText.text = text
        loadingView.animate().cancel()
        loadingView.alpha = 1f
        loadingView.visibility = View.VISIBLE
        errorView.visibility = View.GONE
    }

    private fun hideLoading() {
        if (!::loadingView.isInitialized || loadingView.visibility != View.VISIBLE) return
        loadingView.animate().cancel()
        loadingView.animate()
            .alpha(0f)
            .setDuration(120L)
            .withEndAction {
                if (loadingView.alpha == 0f) {
                    loadingView.visibility = View.GONE
                    loadingView.alpha = 1f
                }
            }
            .start()
    }

    private fun showError(message: String, showRemove: Boolean = false) {
        loadFailed = true
        cancelTimeout()
        hideLoading()
        renderHint.visibility = View.GONE
        errorTitle.text = getString(R.string.error_title)
        errorMessage.text = message
        errorRemove.visibility = if (showRemove) View.VISIBLE else View.GONE
        errorView.visibility = View.VISIBLE
    }

    private fun hideError() {
        errorView.visibility = View.GONE
        if (::errorRemove.isInitialized) {
            errorRemove.visibility = View.GONE
        }
    }

    private fun toast(resId: Int) {
        Toast.makeText(this, resId, Toast.LENGTH_LONG).show()
    }

    private fun fmt(value: Float): String {
        if (!value.isFinite()) return "1.000"
        return String.format(Locale.US, "%.3f", value)
    }

    companion object {
        private const val KEY_POSITION = "viewer.position"
        private const val RENDER_TIMEOUT_MS = 20_000L
        private const val TEXT_SHARE_LIMIT = 500 * 1024

        private const val MENU_COPY_MARKDOWN = 0x4D4C01
        private const val MENU_SHARE_FRAGMENT = 0x4D4C02

        fun intentFor(context: Context, uri: Uri, name: String? = null): Intent {
            val guessed = name?.let { MimeTypes.forName(it) }
                ?: MimeTypes.forName(uri.lastPathSegment)
                ?: "text/markdown"
            return Intent(context, ViewerActivity::class.java)
                .setAction(Intent.ACTION_VIEW)
                .setDataAndType(uri, guessed)
                .putExtra(DocumentSourceFactory.EXTRA_NAME, name)
        }
    }
}