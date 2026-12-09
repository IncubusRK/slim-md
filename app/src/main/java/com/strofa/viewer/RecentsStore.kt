package com.strofa.viewer

import android.content.Context
import android.content.Intent
import android.net.Uri
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

/** Recent documents, stored as a JSON array in SharedPreferences (max 20, deduplicated). */
class RecentsStore(context: Context) {

    data class Recent(
        val uri: String,
        val name: String,
        val ts: Long,
        val isText: Boolean = false,
        val path: String? = null,
    )

    private val appContext = context.applicationContext
    private val sp = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun items(): List<Recent> {
        val raw = sp.getString(KEY_ITEMS, null) ?: return emptyList()
        val array = try {
            JSONArray(raw)
        } catch (e: JSONException) {
            return emptyList()
        }
        val result = ArrayList<Recent>(array.length())
        for (i in 0 until array.length()) {
            val item = array.optJSONObject(i) ?: continue
            val uri = item.optString("uri").orEmpty()
            if (uri.isEmpty()) continue
            val path = if (item.has("path")) item.optString("path").takeIf { it.isNotBlank() } else null
            result.add(
                Recent(
                    uri = uri,
                    name = item.optString("name").orEmpty(),
                    ts = item.optLong("ts", 0L),
                    isText = item.optBoolean("isText", false),
                    path = path,
                )
            )
        }
        return result
    }

    fun add(uri: String, name: String, isText: Boolean = false, path: String? = null) {
        if (uri.isBlank()) return
        if (!Prefs.get(appContext).historyEnabled) return
        val updated = items().filterNot { it.uri == uri }.toMutableList()
        updated.add(0, Recent(uri, name.ifBlank { uri }, System.currentTimeMillis(), isText, path))
        val kept = updated.take(MAX_ITEMS)
        updated.drop(MAX_ITEMS).forEach { evicted ->
            // Do not keep stale persistable grants for entries pushed out of the list.
            releaseForItem(evicted)
        }
        save(kept)
    }

    fun remove(uri: String) {
        save(items().filterNot { it.uri == uri })
    }

    fun contains(uri: String): Boolean = items().any { it.uri == uri }

    /** Forgets the list and releases persisted read/write grants for content:// entries. */
    fun clear() {
        for (item in items()) {
            releaseForItem(item)
        }
        sp.edit().remove(KEY_ITEMS).apply()
    }

    private fun releaseForItem(item: Recent) {
        val uri = runCatching { Uri.parse(item.uri) }.getOrNull() ?: return
        if (uri.scheme == "content") {
            releasePersisted(uri)
        }
    }

    private fun releasePersisted(uri: Uri) {
        val resolver = appContext.contentResolver
        val readWrite = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
        try {
            resolver.releasePersistableUriPermission(uri, readWrite)
        } catch (e: SecurityException) {
            // The provider may only have granted read access; try that separately.
            try {
                resolver.releasePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
            } catch (ignored: SecurityException) {
            } catch (ignored: IllegalArgumentException) {
            }
        } catch (e: IllegalArgumentException) {
            // Nothing persisted for this URI.
        }
    }

    private fun save(list: List<Recent>) {
        val array = JSONArray()
        for (item in list) {
            val obj = JSONObject()
            obj.put("uri", item.uri)
            obj.put("name", item.name)
            obj.put("ts", item.ts)
            if (item.isText) obj.put("isText", true)
            item.path?.let { obj.put("path", it) }
            array.put(obj)
        }
        sp.edit().putString(KEY_ITEMS, array.toString()).apply()
    }

    companion object {
        private const val PREFS_NAME = "Strofa_recents"
        private const val KEY_ITEMS = "items"
        private const val MAX_ITEMS = 20
    }
}

object UriPermissions {

    /** Best-effort persistable permission; providers/pickers may reject it. */
    fun persistRead(context: Context, uri: Uri) {
        if (uri.scheme != "content") return
        try {
            context.contentResolver.takePersistableUriPermission(
                uri,
                Intent.FLAG_GRANT_READ_URI_PERMISSION,
            )
        } catch (e: SecurityException) {
            // No grant flag in the original intent or the provider does not support it.
        } catch (e: IllegalArgumentException) {
            // Nothing to persist.
        }
    }

    fun releaseRead(context: Context, uri: Uri) {
        if (uri.scheme != "content") return
        try {
            context.contentResolver.releasePersistableUriPermission(
                uri,
                Intent.FLAG_GRANT_READ_URI_PERMISSION,
            )
        } catch (e: SecurityException) {
            // Not persisted or already released.
        } catch (e: IllegalArgumentException) {
            // Ignore.
        }
    }
}

object FileNames {

    /**
     * A safe file name that still keeps Unicode letters (Cyrillic names stay readable).
     * Invalid path characters are replaced, length is capped.
     */
    fun sanitize(name: String?, fallback: String, extension: String? = null): String {
        var base = (name ?: "")
            .substringAfterLast('/')
            .substringAfterLast('\\')
            .replace(Regex("[\\\\/:*?\"<>|\\u0000-\\u001F]"), "_")
            .trim()
            .trim('.')
        if (base.isBlank()) base = fallback
        if (base.length > 80) {
            val dot = base.lastIndexOf('.')
            base = if (dot in 1..(base.length - 2) && base.length - dot <= 10) {
                base.take(70) + base.substring(dot)
            } else {
                base.take(80)
            }
        }
        if (extension != null && !base.endsWith(extension, ignoreCase = true)) {
            base += extension
        }
        return base
    }
}