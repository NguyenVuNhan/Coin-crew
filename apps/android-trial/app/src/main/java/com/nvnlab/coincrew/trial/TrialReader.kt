package com.nvnlab.coincrew.trial

import android.content.Context
import org.json.JSONObject

sealed interface ReadOutput {
    data class Success(val json: String, val ms: Long, val retried: Boolean) : ReadOutput
    data class Failure(val errorClass: String, val ms: Long, val retried: Boolean) : ReadOutput
}

interface TrialReader {
    fun isSupported(): Boolean
    fun read(inputJson: String): ReadOutput
}

object TrialReaderFactory {
    fun create(@Suppress("UNUSED_PARAMETER") context: Context): TrialReader = StubTrialReader
}

object StubTrialReader : TrialReader {
    override fun isSupported(): Boolean = false

    override fun read(inputJson: String): ReadOutput =
        ReadOutput.Failure(errorClass = "NotImplemented", ms = 0L, retried = false)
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
