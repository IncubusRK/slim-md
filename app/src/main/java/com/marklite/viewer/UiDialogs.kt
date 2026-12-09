package com.marklite.viewer

import android.app.Activity
import android.app.Dialog
import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Paint
import android.graphics.drawable.ColorDrawable
import android.text.TextUtils
import android.text.method.ScrollingMovementMethod
import android.view.Gravity
import android.view.LayoutInflater
import android.view.View
import android.view.Window
import android.view.WindowManager
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.widget.Toolbar
import java.io.IOException
import kotlin.math.min
import kotlin.math.roundToInt

/** Palette-aware replacement for AlertDialog, so dialogs stay readable with any scheme. */
object UiDialogs {

    fun showMessage(
        activity: Activity,
        palette: Palette,
        title: String?,
        message: CharSequence?,
        positiveLabel: String,
        negativeLabel: String? = null,
        neutralLabel: String? = null,
        onPositive: (() -> Unit)? = null,
        onNegative: (() -> Unit)? = null,
        onNeutral: (() -> Unit)? = null,
        onDismiss: (() -> Unit)? = null,
    ): Dialog {
        val dialog = Dialog(activity)
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE)
        dialog.setContentView(LayoutInflater.from(activity).inflate(R.layout.dialog_message, null))
        dialog.setCanceledOnTouchOutside(true)
        dialog.setCancelable(true)
        dialog.setOnDismissListener { onDismiss?.invoke() }

        val root = dialog.findViewById<View>(R.id.dialog_root)
        val titleView = dialog.findViewById<TextView>(R.id.dialog_title)
        val messageView = dialog.findViewById<TextView>(R.id.dialog_message)
        val positive = dialog.findViewById<TextView>(R.id.dialog_positive)
        val negative = dialog.findViewById<TextView>(R.id.dialog_negative)
        val neutral = dialog.findViewById<TextView>(R.id.dialog_neutral)

        root.background = UiKit.dialogBackground(activity, palette)
        titleView.setTextColor(palette.fg)
        messageView.setTextColor(palette.muted)
        messageView.movementMethod = ScrollingMovementMethod()

        if (title.isNullOrBlank()) {
            titleView.visibility = View.GONE
        } else {
            titleView.visibility = View.VISIBLE
            titleView.text = title
        }
        messageView.text = message ?: ""
        messageView.visibility = if (message.isNullOrBlank()) View.GONE else View.VISIBLE

        positive.text = positiveLabel
        positive.setTextColor(palette.accent)
        positive.background = UiKit.ripple(palette.ripple)
        positive.setOnClickListener {
            dialog.dismiss()
            onPositive?.invoke()
        }

        if (negativeLabel.isNullOrBlank()) {
            negative.visibility = View.GONE
        } else {
            negative.visibility = View.VISIBLE
            negative.text = negativeLabel
            negative.setTextColor(palette.muted)
            negative.background = UiKit.ripple(palette.ripple)
            negative.setOnClickListener {
                dialog.dismiss()
                onNegative?.invoke()
            }
        }

        if (neutralLabel.isNullOrBlank()) {
            neutral.visibility = View.GONE
        } else {
            neutral.visibility = View.VISIBLE
            neutral.text = neutralLabel
            neutral.setTextColor(palette.muted)
            neutral.background = UiKit.ripple(palette.ripple)
            neutral.setOnClickListener {
                dialog.dismiss()
                onNeutral?.invoke()
            }
        }

