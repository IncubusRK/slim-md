package com.marklite.viewer

import android.app.Activity
import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.text.TextUtils
import android.view.Menu
import android.view.View
import android.widget.ImageView
import android.widget.TextView
import androidx.appcompat.content.res.AppCompatResources
import androidx.appcompat.widget.Toolbar
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import kotlin.math.roundToInt

/**
 * Palette-driven painting helpers. All chrome colours come from the active
 * [Palette] (i.e. from assets/viewer/themes.json), never from static resources,
 * because the user can switch schemes without recreating Activities.
 */
object UiKit {

    fun dp(context: Context, value: Float): Int =
        (context.resources.displayMetrics.density * value).roundToInt()

    fun edgeToEdge(activity: Activity) {
        WindowCompat.setDecorFitsSystemWindows(activity.window, false)
    }

    fun applyBars(activity: Activity, palette: Palette) {
        val window = activity.window
        window.statusBarColor = Color.TRANSPARENT
        window.navigationBarColor = Color.TRANSPARENT
        window.isNavigationBarContrastEnforced = false
        window.decorView.setBackgroundColor(palette.bg)
        WindowInsetsControllerCompat(window, window.decorView).apply {
            isAppearanceLightStatusBars = palette.isLight
            isAppearanceLightNavigationBars = palette.isLight
        }
    }

    fun applySystemBarInsets(root: View) {
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
            )
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }
        ViewCompat.requestApplyInsets(root)
    }

    fun roundedBackground(
        context: Context,
        fill: Int,
        radiusDp: Float,
        strokeWidthDp: Float = 0f,
        strokeColor: Int = Color.TRANSPARENT,
    ): GradientDrawable = GradientDrawable().apply {
        shape = GradientDrawable.RECTANGLE
        cornerRadius = dp(context, radiusDp).toFloat()
        setColor(fill)
        if (strokeWidthDp > 0f) {
            setStroke(dp(context, strokeWidthDp), strokeColor)
        }
    }

    fun oval(context: Context, fill: Int, strokeColor: Int = Color.TRANSPARENT, strokeWidthDp: Float = 0f): GradientDrawable =
        GradientDrawable().apply {
            shape = GradientDrawable.OVAL
            setColor(fill)
            if (strokeWidthDp > 0f) {
                setStroke(dp(context, strokeWidthDp), strokeColor)
            }
        }

    fun ripple(color: Int, content: Drawable? = null): RippleDrawable =
        RippleDrawable(ColorStateList.valueOf(color), content, null)

    fun primaryButtonBackground(context: Context, palette: Palette): Drawable =
        ripple(withAlpha(palette.onAccent, 0x38), roundedBackground(context, palette.accent, 24f))

    fun hairlineDivider(context: Context, palette: Palette): Drawable =
        GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            setColor(palette.border)
            setSize(1, dp(context, 1f).coerceAtLeast(1))
        }

    fun dialogBackground(context: Context, palette: Palette): Drawable =
        roundedBackground(context, palette.surface, 20f, 1f, withAlpha(palette.border, 0xCC))

    fun tintedIcon(context: Context, resId: Int, color: Int): Drawable? =
        AppCompatResources.getDrawable(context, resId)?.mutate()?.apply { setTint(color) }

    fun tintImage(view: ImageView, color: Int) {
        view.imageTintList = ColorStateList.valueOf(color)
    }

    fun styleToolbar(toolbar: Toolbar, palette: Palette, withBack: Boolean) {
        toolbar.setBackgroundColor(palette.surface)
        toolbar.setTitleTextColor(palette.fg)
        toolbar.setSubtitleTextColor(palette.muted)
        if (withBack) {
            toolbar.navigationContentDescription = toolbar.context.getString(R.string.action_back)
            toolbar.navigationIcon = tintedIcon(toolbar.context, R.drawable.ic_ml_back, palette.fg)
        }
        toolbar.overflowIcon = tintedIcon(toolbar.context, R.drawable.ic_ml_overflow, palette.fg)
        ellipsizeTitle(toolbar)
    }

    fun tintMenu(toolbar: Toolbar, palette: Palette) {
        tintMenuItems(toolbar.menu, palette.fg)
        toolbar.overflowIcon = tintedIcon(toolbar.context, R.drawable.ic_ml_overflow, palette.fg)
    }

    fun tintMenuItems(menu: Menu, color: Int) {
        for (i in 0 until menu.size()) {
            val item = menu.getItem(i)
            val icon = item.icon
            if (icon != null) {
                val tinted = icon.mutate()
                tinted.setTint(color)
                item.icon = tinted
            }
            item.subMenu?.let { tintMenuItems(it, color) }
        }
    }

    /** Toolbar's title is a single line, ellipsized at the end. */
    fun ellipsizeTitle(toolbar: Toolbar) {
        val apply = {
            val title = toolbar.title?.toString().orEmpty()
            for (i in 0 until toolbar.childCount) {
                val child = toolbar.getChildAt(i)
                if (child is TextView && child.text?.toString() == title) {
                    child.maxLines = 1
                    child.setSingleLine(true)
                    child.ellipsize = TextUtils.TruncateAt.END
                }
            }
        }
        apply()
        toolbar.post(apply)
    }

    fun setToolbarTitle(toolbar: Toolbar, title: String) {
        toolbar.title = title
        ellipsizeTitle(toolbar)
    }

    fun textOnAccent(palette: Palette): Int = palette.onAccent
}