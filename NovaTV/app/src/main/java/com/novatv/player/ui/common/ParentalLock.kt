package com.novatv.player.ui.common

import android.content.Context
import com.novatv.player.AppGraph
import com.novatv.player.R
import com.novatv.player.data.Channel

/** In-memory session unlock gate for channels/categories protected by the 4-digit parental PIN. */
object ParentalLock {
    private val unlocked = HashSet<String>()

    fun clearSession() {
        unlocked.clear()
    }

    fun guard(context: Context, ch: Channel, onWrong: (String) -> Unit, onAllowed: () -> Unit) {
        val pin = AppGraph.settings.parentalPin
        if (pin.isEmpty() || !AppGraph.channels.isChannelLocked(ch) || ch.key in unlocked) {
            onAllowed()
            return
        }
        verifyPin(context, context.getString(R.string.parental_enter_title, ch.name), onWrong) {
            unlocked.add(ch.key)
            onAllowed()
        }
    }

    fun verifyPin(context: Context, title: String, onWrong: (String) -> Unit, onMatch: () -> Unit) {
        val pin = AppGraph.settings.parentalPin
        if (pin.isEmpty()) {
            onMatch()
            return
        }
        TvDialog.input(context, title, "", hint = "••••", numeric = true) { entered ->
            if (entered == pin) onMatch() else onWrong(context.getString(R.string.parental_wrong))
        }
    }
}