        dialog.window?.apply {
            setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
            addFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND)
            setDimAmount(0.5f)
            setGravity(Gravity.CENTER)
            val density = activity.resources.displayMetrics.density
            val maxWidth = (activity.resources.displayMetrics.widthPixels - (48 * density).toInt())
                .coerceAtLeast((240 * density).toInt())
            setLayout(min(maxWidth, (480 * density).toInt()), WindowManager.LayoutParams.WRAP_CONTENT)
        }
        dialog.show()
        return dialog
    }

    fun showAbout(activity: Activity, palette: Palette) {
        val version = try {
            activity.packageManager.getPackageInfo(activity.packageName, 0).versionName
        } catch (e: Exception) {
            null
        } ?: "?"

        val message = buildString {
            append(activity.getString(R.string.about_description))
            append("\n\n")
            append(activity.getString(R.string.about_version, version))
            append("\n\n")
            append(activity.getString(R.string.about_licenses))
        }
        showMessage(
            activity = activity,
            palette = palette,
            title = activity.getString(R.string.about_title),
            message = message,
            positiveLabel = activity.getString(R.string.dialog_ok),
            neutralLabel = activity.getString(R.string.licenses_title),
            onNeutral = { showLicenses(activity, palette) },
        )
    }

    fun showRemoveRecent(
        activity: Activity,
        palette: Palette,
        name: String,
        onRemove: () -> Unit,
    ) {
        showMessage(
            activity = activity,
            palette = palette,
            title = activity.getString(R.string.remove_recent_title),
            message = activity.getString(R.string.remove_recent_message, name),
            positiveLabel = activity.getString(R.string.remove),
            negativeLabel = activity.getString(R.string.cancel),
            onPositive = onRemove,
        )
    }

    /** Full license texts from assets/licenses, in a scrollable monospace dialog. */
    fun showLicenses(activity: Activity, palette: Palette) {
        val text = loadLicenses(activity)

        val dialog = Dialog(activity)
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE)
        dialog.setContentView(LayoutInflater.from(activity).inflate(R.layout.dialog_licenses, null))
        dialog.setCanceledOnTouchOutside(true)
        dialog.setCancelable(true)

        val root = dialog.findViewById<View>(R.id.licenses_root)
        val title = dialog.findViewById<TextView>(R.id.licenses_title)
        val body = dialog.findViewById<TextView>(R.id.licenses_text)
        val close = dialog.findViewById<TextView>(R.id.licenses_close)

        root.background = UiKit.dialogBackground(activity, palette)
        title.setTextColor(palette.fg)
        body.setTextColor(palette.fg)
        close.setTextColor(palette.accent)
        close.background = UiKit.ripple(palette.ripple)
        body.text = text
        close.setOnClickListener { dialog.dismiss() }

        dialog.window?.apply {
            setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
            addFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND)
            setDimAmount(0.5f)
            setGravity(Gravity.CENTER)
            val metrics = activity.resources.displayMetrics
            val width = min(metrics.widthPixels - (32 * metrics.density).toInt(), (640 * metrics.density).toInt())
                .coerceAtLeast((240 * metrics.density).toInt())
            val height = (metrics.heightPixels * 0.84f).toInt()
            setLayout(width, height)
        }
        dialog.show()
    }

    private fun loadLicenses(context: Context): String {
        val thirdParty = readAsset(context, "licenses/THIRD_PARTY_LICENSES.txt")
        val lucide = readAsset(context, "licenses/lucide.txt")
        if (thirdParty.isNullOrBlank() && lucide.isNullOrBlank()) {
            return context.getString(R.string.licenses_missing)
        }
        return buildString {
            if (!thirdParty.isNullOrBlank()) append(thirdParty.trim())
            if (!lucide.isNullOrBlank()) {
                if (isNotEmpty()) append("\n\n\n")
                append(lucide.trim())
            }
        }
    }

    private fun readAsset(context: Context, path: String): String? = try {
        context.assets.open(path).bufferedReader(Charsets.UTF_8).use { it.readText() }
    } catch (e: IOException) {
        null
    }
}

/**
 * Small palette-coloured overflow menu. The system Toolbar popup uses static theme
 * colours, which would be unreadable after a runtime scheme switch.
 */
object OverflowPopup {

    data class Item(
        val label: String,
        val iconRes: Int? = null,
        val enabled: Boolean = true,
        val action: () -> Unit,
    )

    fun show(activity: Activity, anchor: Toolbar, palette: Palette, items: List<Item>) {
        val context = activity
        val container = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(context, 6f), UiKit.dp(context, 8f), UiKit.dp(context, 6f), UiKit.dp(context, 8f))
        }

        items.forEach { item ->
            val row = LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setPadding(
                    UiKit.dp(context, 14f),
                    UiKit.dp(context, 10f),
                    UiKit.dp(context, 14f),
                    UiKit.dp(context, 10f),
                )
                isClickable = true
                isFocusable = true
                isEnabled = item.enabled
                alpha = if (item.enabled) 1f else 0.4f
                background = UiKit.ripple(palette.ripple, UiKit.roundedBackground(context, Color.TRANSPARENT, 8f))
            }
            item.iconRes?.let { res ->
                val icon = ImageView(context).apply {
                    setImageResource(res)
                    imageTintList = ColorStateList.valueOf(if (item.enabled) palette.fg else palette.muted)
                    layoutParams = LinearLayout.LayoutParams(
                        UiKit.dp(context, 20f),
                        UiKit.dp(context, 20f),
                    ).apply { marginEnd = UiKit.dp(context, 12f) }
                }
                row.addView(icon)
            }
            val label = TextView(context).apply {
                text = item.label
                setTextColor(if (item.enabled) palette.fg else palette.muted)
                textSize = 15f
                maxLines = 1
                ellipsize = TextUtils.TruncateAt.END
                layoutParams = LinearLayout.LayoutParams(
                    0,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                    1f,
                )
            }
            row.addView(label)
            container.addView(
                row,
                LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ),
            )
        }

        val textPaint = Paint().apply { textSize = 15f * context.resources.displayMetrics.scaledDensity }
        val naturalText = items.maxOfOrNull { textPaint.measureText(it.label) }?.roundToInt() ?: 0
        val iconSpace = if (items.any { it.iconRes != null }) UiKit.dp(context, 32f) else 0
        val chrome = UiKit.dp(context, 40f)
        val minWidth = UiKit.dp(context, 190f)
        val maxWidth = UiKit.dp(context, 300f)
        val width = (naturalText + iconSpace + chrome).coerceIn(minWidth, maxWidth)

        val popup = android.widget.PopupWindow(
            container,
            width,
            android.view.ViewGroup.LayoutParams.WRAP_CONTENT,
            true,
        )
        popup.setBackgroundDrawable(
            UiKit.roundedBackground(context, palette.surface, 12f, 1f, withAlpha(palette.border, 0xDD))
        )
        popup.isOutsideTouchable = true
        popup.isFocusable = true
        popup.elevation = UiKit.dp(context, 8f).toFloat()

        items.forEachIndexed { index, item ->
            val row = container.getChildAt(index)
            row.setOnClickListener {
                if (!item.enabled) return@setOnClickListener
                popup.dismiss()
                item.action()
            }
        }

        val xOffset = (anchor.width - width - UiKit.dp(context, 8f)).coerceAtLeast(0)
        popup.showAsDropDown(anchor, xOffset, 0)
    }
}