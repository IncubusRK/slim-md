package com.slimmd.viewer

import android.content.Context
import android.graphics.Color
import androidx.core.graphics.ColorUtils
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.util.Locale

/** One light/dark variant of a color scheme, as stored in assets/viewer/themes.json. */
data class SchemeColors(
    val bg: Int,
    val surface: Int,
    val fg: Int,
    val muted: Int,
    val accent: Int,
    val border: Int,
    val codeBg: Int,
    val tableHead: Int,
    val tableAlt: Int,
    val quote: Int,
    val mark: Int,
    val shadow: Int,
)

data class ColorScheme(
    val id: String,
    val nameEn: String,
    val nameRu: String,
    val light: SchemeColors,
    val dark: SchemeColors,
) {
    fun colors(brightness: String): SchemeColors =
        if (brightness == Prefs.THEME_DARK) dark else light

    fun displayName(languageTag: String): String {
        val ru = languageTag.startsWith("ru", ignoreCase = true)
        return if (ru && nameRu.isNotBlank()) nameRu else nameEn.ifBlank { id }
    }
}

/** Effective palette for the chrome (toolbar, background, bars, dialogs). */
data class Palette(
    val schemeId: String,
    val brightness: String,
    val colors: SchemeColors,
) {
    val bg: Int get() = colors.bg
    val surface: Int get() = colors.surface
    val fg: Int get() = colors.fg
    val muted: Int get() = colors.muted
    val accent: Int get() = colors.accent
    val border: Int get() = colors.border
    val tableHead: Int get() = colors.tableHead

    val isLight: Boolean = ColorUtils.calculateLuminance(colors.bg) > 0.5
    val onAccent: Int = bestAccentText(colors)
    val onSurface: Int = contrastOn(colors.surface)
    val ripple: Int = withAlpha(colors.fg, 0x1E)
}

/** Picks whichever of the variant's text/background colours contrasts most with the accent. */
fun bestAccentText(colors: SchemeColors): Int {
    val fgContrast = ColorUtils.calculateContrast(colors.fg, colors.accent)
    val bgContrast = ColorUtils.calculateContrast(colors.bg, colors.accent)
    return if (bgContrast > fgContrast) colors.bg else colors.fg
}

fun withAlpha(color: Int, alpha: Int): Int = ColorUtils.setAlphaComponent(color, alpha)

fun contrastOn(color: Int): Int =
    if (ColorUtils.calculateLuminance(color) > 0.45) 0xFF11161A.toInt() else Color.WHITE

/**
 * Reads the shared theme catalog (assets/viewer/themes.json). The file is owned by the
 * orchestrator; this class only parses it and never writes to it.
 */
