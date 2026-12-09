package com.marklite.viewer

import java.io.File

/**
 * Keeps the app cache bounded. Only cacheDir/docs and cacheDir/shared are touched;
 * WebView data and crash reports are left alone. All methods are best-effort and never
 * throw (cache cleanup must not break opening a document).
 */
object CacheCleaner {

    private const val DOCS_DIR = "docs"
    private const val SHARED_DIR = "shared"

    private const val DAY_MS = 24L * 60L * 60L * 1000L
    private const val DOCS_MAX_AGE_MS = 7L * DAY_MS
    private const val SHARED_MAX_AGE_MS = 3L * DAY_MS
    private const val DOCS_MAX_FILES = 10

    /** Deletes stale docs and keeps at most [DOCS_MAX_FILES] newest .md files. */
    fun pruneDocs(cacheDir: File, current: File?) {
        try {
            val dir = File(cacheDir, DOCS_DIR)
            val docs = docsIn(dir) ?: return
            val now = System.currentTimeMillis()

            // Age first: anything older than a week can go (except the fresh document).
            docs.forEach { file ->
                if (!isSame(file, current) && now - file.lastModified() > DOCS_MAX_AGE_MS) {
                    file.delete()
                }
            }

            val remaining = docsIn(dir) ?: return
            if (remaining.size <= DOCS_MAX_FILES) return

            // Newest first, but never drop the document that was just prepared.
            val sorted = remaining.sortedByDescending { it.lastModified() }
            val keep = sorted.take(DOCS_MAX_FILES).toMutableList()
            if (current != null && remaining.any { isSame(it, current) } && keep.none { isSame(it, current) }) {
                keep.removeAt(keep.size - 1)
                keep.add(current)
            }
            remaining.forEach { file ->
                if (keep.none { isSame(it, file) }) file.delete()
            }
        } catch (e: Exception) {
            // Cleanup is opportunistic.
        }
    }

    /** Deletes shared files older than three days; [keep] is the file being shared now. */
    fun pruneShared(cacheDir: File, keep: File? = null) {
        try {
            val dir = File(cacheDir, SHARED_DIR)
            val files = dir.listFiles()?.filter { it.isFile } ?: return
            val now = System.currentTimeMillis()
            files.forEach { file ->
                if (!isSame(file, keep) && now - file.lastModified() > SHARED_MAX_AGE_MS) {
                    file.delete()
                }
            }
        } catch (e: Exception) {
            // Cleanup is opportunistic.
        }
    }

    private fun docsIn(dir: File): List<File>? = dir.listFiles { file ->
        file.isFile && file.name.endsWith(".md", ignoreCase = true)
    }?.toList()

    private fun isSame(a: File, b: File?): Boolean = b != null && a.absolutePath == b.absolutePath
}