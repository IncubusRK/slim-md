package com.slimmd.viewer

import android.content.Context
import android.net.Uri
import android.os.Handler
import android.util.Base64
import android.util.Log
import android.webkit.JavascriptInterface
import org.json.JSONException
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale

/**
 * The JavaScript bridge, registered as `window.Native`. Methods are called on a
 * WebView binder thread, so callbacks are bounced to the main thread and all file I/O
 * happens on worker threads.
 */
class NativeBridge(
    private val appContext: Context,
    private val cacheDir: File,
    private val mainHandler: Handler,
    private val userAgent: String,
    private val localRootProvider: () -> File?,
    private val onEvent: (JSONObject) -> Unit,
    private val onShareFile: (File, String) -> Unit,
    private val onOpenExternal: (String) -> Unit,
    private val onError: (String) -> Unit,
) {

    @JavascriptInterface
    fun postMessage(json: String?) {
        if (json.isNullOrBlank()) return
        val event = try {
            JSONObject(json)
        } catch (e: JSONException) {
            return
        }
        mainHandler.post { onEvent(event) }
    }

    @JavascriptInterface
    fun savePng(fileName: String?, dataUrl: String?): Boolean {
        if (dataUrl == null) return false
        if (dataUrl.length > MAX_SAVE_PNG_CHARS) {
            fail(R.string.share_image_too_large)
            return false
        }
        val comma = dataUrl.indexOf(',')
        if (comma <= 0) return false
        val meta = dataUrl.substring(0, comma)
        if (!meta.startsWith("data:", ignoreCase = true)) return false
        val mime = meta.substring(5).substringBefore(';').trim().lowercase(Locale.ROOT)
        if (mime != "image/png") return false
        if (!meta.contains("base64", ignoreCase = true)) return false
        val payload = dataUrl.substring(comma + 1)
        if (payload.isEmpty()) return false
        // Rough decoded size before allocating the byte array.
        if (payload.length.toLong() * 3L / 4L > MAX_SAVE_PNG_BYTES) {
            fail(R.string.share_image_too_large)
            return false
        }

        val targetName = sanitizePngName(fileName)
        Thread({
            try {
                val bytes = Base64.decode(payload, Base64.DEFAULT)
                if (bytes.isEmpty()) throw IOException("Empty PNG")
                if (bytes.size > MAX_SAVE_PNG_BYTES) throw TooLargeImageException()
                val target = prepareTarget(targetName)
                target.writeBytes(bytes)
                mainHandler.post { onShareFile(target, "image/png") }
            } catch (e: TooLargeImageException) {
                Log.w(TAG, "savePng: image too large", e)
                fail(R.string.share_image_too_large)
            } catch (e: Exception) {
                Log.w(TAG, "savePng failed", e)
                fail(R.string.share_image_failed)
            }
        }, "ml-save-png").start()
        return true
    }

    /**
     * Shares an image in its original format (no re-encoding).
     * Returns false only for immediately invalid input; async failures are toasted.
     */
    @JavascriptInterface
    fun shareImage(src: String?, alt: String?): Boolean {
        val value = src?.trim().orEmpty()
        if (value.isEmpty()) return false
        val label = alt?.trim().orEmpty()

        return when {
            value.startsWith("/local/", ignoreCase = true) -> shareLocalImage(value, label)
            value.startsWith("data:image/", ignoreCase = true) -> {
                if (value.indexOf(',') <= 0) return false
                startImageJob { saveDataImage(value, label) }
                true
            }
            value.startsWith("https://", ignoreCase = true) -> {
                startImageJob { downloadAndShare(value, label) }
                true
            }
            value.startsWith("http://", ignoreCase = true) -> {
                // Cleartext is disabled app-wide; fail fast instead of hanging on a blocked socket.
                fail(R.string.share_image_failed)
                false
            }
            value.startsWith("content://", ignoreCase = true) ||
                value.startsWith("file://", ignoreCase = true) -> {
                startImageJob { copyUriAndShare(value, label) }
                true
            }
            else -> false
        }
    }

    @JavascriptInterface
    fun openExternal(url: String?) {
        val value = url?.trim().orEmpty()
        if (value.isEmpty()) return
        val scheme = value.substringBefore(':').lowercase(Locale.ROOT)
        if (scheme != "http" && scheme != "https" && scheme != "mailto" && scheme != "tel") return
        mainHandler.post { onOpenExternal(value) }
    }

    // ---- shareImage internals ----

    private fun shareLocalImage(value: String, alt: String): Boolean {
        val root = localRootProvider() ?: return false
        val relative = Uri.decode(value.substring("/local/".length))
        val source = WebContent.resolveLocalFile(root, relative) ?: return false
        val mime = mimeForFile(source)
        val name = buildFileName(alt, source.name, mime)
        startImageJob {
            val target = prepareTarget(name)
            if (source.canonicalPath == target.canonicalPath) {
                share(target, mime)
                return@startImageJob
            }
            publish(target) { output ->
                source.inputStream().use { input -> copy(input, output, Long.MAX_VALUE) }
            }
            share(target, mime)
        }
        return true
    }

    private fun saveDataImage(dataUrl: String, alt: String) {
        val comma = dataUrl.indexOf(',')
        if (comma <= 0) throw IOException("Malformed data URI")
        val meta = dataUrl.substring(5, comma)
        val mime = meta.substringBefore(';').trim().lowercase(Locale.ROOT).ifBlank { "image/png" }
        val base64 = meta.contains("base64", ignoreCase = true)
        val payload = dataUrl.substring(comma + 1)
        val bytes = if (base64) {
            Base64.decode(payload, Base64.DEFAULT)
        } else {
            Uri.decode(payload).toByteArray(Charsets.UTF_8)
        }
        if (bytes.isEmpty()) throw IOException("Empty image")
        if (bytes.size > MAX_IMAGE_BYTES) throw TooLargeImageException()
        val name = buildFileName(alt, null, mime)
        val target = prepareTarget(name)
        target.writeBytes(bytes)
        share(target, mime)
    }

    private fun downloadAndShare(url: String, alt: String) {
        val connection = URL(url).openConnection() as HttpURLConnection
        try {
            connection.connectTimeout = NETWORK_TIMEOUT_MS
            connection.readTimeout = NETWORK_TIMEOUT_MS
            connection.instanceFollowRedirects = true
            connection.setRequestProperty("User-Agent", userAgent.ifBlank { DEFAULT_USER_AGENT })
            connection.setRequestProperty("Accept", "image/*,*/*;q=0.8")
            connection.connect()

            val code = connection.responseCode
            if (code !in 200..299) throw IOException("HTTP $code")
            if (connection.contentLengthLong > MAX_IMAGE_BYTES) throw TooLargeImageException()

            val contentType = connection.contentType?.substringBefore(';')?.trim()?.lowercase(Locale.ROOT)
            val mime = contentType?.takeIf { it.startsWith("image/") }
                ?: mimeForFile(File(uriFileName(url) ?: ""))
                ?: "image/*"
            val name = buildFileName(alt, uriFileName(url), mime)
            val target = prepareTarget(name)

            publish(target) { output ->
                connection.inputStream.use { input -> copy(input, output, MAX_IMAGE_BYTES) }
            }
            share(target, mime)
        } finally {
            connection.disconnect()
        }
    }

    private fun copyUriAndShare(value: String, alt: String) {
        val uri = Uri.parse(value)
        val resolver = appContext.contentResolver
        val type = runCatching { resolver.getType(uri) }.getOrNull()
            ?.substringBefore(';')
            ?.trim()
            ?.lowercase(Locale.ROOT)
        val pathName = uri.lastPathSegment
        val mime = type?.takeIf { it.startsWith("image/") }
            ?: MimeTypes.forName(pathName)
            ?: "image/*"
        val name = buildFileName(alt, pathName, mime)
        val target = prepareTarget(name)

        val input = resolver.openInputStream(uri) ?: throw IOException("No stream")
        input.use { source ->
            publish(target) { output -> copy(source, output, Long.MAX_VALUE) }
        }
        share(target, mime)
    }

    private fun startImageJob(block: () -> Unit) {
        Thread({
            try {
                block()
            } catch (e: TooLargeImageException) {
                Log.w(TAG, "shareImage: image too large", e)
                fail(R.string.share_image_too_large)
            } catch (e: Exception) {
                Log.w(TAG, "shareImage failed", e)
                fail(R.string.share_image_failed)
            }
        }, "ml-share-image").start()
    }

    private fun fail(messageRes: Int) {
        val message = appContext.getString(messageRes)
        mainHandler.post { onError(message) }
    }

    private fun share(file: File, mime: String) {
        val type = mime.ifBlank { "application/octet-stream" }
        mainHandler.post { onShareFile(file, type) }
    }

    private fun sharedDir(): File? {
        val dir = File(cacheDir, "shared")
        return if (dir.exists() || dir.mkdirs()) dir else null
    }

    private fun prepareTarget(name: String): File {
        val dir = sharedDir() ?: throw IOException("Cannot create shared dir")
        return File(dir, name)
    }

    /** Writes to a .part file and renames, so a failed download never leaves a broken share. */
    private fun publish(target: File, write: (OutputStream) -> Unit) {
        val temp = File(target.parentFile, target.name + ".part")
        try {
            FileOutputStream(temp).use(write)
            if (target.exists()) target.delete()
            if (!temp.renameTo(target)) throw IOException("Cannot rename shared file")
        } catch (e: Exception) {
            temp.delete()
            throw e
        }
    }

    private fun copy(input: InputStream, output: OutputStream, limit: Long) {
        val buffer = ByteArray(64 * 1024)
        var total = 0L
        while (true) {
            val read = input.read(buffer)
            if (read < 0) break
            total += read
            if (total > limit) throw TooLargeImageException()
            output.write(buffer, 0, read)
        }
    }

    private fun mimeForFile(file: File): String =
        MimeTypes.forName(file.name)?.takeIf { it.startsWith("image/") } ?: "image/*"

    private fun uriFileName(url: String): String? {
        val path = Uri.parse(url).lastPathSegment?.trim().orEmpty()
        return path.takeIf { it.isNotEmpty() }
    }

    private fun buildFileName(alt: String?, fallbackName: String?, mime: String): String {
        val candidate = alt?.takeIf { it.isNotBlank() }
            ?: fallbackName?.takeIf { it.isNotBlank() }
            ?: "image"
        val base = candidate
            .substringAfterLast('/')
            .substringAfterLast('\\')
            .substringBefore('?')
        val stem = base.substringBeforeLast('.', base).ifBlank { "image" }
        val extension = extensionForMime(mime) ?: extensionFromName(base) ?: ".img"
        val safeStem = FileNames.sanitize(stem, "image")
        val maxStem = (MAX_NAME_LENGTH - extension.length).coerceAtLeast(1)
        val trimmed = if (safeStem.length > maxStem) {
            safeStem.take(maxStem).trimEnd('.', '_', '-').ifBlank { "image" }
        } else {
            safeStem
        }
        return trimmed + extension
    }

    private fun extensionForMime(mime: String): String? = when (mime.substringBefore(';').trim().lowercase(Locale.ROOT)) {
        "image/png" -> ".png"
        "image/jpeg", "image/jpg" -> ".jpg"
        "image/gif" -> ".gif"
        "image/webp" -> ".webp"
        "image/svg+xml" -> ".svg"
        "image/bmp", "image/x-bmp" -> ".bmp"
        "image/avif" -> ".avif"
        else -> null
    }

    private fun extensionFromName(name: String): String? {
        val ext = name.substringAfterLast('.', "").lowercase(Locale.ROOT)
        return when (ext) {
            "png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "avif" -> ".$ext"
            else -> null
        }
    }

    private class TooLargeImageException : IOException("Image exceeds size limit")

    companion object {
        private const val TAG = "NativeBridge"
        private const val MAX_IMAGE_BYTES = 30L * 1024 * 1024
        private const val MAX_SAVE_PNG_CHARS = 32L * 1024 * 1024
        private const val MAX_SAVE_PNG_BYTES = 24L * 1024 * 1024
        private const val NETWORK_TIMEOUT_MS = 15_000
        private const val MAX_NAME_LENGTH = 100
        private const val DEFAULT_USER_AGENT = "Mozilla/5.0 (Linux; Android) Strofa"

        fun sanitizePngName(fileName: String?): String {
            val safe = FileNames.sanitize(fileName, "diagram.png", ".png")
            return if (safe.length <= MAX_NAME_LENGTH) safe else safe.take(MAX_NAME_LENGTH - 4) + ".png"
        }
    }
}