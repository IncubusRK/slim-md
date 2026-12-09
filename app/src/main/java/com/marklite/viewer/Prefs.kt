package com.marklite.viewer

import android.content.Context
import android.content.res.Configuration

/**
 * User settings. Holds only the application context, never an Activity.
 *
 * Colour scheme and brightness are separate: [schemeId] is either a concrete id from
 * themes.json or an empty string meaning "not chosen yet" (then the catalog's
 * defaultLight/defaultDark is used, depending on the system's night mode).
 */
class Prefs private constructor(context: Context) {

    private val appContext = context.applicationContext
    private val sp = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    /** Empty string = the user never picked a scheme manually. */
    var schemeId: String
        get() = sp.getString(KEY_SCHEME, "").orEmpty().trim()
        set(value) {
            sp.edit().putString(KEY_SCHEME, value.trim()).apply()
        }

    val hasChosenScheme: Boolean
        get() = schemeId.isNotEmpty()

    /** [BRIGHTNESS_SYSTEM], [BRIGHTNESS_LIGHT] or [BRIGHTNESS_DARK]. */
    var brightnessMode: String
        get() = normalizeBrightness(sp.getString(KEY_BRIGHTNESS, BRIGHTNESS_SYSTEM))
        set(value) {
            sp.edit().putString(KEY_BRIGHTNESS, normalizeBrightness(value)).apply()
        }

    /** [FONT_SANS], [FONT_SERIF] or [FONT_MONO]. */
    var fontFamily: String
        get() = normalizeFont(sp.getString(KEY_FONT, FONT_SANS))
        set(value) {
            sp.edit().putString(KEY_FONT, normalizeFont(value)).apply()
        }

    /** Whether opened documents are added to the recents list. */
    var historyEnabled: Boolean
        get() = sp.getBoolean(KEY_HISTORY, true)
        set(value) {
            sp.edit().putBoolean(KEY_HISTORY, value).apply()
        }

    var fontScale: Float
        get() = sp.getFloat(KEY_FONT_SCALE, DEFAULT_FONT_SCALE)
            .coerceIn(MIN_FONT_SCALE, MAX_FONT_SCALE)
        set(value) {
            sp.edit().putFloat(KEY_FONT_SCALE, value.coerceIn(MIN_FONT_SCALE, MAX_FONT_SCALE)).apply()
        }

    /** 'light' or 'dark': explicit brightness, or the system's night mode. */
    fun effectiveBrightness(configuration: Configuration = appContext.resources.configuration): String =
        when (brightnessMode) {
            BRIGHTNESS_LIGHT -> THEME_LIGHT
            BRIGHTNESS_DARK -> THEME_DARK
            else -> if (isSystemDark(configuration)) THEME_DARK else THEME_LIGHT
        }

    /**
     * Concrete scheme id: the user's explicit choice if any, otherwise the catalog's
     * default for the current system night mode (never [brightnessMode]).
     */
    fun resolvedSchemeId(configuration: Configuration = appContext.resources.configuration): String {
        val catalog = ThemeCatalog.get(appContext)
        catalog.byId(schemeId)?.let { return it.id }
        return catalog.fallbackFor(effectiveBrightness(configuration)).id
    }

    fun resetAppearance() {
        sp.edit()
            .remove(KEY_SCHEME)
            .putString(KEY_BRIGHTNESS, BRIGHTNESS_SYSTEM)
            .putString(KEY_FONT, FONT_SANS)
            .putFloat(KEY_FONT_SCALE, DEFAULT_FONT_SCALE)
            .apply()
    }

    companion object {
        const val BRIGHTNESS_SYSTEM = "system"
        const val BRIGHTNESS_LIGHT = "light"
        const val BRIGHTNESS_DARK = "dark"

        const val THEME_LIGHT = "light"
        const val THEME_DARK = "dark"

        const val FONT_SANS = "sans"
        const val FONT_SERIF = "serif"
        const val FONT_MONO = "mono"

        const val MIN_FONT_SCALE = 0.7f
        const val MAX_FONT_SCALE = 2.2f
        const val DEFAULT_FONT_SCALE = 1.0f

        private const val PREFS_NAME = "marklite_prefs"
        private const val KEY_SCHEME = "scheme_id"
        private const val KEY_BRIGHTNESS = "brightness_mode"
        private const val KEY_FONT = "font_family"
        private const val KEY_FONT_SCALE = "font_scale"
        private const val KEY_HISTORY = "history_enabled"

        @Volatile
        private var instance: Prefs? = null

        fun get(context: Context): Prefs =
            instance ?: synchronized(this) {
                instance ?: Prefs(context.applicationContext).also { instance = it }
            }

        fun isSystemDark(configuration: Configuration): Boolean =
            configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES

        fun normalizeBrightness(value: String?): String = when (value) {
            BRIGHTNESS_LIGHT, BRIGHTNESS_DARK, BRIGHTNESS_SYSTEM -> value
            else -> BRIGHTNESS_SYSTEM
        }

        fun normalizeFont(value: String?): String = when (value) {
            FONT_SANS, FONT_SERIF, FONT_MONO -> value
            else -> FONT_SANS
        }
    }
}