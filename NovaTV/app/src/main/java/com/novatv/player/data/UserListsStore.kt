package com.novatv.player.data

import android.content.Context
import com.novatv.player.core.AtomicFiles
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/** Favorites, recents, broken-channel marks and custom channel order (all keyed by Channel.key). */
class UserListsStore(context: Context) {
    private val listsFile = File(context.filesDir, "lists.json")
    private val orderFile = File(context.filesDir, "order.json")
    private val editsFile = File(context.filesDir, "edits.json")

    class Lists(val favorites: List<String>, val recents: List<String>, val broken: Set<String>)

    /** Channel and category edits persisted across restarts (all keyed by Channel.key or raw group name). */
    class Edits(
        val hidden: Set<String> = emptySet(),
        val renamed: Map<String, String> = emptyMap(),
        val hiddenGroups: Set<String> = emptySet(),
        val groupOrder: List<String> = emptyList(),
        val lockedGroups: Set<String> = emptySet(),
        val lockedChannels: Set<String> = emptySet(),
        val channelAspects: Map<String, Int> = emptyMap(),
    )

    @Synchronized
    fun loadLists(): Lists {
        val text = AtomicFiles.readText(listsFile) ?: return Lists(emptyList(), emptyList(), emptySet())
        return runCatching {
            val o = JSONObject(text)
            Lists(
                favorites = o.optJSONArray("favorites").toStringList(),
                recents = o.optJSONArray("recents").toStringList(),
                broken = o.optJSONArray("broken").toStringList().toSet(),
            )
        }.getOrDefault(Lists(emptyList(), emptyList(), emptySet()))
    }

    @Synchronized
    fun saveLists(favorites: List<String>, recents: List<String>, broken: Set<String>) {
        val o = JSONObject()
            .put("favorites", JSONArray(favorites))
            .put("recents", JSONArray(recents))
            .put("broken", JSONArray(broken.toList()))
        AtomicFiles.writeText(listsFile, o.toString())
    }

    @Synchronized
    fun loadOrder(): List<String> {
        val text = AtomicFiles.readText(orderFile) ?: return emptyList()
        return runCatching { JSONArray(text).toStringList() }.getOrDefault(emptyList())
    }

    @Synchronized
    fun saveOrder(keys: List<String>) {
        if (keys.isEmpty()) {
            orderFile.delete()
        } else {
            AtomicFiles.writeText(orderFile, JSONArray(keys).toString())
        }
    }

    @Synchronized
    fun loadEdits(): Edits {
        val text = AtomicFiles.readText(editsFile) ?: return Edits()
        return runCatching {
            val o = JSONObject(text)
            val names = HashMap<String, String>()
            o.optJSONObject("renamed")?.let { r -> r.keys().forEach { k -> r.optString(k).takeIf { it.isNotBlank() }?.let { names[k] = it } } }
            val aspects = HashMap<String, Int>()
            o.optJSONObject("aspects")?.let { a -> a.keys().forEach { k -> aspects[k] = a.optInt(k, 0).coerceIn(0, 2) } }
            Edits(
                hidden = o.optJSONArray("hidden").toStringList().toSet(),
                renamed = names,
                hiddenGroups = o.optJSONArray("hiddenGroups").toRawStringList().toSet(),
                groupOrder = o.optJSONArray("groupOrder").toRawStringList(),
                lockedGroups = o.optJSONArray("lockedGroups").toRawStringList().toSet(),
                lockedChannels = o.optJSONArray("lockedChannels").toStringList().toSet(),
                channelAspects = aspects,
            )
        }.getOrDefault(Edits())
    }

    @Synchronized
    fun saveEdits(edits: Edits) {
        if (edits.hidden.isEmpty() && edits.renamed.isEmpty() && edits.hiddenGroups.isEmpty() &&
            edits.groupOrder.isEmpty() && edits.lockedGroups.isEmpty() && edits.lockedChannels.isEmpty() &&
            edits.channelAspects.isEmpty()
        ) {
            editsFile.delete()
            return
        }
        val r = JSONObject()
        edits.renamed.forEach { (k, v) -> r.put(k, v) }
        val a = JSONObject()
        edits.channelAspects.forEach { (k, v) -> a.put(k, v) }
        val root = JSONObject()
            .put("hidden", JSONArray(edits.hidden.toList()))
            .put("renamed", r)
            .put("hiddenGroups", JSONArray(edits.hiddenGroups.toList()))
            .put("groupOrder", JSONArray(edits.groupOrder))
            .put("lockedGroups", JSONArray(edits.lockedGroups.toList()))
            .put("lockedChannels", JSONArray(edits.lockedChannels.toList()))
            .put("aspects", a)
        AtomicFiles.writeText(editsFile, root.toString())
    }

    /** Retains empty-string entries because uncategorized channels use group "". */
    private fun JSONArray?.toRawStringList(): List<String> {
        if (this == null) return emptyList()
        val out = ArrayList<String>(length())
        for (i in 0 until length()) out.add(optString(i))
        return out
    }

    private fun JSONArray?.toStringList(): List<String> {
        if (this == null) return emptyList()
        val out = ArrayList<String>(length())
        for (i in 0 until length()) optString(i).takeIf { it.isNotEmpty() }?.let { out.add(it) }
        return out
    }
}
