package com.marklite.viewer

import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.graphics.Typeface
import android.os.Bundle
import android.view.View
import android.widget.RadioGroup
import android.widget.SeekBar
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.widget.AppCompatButton
import androidx.appcompat.widget.AppCompatCheckBox
import androidx.appcompat.widget.AppCompatRadioButton
import androidx.appcompat.widget.Toolbar
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import kotlin.math.roundToInt

class SettingsActivity : AppCompatActivity() {

    private lateinit var prefs: Prefs
    private lateinit var catalog: ThemeCatalog
    private lateinit var recents: RecentsStore
    private lateinit var palette: Palette

    private lateinit var rootView: View
    private lateinit var toolbar: Toolbar
    private lateinit var schemeList: RecyclerView
    private lateinit var schemeAdapter: SchemeAdapter
    private lateinit var brightnessGroup: RadioGroup
    private lateinit var sizeSeek: SeekBar
    private lateinit var sizeValue: TextView
    private lateinit var resetButton: AppCompatButton

    private lateinit var sectionAppearance: TextView
    private lateinit var sectionText: TextView
    private lateinit var labelScheme: TextView
    private lateinit var labelBrightness: TextView
    private lateinit var labelFont: TextView
    private lateinit var labelSize: TextView
    private lateinit var sectionRecent: TextView
    private lateinit var historyCheckbox: AppCompatCheckBox
    private lateinit var historyHint: TextView

    private lateinit var brightnessRadios: List<AppCompatRadioButton>
    private lateinit var fontRadios: List<AppCompatRadioButton>
    private lateinit var fontPreviews: List<TextView>

    private var binding = true

    override fun onCreate(savedInstanceState: Bundle?) {
        prefs = Prefs.get(this)
        catalog = ThemeCatalog.get(this)
        recents = RecentsStore(this)
        palette = currentPalette()

        super.onCreate(savedInstanceState)
        UiKit.edgeToEdge(this)
        window.setBackgroundDrawable(ColorDrawable(palette.bg))
        window.decorView.setBackgroundColor(palette.bg)
        setContentView(R.layout.activity_settings)

        rootView = findViewById(R.id.root)
        toolbar = findViewById(R.id.toolbar)
        schemeList = findViewById(R.id.scheme_list)
        brightnessGroup = findViewById(R.id.brightness_group)
        sizeSeek = findViewById(R.id.size_seek)
        sizeValue = findViewById(R.id.size_value)
        resetButton = findViewById(R.id.reset_button)

        sectionAppearance = findViewById(R.id.section_appearance)
        sectionText = findViewById(R.id.section_text)
        labelScheme = findViewById(R.id.label_scheme)
        labelBrightness = findViewById(R.id.label_brightness)
        labelFont = findViewById(R.id.label_font)
        labelSize = findViewById(R.id.label_size)
        sectionRecent = findViewById(R.id.section_recent)
        historyCheckbox = findViewById(R.id.history_checkbox)
        historyHint = findViewById(R.id.history_hint)

        brightnessRadios = listOf(
            findViewById(R.id.brightness_system),
            findViewById(R.id.brightness_light),
            findViewById(R.id.brightness_dark),
        )
        fontRadios = listOf(
            findViewById(R.id.font_sans),
            findViewById(R.id.font_serif),
            findViewById(R.id.font_mono),
        )
        fontPreviews = listOf(
            findViewById(R.id.font_sans_preview),
            findViewById(R.id.font_serif_preview),
            findViewById(R.id.font_mono_preview),
        )

        setupToolbar()
        setupSchemeList()
        setupBrightness()
        setupFonts()
        setupSize()
        setupHistory()
        setupReset()

        UiKit.applySystemBarInsets(rootView)
        applyPalette()
        syncControls()
        syncHistory()
        binding = false
    }

    private fun setupToolbar() {
        UiKit.setToolbarTitle(toolbar, getString(R.string.settings_title))
        toolbar.navigationContentDescription = getString(R.string.action_back)
        toolbar.setNavigationOnClickListener { finish() }
    }

