package com.marklite.viewer

import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.res.ColorStateList
import android.graphics.drawable.ColorDrawable
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.widget.ImageView
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.widget.AppCompatButton
import androidx.appcompat.widget.Toolbar
import androidx.recyclerview.widget.DividerItemDecoration
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import java.io.File

class MainActivity : AppCompatActivity() {

    private lateinit var prefs: Prefs
    private lateinit var catalog: ThemeCatalog
    private lateinit var recents: RecentsStore
    private lateinit var palette: Palette

    private lateinit var rootView: View
    private lateinit var toolbar: Toolbar
    private lateinit var recycler: RecyclerView
    private lateinit var emptyView: View
    private lateinit var emptyIcon: ImageView
    private lateinit var emptyTitle: TextView
    private lateinit var emptyText: TextView
    private lateinit var openButton: AppCompatButton
    private lateinit var emptyOpenButton: AppCompatButton

    private lateinit var adapter: RecentsAdapter
    private lateinit var dividerDecoration: DividerItemDecoration

    private val openDocument = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) openPicked(uri)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        prefs = Prefs.get(this)
        catalog = ThemeCatalog.get(this)
        recents = RecentsStore(this)
        palette = currentPalette()

        super.onCreate(savedInstanceState)
        UiKit.edgeToEdge(this)
        window.setBackgroundDrawable(ColorDrawable(palette.bg))
        window.decorView.setBackgroundColor(palette.bg)
        setContentView(R.layout.activity_main)

        rootView = findViewById(R.id.root)
        toolbar = findViewById(R.id.toolbar)
        recycler = findViewById(R.id.recent_list)
        emptyView = findViewById(R.id.empty_view)
        emptyIcon = findViewById(R.id.empty_icon)
        emptyTitle = findViewById(R.id.empty_title)
        emptyText = findViewById(R.id.empty_text)
        openButton = findViewById(R.id.open_button)
        emptyOpenButton = findViewById(R.id.empty_open_button)

        UiKit.setToolbarTitle(toolbar, getString(R.string.app_name))
        toolbar.inflateMenu(R.menu.menu_main)
        toolbar.setOnMenuItemClickListener { item ->
            when (item.itemId) {
                R.id.action_settings -> {
                    startActivity(Intent(this, SettingsActivity::class.java))
                    true
                }
                R.id.action_more -> {
                    showMainOverflow()
                    true
                }
                else -> false
            }
        }

        adapter = RecentsAdapter(::openRecent, ::confirmRemoveRecent)
        recycler.layoutManager = LinearLayoutManager(this)
        dividerDecoration = DividerItemDecoration(this, DividerItemDecoration.VERTICAL)
        dividerDecoration.setDrawable(UiKit.hairlineDivider(this, palette))
        recycler.addItemDecoration(dividerDecoration)
        recycler.adapter = adapter

        openButton.setOnClickListener { pickDocument() }
        emptyOpenButton.setOnClickListener { pickDocument() }

        UiKit.applySystemBarInsets(rootView)
        applyPalette()

        if (savedInstanceState == null) {
            handleDocumentIntent(intent)
        }
        // Do not re-open the document if this Activity is recreated.
        setIntent(Intent(this, MainActivity::class.java))
    }

    override fun onResume() {
        super.onResume()
        val fresh = currentPalette()
        if (fresh != palette) {
            palette = fresh
            applyPalette()
        }
        refreshRecents()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(Intent(this, MainActivity::class.java))
        handleDocumentIntent(intent)
    }

    private fun currentPalette(): Palette = catalog.palette(
        prefs.resolvedSchemeId(resources.configuration),
        prefs.effectiveBrightness(resources.configuration),
    )

    private fun applyPalette() {
        UiKit.applyBars(this, palette)
        window.decorView.setBackgroundColor(palette.bg)
        rootView.setBackgroundColor(palette.bg)
        UiKit.styleToolbar(toolbar, palette, withBack = false)
        UiKit.tintMenu(toolbar, palette)

        emptyIcon.imageTintList = null
        emptyTitle.setTextColor(palette.fg)
        emptyText.setTextColor(palette.muted)

        openButton.background = UiKit.primaryButtonBackground(this, palette)
        openButton.setTextColor(palette.onAccent)
        openButton.compoundDrawableTintList = ColorStateList.valueOf(palette.onAccent)
        emptyOpenButton.background = UiKit.primaryButtonBackground(this, palette)
        emptyOpenButton.setTextColor(palette.onAccent)
        emptyOpenButton.compoundDrawableTintList = ColorStateList.valueOf(palette.onAccent)

        dividerDecoration.setDrawable(UiKit.hairlineDivider(this, palette))
        adapter.palette = palette
        clampActionButtonWidths()
    }

    /**
     * A pill that never grows past the available width (screen minus the 16dp margins),
     * so its rounded right edge can never be clipped.
     */
    private fun clampActionButtonWidths() {
        rootView.post {
            val contentWidth = (rootView.width - rootView.paddingLeft - rootView.paddingRight)
                .coerceAtLeast(0)
            openButton.maxWidth = (contentWidth - UiKit.dp(this, 32f))
                .coerceAtLeast(UiKit.dp(this, 120f))
            emptyOpenButton.maxWidth = (contentWidth - UiKit.dp(this, 96f))
                .coerceAtLeast(UiKit.dp(this, 120f))
        }
    }

    private fun refreshRecents() {
        if (!::recents.isInitialized) return
        val historyEnabled = prefs.historyEnabled
        val all = recents.items()
        val items = if (historyEnabled) all else emptyList()
        adapter.submit(items)
        val empty = items.isEmpty()
        emptyView.visibility = if (empty) View.VISIBLE else View.GONE
        recycler.visibility = if (empty) View.GONE else View.VISIBLE
        openButton.visibility = if (empty) View.GONE else View.VISIBLE
        if (empty) {
            emptyTitle.setText(if (historyEnabled) R.string.recents_empty_title else R.string.empty_history_title)
            emptyText.setText(if (historyEnabled) R.string.recents_empty_text else R.string.empty_history_text)
        }
    }

    private fun showMainOverflow() {
        val hasRecents = recents.items().isNotEmpty()
        OverflowPopup.show(
            activity = this,
            anchor = toolbar,
            palette = palette,
            items = listOf(
                OverflowPopup.Item(
                    label = getString(R.string.menu_clear_recents),
                    iconRes = R.drawable.ic_ml_delete,
                    enabled = hasRecents,
                ) { confirmClearRecents() },
                OverflowPopup.Item(
                    label = getString(R.string.menu_about),
                    iconRes = R.drawable.ic_ml_info,
                ) { UiDialogs.showAbout(this, palette) },
            ),
        )
    }

    private fun confirmClearRecents() {
        UiDialogs.showMessage(
            activity = this,
            palette = palette,
            title = getString(R.string.clear_recents_title),
            message = getString(R.string.clear_recents_message),
            positiveLabel = getString(R.string.clear),
            negativeLabel = getString(R.string.cancel),
            onPositive = {
                recents.clear()
                refreshRecents()
            },
        )
    }

    private fun handleDocumentIntent(intent: Intent?) {
        val docIntent = intent ?: return
        val hasDocument = docIntent.data != null ||
            docIntent.hasExtra(Intent.EXTRA_STREAM) ||
            docIntent.hasExtra(DocumentSourceFactory.EXTRA_URI) ||
            (docIntent.action == Intent.ACTION_SEND &&
                !docIntent.getCharSequenceExtra(Intent.EXTRA_TEXT).isNullOrBlank())
        if (!hasDocument) return

        // Do not touch the document on the UI thread: ViewerActivity shows its own
        // progress overlay and reads/prepares the file on a worker thread.
        val forward = Intent(docIntent).setClass(this, ViewerActivity::class.java)
        try {
            startActivity(forward)
        } catch (e: SecurityException) {
            showUnavailableMessage()
        } catch (e: ActivityNotFoundException) {
            showUnavailableMessage()
        } catch (e: IllegalArgumentException) {
            showUnavailableMessage()
        }
    }

    private fun showUnavailableMessage() {
        UiDialogs.showMessage(
            activity = this,
            palette = palette,
            title = getString(R.string.file_unavailable_title),
            message = getString(R.string.file_unavailable_message),
            positiveLabel = getString(R.string.dialog_ok),
        )
    }

    private fun pickDocument() {
        openDocument.launch(
            arrayOf(
                "text/markdown",
                "text/x-markdown",
                "text/plain",
                "application/octet-stream",
            )
        )
    }

    private fun openPicked(uri: Uri) {
        UriPermissions.persistRead(this, uri)
        startActivity(ViewerActivity.intentFor(this, uri))
    }

    private fun openRecent(recent: RecentsStore.Recent) {
        val uri = runCatching { Uri.parse(recent.uri) }.getOrNull()
        if (uri == null) {
            showUnavailableRecent(recent)
            return
        }
        if (!canRead(uri)) {
            showUnavailableRecent(recent)
            return
        }
        try {
            startActivity(ViewerActivity.intentFor(this, uri, recent.name))
        } catch (e: SecurityException) {
            showUnavailableRecent(recent)
        } catch (e: ActivityNotFoundException) {
            showUnavailableRecent(recent)
        } catch (e: IllegalArgumentException) {
            showUnavailableRecent(recent)
        }
    }

    /** Cheap availability check performed on tap only (never for the whole list). */
    private fun canRead(uri: Uri): Boolean = try {
        if (uri.scheme == "file") {
            val path = uri.path
            path != null && File(path).isFile
        } else {
            contentResolver.openInputStream(uri)?.use { true } ?: false
        }
    } catch (e: Exception) {
        false
    }

    private fun showUnavailableRecent(recent: RecentsStore.Recent) {
        UiDialogs.showMessage(
            activity = this,
            palette = palette,
            title = getString(R.string.file_unavailable_title),
            message = getString(R.string.file_unavailable_message),
            positiveLabel = getString(R.string.choose_file),
            negativeLabel = getString(R.string.remove_from_list),
            onPositive = { pickDocument() },
            onNegative = {
                recents.remove(recent.uri)
                val uri = runCatching { Uri.parse(recent.uri) }.getOrNull()
                if (uri != null && uri.scheme == "content") {
                    UriPermissions.releaseRead(this, uri)
                }
                refreshRecents()
            },
        )
    }

    private fun confirmRemoveRecent(recent: RecentsStore.Recent) {
        UiDialogs.showRemoveRecent(this, palette, recent.name) {
            recents.remove(recent.uri)
            val uri = runCatching { Uri.parse(recent.uri) }.getOrNull()
            if (uri != null && uri.scheme == "content") {
                UriPermissions.releaseRead(this, uri)
            }
            refreshRecents()
        }
    }

    private fun toast(message: CharSequence) {
        Toast.makeText(this, message, Toast.LENGTH_LONG).show()
    }
}