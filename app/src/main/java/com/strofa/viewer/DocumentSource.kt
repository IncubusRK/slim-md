package com.strofa.viewer

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import java.io.File
import java.util.Locale

class DocumentException(
    message: String,
    /** True when the cause was a revoked permission / denied access. */
    val security: Boolean = false,
    /** True when the document disappeared (e.g. deleted local file). */
    val missing: Boolean = false,
) : Exception(message)

/** A document the user asked to open, before it has been copied into the cache. */
data class DocumentSource(
    val uri: Uri?,
    /** null for plain text shared through ACTION_SEND. */
    val displayName: String,
    /** Folder that contains the document, only for local file:// documents. */
    val parentDir: File?,
    val isLocalFile: Boolean,
    val mime: String,
    val inlineText: String? = null,
) {
    val hasLocalImages: Boolean get() = isLocalFile && parentDir != null
    val storageKey: String? get() = uri?.toString()
}

object MimeTypes {

    private val markdownExtensions = setOf("md", "markdown", "mdown", "mkd", "mkdn")

    fun isMarkdownName(name: String?): Boolean {
        val ext = name?.substringAfterLast('.', "")?.lowercase(Locale.ROOT).orEmpty()
        return ext in markdownExtensions
    }

    fun forName(name: String?): String? {
        val ext = name?.substringAfterLast('.', "")?.lowercase(Locale.ROOT).orEmpty()
        if (ext.isEmpty()) return null
        return when (ext) {
            "md", "markdown", "mdown", "mkd", "mkdn" -> "text/markdown"
            "txt", "text", "log" -> "text/plain"
            "html", "htm" -> "text/html"
            "css" -> "text/css"
            "js", "mjs" -> "application/javascript"
            "json" -> "application/json"
            "xml" -> "application/xml"
            "svg" -> "image/svg+xml"
            "png" -> "image/png"
            "jpg", "jpeg" -> "image/jpeg"
            "gif" -> "image/gif"
            "webp" -> "image/webp"
            "avif" -> "image/avif"
            "bmp" -> "image/bmp"
            "ico" -> "image/x-icon"
            "woff" -> "font/woff"
            "woff2" -> "font/woff2"
            "ttf" -> "font/ttf"
            "otf" -> "font/otf"
            "mp4" -> "video/mp4"
            "webm" -> "video/webm"
            "mp3" -> "audio/mpeg"
            "wav" -> "audio/wav"
            "pdf" -> "application/pdf"
            else -> "application/octet-stream"
        }
    }
}

object DocumentSourceFactory {

    const val EXTRA_URI = "com.strofa.viewer.extra.URI"
    const val EXTRA_NAME = "com.strofa.viewer.extra.NAME"

    /** Returns null when the intent does not carry a document. */
    fun fromIntent(context: Context, intent: Intent?): DocumentSource? {
        if (intent == null) return null
        if (intent.action == Intent.ACTION_SEND) {
            val stream = streamUri(intent)
            if (stream != null) {
                return fromUri(context, stream, intent.type, intent.getStringExtra(EXTRA_NAME))
            }
            val text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()
            if (!text.isNullOrBlank()) {
                return DocumentSource(
                    uri = null,
                    displayName = context.getString(R.string.shared_text_name),
                    parentDir = null,
                    isLocalFile = false,
                    mime = "text/markdown",
                    inlineText = text,
                )
            }
            return null
        }

        val uri = intent.data
            ?: intent.getStringExtra(EXTRA_URI)?.let { raw ->
                runCatching { Uri.parse(raw) }.getOrNull()
            }
        if (uri == null) return null
        return fromUri(context, uri, intent.type, intent.getStringExtra(EXTRA_NAME))
    }

    @Suppress("DEPRECATION")
    private fun streamUri(intent: Intent): Uri? =
        intent.getParcelableExtra(Intent.EXTRA_STREAM) as? Uri

    fun fromUri(context: Context, uri: Uri, type: String? = null, fallbackName: String? = null): DocumentSource {
        val scheme = uri.scheme?.lowercase(Locale.ROOT)
        return when (scheme) {
            "file" -> {
                val path = uri.path
                if (path.isNullOrBlank()) throw DocumentException(context.getString(R.string.error_unsupported))
                val file = File(path)
                val name = fallbackName?.takeIf { it.isNotBlank() }
                    ?: file.name.takeIf { it.isNotBlank() }
                    ?: context.getString(R.string.untitled)
                val mime = type ?: MimeTypes.forName(name) ?: "text/markdown"
                DocumentSource(uri, name, file.parentFile, true, mime)
            }
            "content" -> {
                val name = fallbackName?.takeIf { it.isNotBlank() }
                    ?: queryDisplayName(context, uri)
                    ?: uri.lastPathSegment?.substringAfterLast('/')?.takeIf { it.isNotBlank() }
                    ?: context.getString(R.string.untitled)
                val mime = type ?: runCatching { context.contentResolver.getType(uri) }.getOrNull()
                    ?: MimeTypes.forName(name)
                    ?: "text/markdown"
                DocumentSource(uri, name, null, false, mime)
            }
            else -> throw DocumentException(context.getString(R.string.error_unsupported))
        }
    }

    fun queryDisplayName(context: Context, uri: Uri): String? = try {
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) {
                val index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                if (index >= 0) cursor.getString(index) else null
            } else {
                null
            }
        }
    } catch (e: Exception) {
        null
    }
}