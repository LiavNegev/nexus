package io.github.liavnegev.nexus

import io.github.liavnegev.nexus.platform.KeyValueStore

class FakeStore : KeyValueStore {
    val map = mutableMapOf<String, String>()
    override fun get(key: String) = map[key]
    override fun put(key: String, value: String) { map[key] = value }
    override fun remove(key: String) { map.remove(key) }
    override fun clear() = map.clear()
}
