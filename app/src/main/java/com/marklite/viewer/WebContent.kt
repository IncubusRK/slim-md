package com.marklite.viewer

import android.content.Context
import android.webkit.WebResourceResponse
import androidx.webkit.WebViewAssetLoader
import java.io.ByteArrayInputStream
import java.io.File
import java.io.FileInputStream
import java.io.IOException

object WebContent {

    const val HOST = "appassets.androidplatform.net"
    const val BASE_URL = "https://$HOST"
    const val INDEX_URL = "$BASE_URL/assets/viewer/index.html"

    fun createAssetLoader(
        context: Context,
        docsDir: File,
        localRootProvider: () -> File?,
    ): WebViewAssetLoader =
        WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(context.applicationContext))
            .addPathHandler("/docs/", DocsPathHandler(docsDir))
            .addPathHandler("/local/", LocalFilesPathHandler(localRootProvider))
            .build()

    private fun notFound(): WebResourceResponse {
        val body = "Not found".toByteArray(Charsets.UTF_8)
        return WebResourceResponse(
            "text/plain",
            "utf-8",
            404,
            "Not Found",
            mapOf("Cache-Control" to "no-store"),
            ByteArrayInputStream(body),
        )
    }

    private fun isTextMime(mime: String): Boolean =
        mime.startsWith("text/") ||
            mime == "application/json" ||
            mime == "application/javascript" ||
            mime == "application/xml" ||
            mime == "image/svg+xml"

    /**
     * Resolves [relativePath] under [root] with canonical-path traversal protection.
     * Returns null when the file is missing or escapes the root.
     */
    fun resolveLocalFile(root: File?, relativePath: String): File? {
        if (root == null) return null
        return resolveSafe(root, relativePath)
    }

    private fun resolveSafe(root: File, relativePath: String): File? {
        val cleaned = relativePath.trimStart('/')
        if (cleaned.isEmpty()) return null
        val candidate = File(root, cleaned)
        return try {
            val canonicalRoot = root.canonicalFile
            val canonical = candidate.canonicalFile
            val rootPrefix = canonicalRoot.path + File.separator
            val inside = canonical.path == canonicalRoot.path || canonical.path.startsWith(rootPrefix)
            if (!inside || !canonical.isFile) null else canonical
        } catch (e: IOException) {
            null
        }
    }

    private fun serveFile(file: File, cacheControl: String?): WebResourceResponse {
        val mime = MimeTypes.forName(file.name) ?: "application/octet-stream"
        val stream = try {
            FileInputStream(file)
        } catch (e: IOException) {
            return notFound()
        }
        val headers = HashMap<String, String>()
        if (cacheControl != null) headers["Cache-Control"] = cacheControl
        return WebResourceResponse(
            mime,
            if (isTextMime(mime)) "utf-8" else null,
            stream,
        ).apply {
            if (headers.isNotEmpty()) setResponseHeaders(headers)
        }
    }

    /** Serves documents from cacheDir/docs. */
    private class DocsPathHandler(private val docsDir: File) : WebViewAssetLoader.PathHandler {
        override fun handle(path: String): WebResourceResponse {
            val file = resolveSafe(docsDir, path) ?: return notFound()
            return serveFile(file, "no-store")
        }
    }

    /**
     * Serves images next to the opened local .md file. When the current document did not
     * come from file://, [rootProvider] returns null and every request is a 404.
     */
    private class LocalFilesPathHandler(private val rootProvider: () -> File?) :
        WebViewAssetLoader.PathHandler {
        override fun handle(path: String): WebResourceResponse {
            val root = rootProvider() ?: return notFound()
            val file = resolveSafe(root, path) ?: return notFound()
            return serveFile(file, null)
        }
    }
}