    private fun setupSchemeList() {
        schemeAdapter = SchemeAdapter(this, catalog.schemes) { scheme ->
            prefs.schemeId = scheme.id
            refreshAfterAppearanceChange()
        }
        schemeList.layoutManager = LinearLayoutManager(this)
        schemeList.adapter = schemeAdapter
        schemeList.itemAnimator = null
        schemeList.setHasFixedSize(false)
    }

    private fun setupBrightness() {
        brightnessGroup.setOnCheckedChangeListener { _, checkedId ->
            if (binding) return@setOnCheckedChangeListener
            prefs.brightnessMode = when (checkedId) {
                R.id.brightness_light -> Prefs.BRIGHTNESS_LIGHT
                R.id.brightness_dark -> Prefs.BRIGHTNESS_DARK
                else -> Prefs.BRIGHTNESS_SYSTEM
            }
            refreshAfterAppearanceChange()
        }
    }

    private fun setupFonts() {
        // The radio buttons live inside per-option rows, so a RadioGroup cannot manage
        // them. Enforce exclusivity explicitly: checking one clears the other two.
        fontRadios.forEach { radio ->
            radio.setOnCheckedChangeListener { button, checked ->
                if (binding || !checked) return@setOnCheckedChangeListener
                val wasBinding = binding
                binding = true
                fontRadios.forEach { other ->
                    if (other !== button) other.isChecked = false
                }
                binding = wasBinding
                prefs.fontFamily = fontFamilyForId(button.id)
                updateFontSelection()
            }
        }
        fontPreviews.forEachIndexed { index, preview ->
            preview.setOnClickListener {
                val radio = fontRadios[index]
                if (!radio.isChecked) radio.isChecked = true
            }
        }
    }

    private fun fontFamilyForId(id: Int): String = when (id) {
        R.id.font_serif -> Prefs.FONT_SERIF
        R.id.font_mono -> Prefs.FONT_MONO
        else -> Prefs.FONT_SANS
    }

    private fun fontIdForFamily(family: String): Int = when (family) {
        Prefs.FONT_SERIF -> R.id.font_serif
        Prefs.FONT_MONO -> R.id.font_mono
        else -> R.id.font_sans
    }

    /** Exactly one font radio is checked; the selected row is highlighted. */
    private fun updateFontSelection() {
        val selected = prefs.fontFamily
        val wasBinding = binding
        binding = true
        fontRadios.forEach { radio ->
            val isSelected = fontFamilyForId(radio.id) == selected
            radio.isChecked = isSelected
            radio.setTextColor(if (isSelected) palette.accent else palette.fg)
        }
        binding = wasBinding
        fontPreviews.forEachIndexed { index, preview ->
            val isSelected = fontIdForFamily(selected) == fontRadios[index].id
            preview.setTextColor(if (isSelected) palette.fg else palette.muted)
            preview.alpha = if (isSelected) 1f else 0.72f
        }
    }

