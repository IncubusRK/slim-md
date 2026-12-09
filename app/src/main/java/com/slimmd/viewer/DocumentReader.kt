package com.slimmd.viewer

import android.content.Context
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileNotFoundException
import java.io.IOException
import java.io.InputStream
import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.charset.Charset
import java.nio.charset.CodingErrorAction
import java.util.UUID

/**
 * Reads a [DocumentSource] into memory, decodes it (BOM / strict UTF-8 / windows-1251)
 * and writes a UTF-8 copy to cacheDir/docs/<uuid>.md for the WebView to fetch.
 */
class DocumentReader(private val context: Context) {

    data class Prepared(
        val docId: String,
        val file: File,
        val text: String,
    )

    fun prepare(source: DocumentSource): Prepared {
        val text = source.inlineText ?: readText(source)
        val dir = File(context.cacheDir, DOCS_DIR)
        if (!dir.exists() && !dir.mkdirs()) {
            throw DocumentException(context.getString(R.string.error_write))
        }
        val id = UUID.randomUUID().toString()
        val file = File(dir, "$id.md")
        try {
            file.writeText(text, Charsets.UTF_8)
        } catch (e: IOException) {
            throw DocumentException(context.getString(R.string.error_write))
        }
        // prepare() runs on a worker thread: trim stale docs without touching the new one.
        CacheCleaner.pruneDocs(context.cacheDir, file)
        return Prepared(id, file, text)
    }

    fun readText(source: DocumentSource): String {
        source.inlineText?.let { return it }
        val uri = source.uri ?: return ""
        val bytes = try {
            val stream = context.contentResolver.openInputStream(uri)
                ?: throw DocumentException(context.getString(R.string.error_no_stream))
            stream.use { readLimited(it) }
        } catch (e: DocumentException) {
            throw e
        } catch (e: SecurityException) {
            throw DocumentException(context.getString(R.string.error_security), security = true)
        } catch (e: FileNotFoundException) {
            val denied = e.message.orEmpty().contains("permission", ignoreCase = true) ||
                e.message.orEmpty().contains("EACCES", ignoreCase = true)
            throw DocumentException(
                context.getString(if (denied) R.string.error_security else R.string.error_read),
                security = denied,
                missing = !denied,
            )
        } catch (e: IOException) {
            val denied = e.message.orEmpty().contains("permission", ignoreCase = true) ||
                e.message.orEmpty().contains("EACCES", ignoreCase = true)
            throw DocumentException(
                context.getString(if (denied) R.string.error_security else R.string.error_read),
                security = denied,
            )
        } catch (e: IllegalArgumentException) {
            throw DocumentException(context.getString(R.string.error_unsupported))
        }
        if (bytes.isEmpty()) return ""
        return TextDecoding.decode(bytes)
    }

    private fun readLimited(input: InputStream): ByteArray {
        val buffer = ByteArray(64 * 1024)
        val output = ByteArrayOutputStream()
        var total = 0
        while (true) {
            val read = input.read(buffer)
            if (read < 0) break
            total += read
            if (total > MAX_BYTES) {
                throw DocumentException(context.getString(R.string.error_too_large))
            }
            output.write(buffer, 0, read)
        }
        return output.toByteArray()
    }

    companion object {
        const val DOCS_DIR = "docs"
        private const val MAX_BYTES = 25 * 1024 * 1024
    }
}

object TextDecoding {

    private val CP1251: Charset = Charset.forName("windows-1251")

    fun decode(bytes: ByteArray): String {
        if (bytes.isEmpty()) return ""
        if (startsWith(bytes, 0xEF, 0xBB, 0xBF)) {
            return String(bytes, 3, bytes.size - 3, Charsets.UTF_8)
        }
        if (startsWith(bytes, 0xFF, 0xFE, 0x00, 0x00)) {
            decodeWith("UTF-32LE", bytes, 4)?.let { return it }
        }
        if (startsWith(bytes, 0x00, 0x00, 0xFE, 0xFF)) {
            decodeWith("UTF-32BE", bytes, 4)?.let { return it }
        }
        if (startsWith(bytes, 0xFF, 0xFE)) {
            return String(bytes, 2, bytes.size - 2, Charsets.UTF_16LE)
        }
        if (startsWith(bytes, 0xFE, 0xFF)) {
            return String(bytes, 2, bytes.size - 2, Charsets.UTF_16BE)
        }
        return decodeUtf8Strict(bytes)
            ?.removePrefix("\uFEFF")
            ?: String(bytes, CP1251).removePrefix("\uFEFF")
    }

    private fun decodeUtf8Strict(bytes: ByteArray): String? = try {
        Charsets.UTF_8.newDecoder()
            .onMalformedInput(CodingErrorAction.REPORT)
            .onUnmappableCharacter(CodingErrorAction.REPORT)
            .decode(ByteBuffer.wrap(bytes))
            .toString()
    } catch (e: CharacterCodingException) {
        null
    }

    /** Some Android builds lack UTF-32; fall back to a heuristic instead of crashing. */
    private fun decodeWith(charsetName: String, bytes: ByteArray, offset: Int): String? = try {
        if (bytes.size <= offset) "" else String(bytes, offset, bytes.size - offset, Charset.forName(charsetName))
    } catch (e: Exception) {
        null
    }

    private fun startsWith(bytes: ByteArray, vararg prefix: Int): Boolean {
        if (bytes.size < prefix.size) return false
        for (i in prefix.indices) {
            if (bytes[i].toInt() and 0xFF != prefix[i]) return false
        }
        return true
    }
}