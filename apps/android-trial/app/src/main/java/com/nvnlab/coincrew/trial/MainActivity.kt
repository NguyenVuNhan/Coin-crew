package com.nvnlab.coincrew.trial

import android.app.Activity
import android.app.AlertDialog
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import android.widget.Button
import android.widget.TextView
import android.widget.Toast

class MainActivity : Activity() {
    private lateinit var textVersion: TextView
    private lateinit var textAccessState: TextView
    private lateinit var textListenerState: TextView
    private lateinit var textJsSandboxState: TextView
    private lateinit var textTotalEvents: TextView
    private lateinit var textCountsPerApp: TextView

    private val storeListener: () -> Unit = {
        runOnUiThread { renderState() }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        textVersion = findViewById(R.id.textVersion)
        textAccessState = findViewById(R.id.textAccessState)
        textListenerState = findViewById(R.id.textListenerState)
        textJsSandboxState = findViewById(R.id.textJsSandboxState)
        textTotalEvents = findViewById(R.id.textTotalEvents)
        textCountsPerApp = findViewById(R.id.textCountsPerApp)

        findViewById<Button>(R.id.btnOpenNotificationAccess).setOnClickListener {
            openNotificationListenerSettings()
        }
        findViewById<Button>(R.id.btnOpenAppInfo).setOnClickListener {
            openAppInfoSettings()
        }
        findViewById<Button>(R.id.btnCopyReport).setOnClickListener {
            copyReportToClipboard()
        }
        findViewById<Button>(R.id.btnShareReport).setOnClickListener {
            shareReport()
        }
        findViewById<Button>(R.id.btnBatterySettings).setOnClickListener {
            openBatterySettings()
        }
        findViewById<Button>(R.id.btnClearData).setOnClickListener {
            confirmClearData()
        }

        TrialStore.checkDeviceAndAppState(this)
        TrialStore.recordLifecycleEvent(this, TrialEventType.APP_OPENED)
    }

    override fun onStart() {
        super.onStart()
        TrialStore.addChangeListener(storeListener)
    }

    override fun onResume() {
        super.onResume()
        TrialStore.checkDeviceAndAppState(this)
        renderState()
    }

    override fun onStop() {
        super.onStop()
        TrialStore.removeChangeListener(storeListener)
    }

    private fun renderState() {
        val versionName = TrialStore.currentAppVersionName(this)
        val versionCode = TrialStore.currentAppVersionCode(this)
        textVersion.text = getString(R.string.version_fmt, versionName, versionCode)

        val accessOn = TrialStore.isNotificationAccessEnabled(this)
        if (accessOn) {
            textAccessState.setText(R.string.access_state_on)
            textAccessState.setBackgroundResource(R.drawable.bg_badge_on)
            textAccessState.setTextColor(getColor(R.color.probe_jade_dark))
        } else {
            textAccessState.setText(R.string.access_state_off)
            textAccessState.setBackgroundResource(R.drawable.bg_badge_off)
            textAccessState.setTextColor(getColor(R.color.probe_turmeric_text))
        }

        textListenerState.setText(
            if (TrialStore.isListenerConnected) {
                R.string.listener_connected_yes
            } else {
                R.string.listener_connected_no
            },
        )

        textJsSandboxState.setText(
            if (TrialStore.isJsSandboxSupported(this)) {
                R.string.js_sandbox_yes
            } else {
                R.string.js_sandbox_no
            },
        )

        val totalEvents = TrialStore.getTotalEventCount(this)
        textTotalEvents.text = getString(R.string.total_events_fmt, totalEvents)

        val counts = TrialStore.getCountsPerApp(this)
        if (counts.isEmpty()) {
            textCountsPerApp.setText(R.string.counts_empty)
        } else {
            textCountsPerApp.text = counts.joinToString("\n") { item ->
                val name = TrialAppRegistry.displayNameFor(item.pkg)
                getString(R.string.count_row_fmt, name, item.pkg, item.count)
            }
        }
    }

    private fun openNotificationListenerSettings() {
        val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
        runCatching { startActivity(intent) }.onFailure {
            Toast.makeText(this, R.string.toast_open_settings_failed, Toast.LENGTH_LONG).show()
        }
    }

    private fun openAppInfoSettings() {
        val intent = Intent(
            Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
            Uri.fromParts("package", packageName, null),
        )
        runCatching { startActivity(intent) }.onFailure {
            Toast.makeText(this, R.string.toast_open_settings_failed, Toast.LENGTH_LONG).show()
        }
    }

    private fun openBatterySettings() {
        val samsungIntent = Intent("com.samsung.android.sm.ACTION_OPEN_CHECKABLE_LISTACTIVITY").apply {
            setPackage("com.samsung.android.lool")
            putExtra("activity_type", 2)
        }
        val openedSamsung = runCatching { startActivity(samsungIntent) }.isSuccess
        if (!openedSamsung) {
            Toast.makeText(this, R.string.toast_battery_fallback, Toast.LENGTH_LONG).show()
            openAppInfoSettings()
        }
    }

    private fun copyReportToClipboard() {
        val report = TrialStore.buildReport(this)
        val clipboard = getSystemService(ClipboardManager::class.java)
        clipboard?.setPrimaryClip(ClipData.newPlainText(getString(R.string.app_name), report))
        Toast.makeText(this, R.string.toast_copied, Toast.LENGTH_SHORT).show()
    }

    private fun shareReport() {
        val report = TrialStore.buildReport(this)
        val sendIntent = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_SUBJECT, getString(R.string.share_subject))
            putExtra(Intent.EXTRA_TEXT, report)
        }
        startActivity(Intent.createChooser(sendIntent, getString(R.string.share_chooser_title)))
    }

    private fun confirmClearData() {
        AlertDialog.Builder(this)
            .setTitle(R.string.clear_dialog_title)
            .setMessage(R.string.clear_dialog_message)
            .setPositiveButton(R.string.clear_dialog_confirm) { _, _ ->
                TrialStore.clearAllData(this)
                renderState()
                Toast.makeText(this, R.string.toast_cleared, Toast.LENGTH_SHORT).show()
            }
            .setNegativeButton(R.string.clear_dialog_cancel, null)
            .show()
    }
}
