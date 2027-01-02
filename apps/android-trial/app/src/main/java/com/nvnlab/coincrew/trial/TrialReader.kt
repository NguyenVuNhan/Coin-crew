package com.nvnlab.coincrew.trial

import android.content.Context
import android.os.SystemClock
import androidx.javascriptengine.IsolateTerminatedException
import androidx.javascriptengine.JavaScriptSandbox
import androidx.javascriptengine.SandboxDeadException
import org.json.JSONObject
import java.util.concurrent.ExecutionException
import java.util.concurrent.TimeUnit

sealed interface ReadOutput {
    data class Success(val json: String, val ms: Long, val retried: Boolean) : ReadOutput
    data class Failure(val errorClass: String, val ms: Long, val retried: Boolean) : ReadOutput
}

interface TrialReader {
    fun isSupported(): Boolean
    fun read(inputJson: String): ReadOutput
}

object TrialReaderFactory {
    fun create(context: Context): TrialReader = JavaScriptEngineTrialReader(context.applicationContext)
}

/**
 * Runs the bundled reader.js inside Android's JavaScriptEngine:
 * - one JavaScriptSandbox per process
 * - one JavaScriptIsolate per message, always closed afterwards
 * - if the sandbox died, creates a new sandbox and retries once
 * - passes input solely via `ccRead(${JSONObject.quote(inputJson)})`
 */
class JavaScriptEngineTrialReader(
    private val appContext: Context,
) : TrialReader {

    private val lock = Any()
    private var sandbox: JavaScriptSandbox? = null
    private var cachedReaderJs: String? = null

    override fun isSupported(): Boolean = runCatching {
        JavaScriptSandbox.isSupported()
    }.getOrDefault(false)

    override fun read(inputJson: String): ReadOutput = synchronized(lock) {
        if (!isSupported()) {
            return ReadOutput.Failure(errorClass = "SandboxNotSupported", ms = 0L, retried = false)
        }

        val startMs = SystemClock.elapsedRealtime()
        val readerJs = loadReaderJs()

        for (attempt in 0..1) {
            try {
                val activeSandbox = ensureSandbox()
                val isolate = activeSandbox.createIsolate()
                val result = try {
                    isolate.evaluateJavaScriptAsync(readerJs).get(EVAL_TIMEOUT_SEC, TimeUnit.SECONDS)
                    val callExpr = "ccRead(${JSONObject.quote(inputJson)})"
                    isolate.evaluateJavaScriptAsync(callExpr).get(EVAL_TIMEOUT_SEC, TimeUnit.SECONDS)
                } finally {
                    runCatching { isolate.close() }
                }
                val elapsed = (SystemClock.elapsedRealtime() - startMs).coerceAtLeast(0L)
                return ReadOutput.Success(json = result, ms = elapsed, retried = attempt > 0)
            } catch (t: Throwable) {
                val root = unwrap(t)
                val dead = isDeadSandboxError(root)
                if (dead) {
                    resetSandbox()
                }
                if (attempt == 0 && dead) {
                    continue
                }
                val elapsed = (SystemClock.elapsedRealtime() - startMs).coerceAtLeast(0L)
                val errName = root.javaClass.simpleName.ifBlank { "Error" }
                return ReadOutput.Failure(errorClass = errName, ms = elapsed, retried = attempt > 0)
            }
        }

        val elapsed = (SystemClock.elapsedRealtime() - startMs).coerceAtLeast(0L)
        return ReadOutput.Failure(errorClass = "UnknownError", ms = elapsed, retried = true)
    }

    private fun loadReaderJs(): String {
        val existing = cachedReaderJs
        if (existing != null) return existing
        val loaded = appContext.assets.open("reader.js").bufferedReader(Charsets.UTF_8).use { it.readText() }
        cachedReaderJs = loaded
        return loaded
    }

    private fun ensureSandbox(): JavaScriptSandbox {
        val existing = sandbox
        if (existing != null) return existing
        val created = JavaScriptSandbox.createConnectedInstanceAsync(appContext)
            .get(CONNECT_TIMEOUT_SEC, TimeUnit.SECONDS)
        sandbox = created
        return created
    }

    private fun resetSandbox() {
        val old = sandbox
        sandbox = null
        if (old != null) {
            runCatching { old.close() }
        }
    }

    companion object {
        private const val CONNECT_TIMEOUT_SEC = 15L
        private const val EVAL_TIMEOUT_SEC = 15L

        internal fun unwrap(t: Throwable): Throwable {
            var cur = t
            while (cur is ExecutionException && cur.cause != null) {
                cur = cur.cause!!
            }
            return cur
        }

        internal fun isDeadSandboxError(t: Throwable): Boolean =
            t is SandboxDeadException ||
                t is IsolateTerminatedException ||
                t is IllegalStateException
    }
}

object RealReadFactsExtractor {
    fun fromJson(json: String?, hasBigText: Boolean): RealReadFacts {
        if (json.isNullOrBlank()) {
            return RealReadFacts(
                amount = false,
                direction = false,
                ending = false,
                date = false,
                shop = false,
                notPayment = false,
                otp = false,
                bigText = hasBigText,
            )
        }
        return runCatching {
            val obj = JSONObject(json)
            RealReadFacts(
                amount = !obj.isNull("amount"),
                direction = !obj.isNull("direction"),
                ending = !obj.isNull("accountLast4"),
                date = !obj.isNull("date"),
                shop = !obj.isNull("merchant"),
                notPayment = obj.optBoolean("notPayment", false),
                otp = obj.optBoolean("otp", false),
                bigText = hasBigText,
            )
        }.getOrElse {
            RealReadFacts(
                amount = false,
                direction = false,
                ending = false,
                date = false,
                shop = false,
                notPayment = false,
                otp = false,
                bigText = hasBigText,
            )
        }
    }
}

object JsonEquality {
    fun equals(actualJson: String, expectedJson: String): Boolean {
        return runCatching {
            val a = JSONObject(actualJson)
            val b = JSONObject(expectedJson)
            jsonObjectEquals(a, b)
        }.getOrDefault(false)
    }

    private fun jsonObjectEquals(a: JSONObject, b: JSONObject): Boolean {
        if (a.length() != b.length()) return false
        val keys = a.keys()
        while (keys.hasNext()) {
            val k = keys.next()
            if (!b.has(k)) return false
            val va = a.opt(k)
            val vb = b.opt(k)
            if (!jsonValueEquals(va, vb)) return false
        }
        return true
    }

    private fun jsonValueEquals(a: Any?, b: Any?): Boolean {
        val aNull = a == null || a === JSONObject.NULL
        val bNull = b == null || b === JSONObject.NULL
        if (aNull || bNull) return aNull && bNull
        if (a is Number && b is Number) {
            return a.toDouble() == b.toDouble() && a.toLong() == b.toLong()
        }
        if (a is JSONObject && b is JSONObject) {
            return jsonObjectEquals(a, b)
        }
        return a == b
    }
}
