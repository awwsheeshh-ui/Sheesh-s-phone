package com.awwsheeshh.sheeshsphone

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class RumiReminderActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action ?: return
        if (action != ACTION_SNOOZE && action != ACTION_DISMISS) return
        val account = intent.getStringExtra("account_hash") ?: return
        val id = intent.getStringExtra("reminder_id") ?: return
        val generation = intent.getIntExtra("generation", 0)
        RumiReminderScheduler.handleAction(context, account, id, generation, action)
    }

    companion object {
        const val ACTION_SNOOZE = "com.awwsheeshh.sheeshsphone.RUMI_REMINDER_SNOOZE"
        const val ACTION_DISMISS = "com.awwsheeshh.sheeshsphone.RUMI_REMINDER_DISMISS"
    }
}
