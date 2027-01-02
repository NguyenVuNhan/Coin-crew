package com.nvnlab.coincrew.trial

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

data class TrialCase(
    val index: Int,
    val id: String,
    val inputJson: String,
    val expectedJson: String,
)

object TrialCaseLoader {
    fun loadFromAssets(context: Context): List<TrialCase> {
        val raw = context.assets.open("cases.json").bufferedReader(Charsets.UTF_8).use { it.readText() }
        return parseCasesJson(raw)
    }

    /** Tag of a phone test message (S1_1..S6_5) -> Node's result for that message. */
    fun loadTestsFromAssets(context: Context): Map<String, String> {
        val raw = context.assets.open("tests.json").bufferedReader(Charsets.UTF_8).use { it.readText() }
        val obj = JSONObject(raw)
        return obj.keys().asSequence().associateWith { obj.getString(it) }
    }

    fun parseCasesJson(raw: String): List<TrialCase> {
        val arr = JSONArray(raw)
        val out = ArrayList<TrialCase>(arr.length())
        for (i in 0 until arr.length()) {
            val obj = arr.getJSONObject(i)
            out.add(
                TrialCase(
                    index = obj.getInt("index"),
                    id = obj.getString("id"),
                    inputJson = obj.getJSONObject("input").toString(),
                    expectedJson = obj.getString("expectedJson"),
                ),
            )
        }
        return out
    }
}