class ThemeCatalog private constructor(
    val schemes: List<ColorScheme>,
    val defaultId: String,
    val defaultLightId: String,
    val defaultDarkId: String,
) {

    fun byId(id: String?): ColorScheme? = schemes.firstOrNull { it.id == id }

    fun fallbackFor(brightness: String): ColorScheme =
        byId(if (brightness == Prefs.THEME_DARK) defaultDarkId else defaultLightId)
            ?: schemes.first()

    fun resolve(id: String?, brightness: String): ColorScheme = byId(id) ?: fallbackFor(brightness)

    fun palette(id: String?, brightness: String): Palette {
        val scheme = resolve(id, brightness)
        val variant = if (brightness == Prefs.THEME_DARK) Prefs.THEME_DARK else Prefs.THEME_LIGHT
        return Palette(scheme.id, variant, scheme.colors(variant))
    }

    fun displayName(scheme: ColorScheme, languageTag: String): String =
        scheme.displayName(languageTag)

    companion object {
        private const val ASSET_NAME = "viewer/themes.json"

        @Volatile
        private var cached: ThemeCatalog? = null

        fun get(context: Context): ThemeCatalog =
            cached ?: synchronized(this) {
                cached ?: load(context.applicationContext).also { cached = it }
            }

        private fun load(context: Context): ThemeCatalog {
            val raw = try {
                context.assets.open(ASSET_NAME).bufferedReader(Charsets.UTF_8).use { it.readText() }
            } catch (e: IOException) {
                return fallbackCatalog()
            }
            return try {
                parse(raw)
            } catch (e: Exception) {
                fallbackCatalog()
            }
        }

        private fun parse(raw: String): ThemeCatalog {
            val root = JSONObject(raw)
            val array = root.optJSONArray("themes") ?: JSONArray()
            val schemes = ArrayList<ColorScheme>(array.length())
            for (i in 0 until array.length()) {
                val item = array.optJSONObject(i) ?: continue
                val id = item.optString("id").trim()
                if (id.isEmpty()) continue
                val names = item.optJSONObject("name")
                val light = parseColors(item.optJSONObject("light")) ?: fallbackLight()
                val dark = parseColors(item.optJSONObject("dark")) ?: fallbackDark()
                schemes.add(
                    ColorScheme(
                        id = id,
                        nameEn = names?.optString("en").orEmpty(),
                        nameRu = names?.optString("ru").orEmpty(),
                        light = light,
                        dark = dark,
                    )
                )
            }
            if (schemes.isEmpty()) return fallbackCatalog()

            fun validId(candidate: String?): String? =
                schemes.firstOrNull { it.id == candidate }?.id

            val default = validId(root.optString("default")) ?: schemes.first().id
            val defaultLight = validId(root.optString("defaultLight")) ?: default
            val defaultDark = validId(root.optString("defaultDark")) ?: default
            return ThemeCatalog(schemes, default, defaultLight, defaultDark)
        }

        private fun parseColors(obj: JSONObject?): SchemeColors? {
            if (obj == null) return null
            val base = fallbackLight()
            return SchemeColors(
                bg = parseColor(obj.optString("bg"), base.bg),
                surface = parseColor(obj.optString("surface"), base.surface),
                fg = parseColor(obj.optString("fg"), base.fg),
                muted = parseColor(obj.optString("muted"), base.muted),
                accent = parseColor(obj.optString("accent"), base.accent),
                border = parseColor(obj.optString("border"), base.border),
                codeBg = parseColor(obj.optString("codeBg"), base.codeBg),
                tableHead = parseColor(obj.optString("tableHead"), base.tableHead),
                tableAlt = parseColor(obj.optString("tableAlt"), base.tableAlt),
                quote = parseColor(obj.optString("quote"), base.quote),
                mark = parseColor(obj.optString("mark"), base.mark),
                shadow = parseColor(obj.optString("shadow"), base.shadow),
            )
        }

        /** Parses "#RRGGBB" (opaque) and "#RRGGBBAA" (as used for shadow). */
        private fun parseColor(value: String?, fallback: Int): Int {
            if (value.isNullOrBlank()) return fallback
            val s = value.trim().removePrefix("#")
            return try {
                when (s.length) {
                    6 -> (0xFF000000L or s.toLong(16)).toInt()
                    8 -> {
                        val rgb = s.substring(0, 6).toLong(16)
                        val alpha = s.substring(6, 8).toLong(16)
                        ((alpha shl 24) or rgb).toInt()
                    }
                    else -> fallback
                }
            } catch (e: NumberFormatException) {
                fallback
            }
        }

        private fun fallbackCatalog(): ThemeCatalog {
            val paper = ColorScheme(
                id = "paper",
                nameEn = "Paper",
                nameRu = "Бумага",
                light = fallbackLight(),
                dark = fallbackDark(),
            )
            val slate = ColorScheme(
                id = "slate",
                nameEn = "Slate",
                nameRu = "Грифель",
                light = fallbackLight(),
                dark = fallbackDark(),
            )
            return ThemeCatalog(listOf(paper, slate), "paper", "paper", "slate")
        }

        private fun fallbackLight(): SchemeColors = SchemeColors(
            bg = 0xFFFFFFFF.toInt(),
            surface = 0xFFF2F5F8.toInt(), // RRGGBBAA parser not used here
            fg = 0xFF1B1F23.toInt(),
            muted = 0xFF5B6573.toInt(),
            accent = 0xFF2F6FEB.toInt(),
            border = 0xFFE1E5EA.toInt(),
            codeBg = 0xFFF0F3F6.toInt(),
            tableHead = 0xFFF0F3F6.toInt(),
            tableAlt = 0xFFF8F9FB.toInt(),
            quote = 0xFFD0D7DE.toInt(),
            mark = 0xFFE3D4B8.toInt(),
            shadow = 0x1F000000,
        )

        private fun fallbackDark(): SchemeColors = SchemeColors(
            bg = 0xFF121212.toInt(),
            surface = 0xFF1E1E1E.toInt(),
            fg = 0xFFE6E6E6.toInt(),
            muted = 0xFF9AA4B2.toInt(),
            accent = 0xFF6EA8FF.toInt(),
            border = 0xFF2A2E33.toInt(),
            codeBg = 0xFF1B1B1B.toInt(),
            tableHead = 0xFF22262A.toInt(),
            tableAlt = 0xFF1A1D20.toInt(),
            quote = 0xFF3A4048.toInt(),
            mark = 0xFF4D4224.toInt(),
            shadow = 0x66000000,
        )

        fun freshForTests(context: Context): ThemeCatalog = load(context.applicationContext)

        /** Locale-aware display name helper used by adapters. */
        fun localizedName(context: Context, scheme: ColorScheme): String {
            val tag = Locale.getDefault().language
            return scheme.displayName(tag)
        }
    }
}