    private fun setupSize() {
        // Set the range explicitly: relying on XML min/max has bitten us on device.
        sizeSeek.max = MAX_PERCENT
        sizeSeek.min = MIN_PERCENT
        sizeSeek.setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
            override fun onProgressChanged(seekBar: SeekBar?, progress: Int, fromUser: Boolean) {
                if (!fromUser) return
                val percent = progress.coerceIn(MIN_PERCENT, MAX_PERCENT)
                prefs.fontScale = percent / 100f
                sizeValue.text = getString(R.string.text_size_percent, percent)
            }

            override fun onStartTrackingTouch(seekBar: SeekBar?) = Unit
            override fun onStopTrackingTouch(seekBar: SeekBar?) = Unit
        })
    }

    private fun setupHistory() {
        historyCheckbox.setOnCheckedChangeListener { _, checked ->
            if (binding) return@setOnCheckedChangeListener
            if (checked) {
                prefs.historyEnabled = true
                syncHistory()
            } else {
                UiDialogs.showMessage(
                    activity = this,
                    palette = palette,
                    title = getString(R.string.history_disable_title),
                    message = getString(R.string.history_disable_message),
                    positiveLabel = getString(R.string.history_disable_confirm),
                    negativeLabel = getString(R.string.cancel),
                    onPositive = {
                        prefs.historyEnabled = false
                        recents.clear()
                        syncHistory()
                    },
                    onDismiss = { syncHistory() },
                )
            }
        }
    }

    private fun syncHistory() {
        val wasBinding = binding
        binding = true
        historyCheckbox.isChecked = prefs.historyEnabled
        binding = wasBinding
    }

    private fun setupReset() {
        resetButton.setOnClickListener {
            UiDialogs.showMessage(
                activity = this,
                palette = palette,
                title = getString(R.string.reset_confirm_title),
                message = getString(R.string.reset_confirm_message),
                positiveLabel = getString(R.string.reset),
                negativeLabel = getString(R.string.cancel),
                onPositive = {
                    prefs.resetAppearance()
                    refreshAfterAppearanceChange()
                },
            )
        }
    }

    override fun onResume() {
        super.onResume()
        val fresh = currentPalette()
        if (fresh != palette) {
            palette = fresh
            applyPalette()
        }
        // Pinch in the viewer (or any external change) must be reflected here.
        syncControls()
        syncHistory()
    }

    private fun currentPalette(): Palette = catalog.palette(
        prefs.resolvedSchemeId(resources.configuration),
        prefs.effectiveBrightness(resources.configuration),
    )

    private fun refreshAfterAppearanceChange() {
        palette = currentPalette()
        applyPalette()
        syncControls()
    }

    private fun applyPalette() {
        UiKit.applyBars(this, palette)
        window.decorView.setBackgroundColor(palette.bg)
        rootView.setBackgroundColor(palette.bg)
        UiKit.styleToolbar(toolbar, palette, withBack = true)

        sectionAppearance.setTextColor(palette.muted)
        sectionText.setTextColor(palette.muted)
        labelScheme.setTextColor(palette.fg)
        labelBrightness.setTextColor(palette.fg)
        labelFont.setTextColor(palette.fg)
        labelSize.setTextColor(palette.fg)
        sectionRecent.setTextColor(palette.muted)

        val radioTint = ColorStateList.valueOf(palette.accent)
        brightnessRadios.forEach {
            it.setTextColor(palette.fg)
            it.buttonTintList = radioTint
        }
        fontRadios.forEach {
            it.buttonTintList = radioTint
        }
        fontPreviews[0].typeface = Typeface.SANS_SERIF
        fontPreviews[1].typeface = Typeface.SERIF
        fontPreviews[2].typeface = Typeface.MONOSPACE
        updateFontSelection()

        historyCheckbox.setTextColor(palette.fg)
        historyCheckbox.buttonTintList = radioTint
        historyHint.setTextColor(palette.muted)

        sizeSeek.progressTintList = radioTint
        sizeSeek.thumbTintList = radioTint
        sizeSeek.progressBackgroundTintList = ColorStateList.valueOf(palette.border)
        sizeValue.setTextColor(palette.muted)

        resetButton.backgroundTintList = null
        resetButton.background = UiKit.roundedBackground(
            this,
            Color.TRANSPARENT,
            24f,
            1f,
            withAlpha(palette.border, 0xDD),
        )
        resetButton.setTextColor(palette.accent)

        schemeAdapter.update(palette, prefs.resolvedSchemeId(resources.configuration))
    }

    private fun syncControls() {
        binding = true
        val brightnessId = when (prefs.brightnessMode) {
            Prefs.BRIGHTNESS_LIGHT -> R.id.brightness_light
            Prefs.BRIGHTNESS_DARK -> R.id.brightness_dark
            else -> R.id.brightness_system
        }
        brightnessGroup.check(brightnessId)

        updateFontSelection()

        val percent = (prefs.fontScale * 100).roundToInt().coerceIn(MIN_PERCENT, MAX_PERCENT)
        sizeSeek.progress = percent
        sizeValue.text = getString(R.string.text_size_percent, percent)
        binding = false
    }

    companion object {
        private const val MIN_PERCENT = 70
        private const val MAX_PERCENT = 220
    }
}