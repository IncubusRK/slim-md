package com.marklite.viewer

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.ImageView
import android.widget.TextView
import androidx.recyclerview.widget.RecyclerView
import java.util.Locale

/** Scrollable list of colour schemes with bg/accent/tableHead swatches. */
class SchemeAdapter(
    private val context: Context,
    private val schemes: List<ColorScheme>,
    private val onSelect: (ColorScheme) -> Unit,
) : RecyclerView.Adapter<SchemeAdapter.ViewHolder>() {

    var palette: Palette? = null
        private set
    var selectedId: String = ""
        private set

    fun update(palette: Palette, selectedId: String) {
        this.palette = palette
        this.selectedId = selectedId
        notifyDataSetChanged()
    }

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): ViewHolder {
        val view = LayoutInflater.from(parent.context).inflate(R.layout.item_scheme, parent, false)
        val holder = ViewHolder(view)
        view.setOnClickListener {
            val position = holder.bindingAdapterPosition
            if (position != RecyclerView.NO_POSITION) onSelect(schemes[position])
        }
        return holder
    }

    override fun onBindViewHolder(holder: ViewHolder, position: Int) {
        val scheme = schemes[position]
        val current = palette ?: return
        val colors = scheme.colors(current.brightness)
        val name = scheme.displayName(Locale.getDefault().language)
        val selected = scheme.id == selectedId

        holder.name.text = name
        holder.name.setTextColor(current.fg)
        holder.itemView.contentDescription = name

        holder.swatchBg.background = UiKit.oval(context, colors.bg, withAlpha(current.border, 0xCC), 1f)
        holder.swatchAccent.background = UiKit.oval(context, colors.accent, withAlpha(current.border, 0x66), 1f)
        holder.swatchHead.background = UiKit.oval(context, colors.tableHead, withAlpha(current.border, 0xCC), 1f)

        holder.check.visibility = if (selected) View.VISIBLE else View.INVISIBLE
        holder.check.imageTintList = ColorStateList.valueOf(current.accent)

        holder.itemView.background = GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = UiKit.dp(context, 12f).toFloat()
            setColor(if (selected) withAlpha(current.accent, 0x1F) else Color.TRANSPARENT)
            setStroke(
                UiKit.dp(context, if (selected) 2f else 1f),
                if (selected) current.accent else withAlpha(current.border, 0xAA),
            )
        }
    }

    override fun getItemCount(): Int = schemes.size

    class ViewHolder(view: View) : RecyclerView.ViewHolder(view) {
        val name: TextView = view.findViewById(R.id.scheme_name)
        val swatchBg: View = view.findViewById(R.id.scheme_swatch_bg)
        val swatchAccent: View = view.findViewById(R.id.scheme_swatch_accent)
        val swatchHead: View = view.findViewById(R.id.scheme_swatch_head)
        val check: ImageView = view.findViewById(R.id.scheme_check)
    }
}