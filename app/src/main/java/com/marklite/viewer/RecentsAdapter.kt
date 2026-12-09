package com.marklite.viewer

import android.text.format.DateUtils
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.ImageView
import android.widget.TextView
import androidx.recyclerview.widget.RecyclerView

class RecentsAdapter(
    private val onClick: (RecentsStore.Recent) -> Unit,
    private val onLongClick: (RecentsStore.Recent) -> Unit,
) : RecyclerView.Adapter<RecentsAdapter.ViewHolder>() {

    private val items = ArrayList<RecentsStore.Recent>()

    var palette: Palette? = null
        set(value) {
            field = value
            notifyDataSetChanged()
        }

    fun submit(list: List<RecentsStore.Recent>) {
        items.clear()
        items.addAll(list)
        notifyDataSetChanged()
    }

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): ViewHolder {
        val view = LayoutInflater.from(parent.context).inflate(R.layout.item_recent, parent, false)
        val holder = ViewHolder(view)
        view.setOnClickListener {
            val position = holder.bindingAdapterPosition
            if (position != RecyclerView.NO_POSITION) onClick(items[position])
        }
        view.setOnLongClickListener {
            val position = holder.bindingAdapterPosition
            if (position != RecyclerView.NO_POSITION) {
                onLongClick(items[position])
                true
            } else {
                false
            }
        }
        return holder
    }

    override fun onBindViewHolder(holder: ViewHolder, position: Int) {
        val item = items[position]
        val current = palette
        holder.name.text = item.name
        holder.meta.text = if (item.isText) {
            holder.itemView.context.getString(R.string.recent_shared_text)
        } else if (item.ts > 0) {
            DateUtils.getRelativeTimeSpanString(
                item.ts,
                System.currentTimeMillis(),
                DateUtils.MINUTE_IN_MILLIS,
            )
        } else {
            ""
        }
        holder.name.setTextColor(current?.fg ?: holder.name.currentTextColor)
        holder.meta.setTextColor(current?.muted ?: holder.meta.currentTextColor)
        current?.let { holder.icon.imageTintList = android.content.res.ColorStateList.valueOf(it.muted) }
        holder.itemView.contentDescription = item.name
    }

    override fun getItemCount(): Int = items.size

    class ViewHolder(view: View) : RecyclerView.ViewHolder(view) {
        val icon: ImageView = view.findViewById(R.id.recent_icon)
        val name: TextView = view.findViewById(R.id.recent_name)
        val meta: TextView = view.findViewById(R.id.recent_meta)
    }
}