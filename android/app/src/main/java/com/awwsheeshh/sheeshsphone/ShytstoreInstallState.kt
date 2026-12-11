package com.awwsheeshh.sheeshsphone

import android.content.pm.PackageInstaller

/** Last Shytstore install session outcome, shared between the commit callback and the web layer. */
object ShytstoreInstallState {
    data class Snapshot(val sessionId: Int, val packageName: String, val status: Int, val message: String, val at: Long)

    private val lock = Any()
    private var last: Snapshot? = null

    fun begin(sessionId: Int, packageName: String) {
        synchronized(lock) {
            last = Snapshot(sessionId, packageName, PackageInstaller.STATUS_PENDING_USER_ACTION, "Waiting for Android to confirm the install", System.currentTimeMillis())
        }
    }

    fun record(sessionId: Int, packageName: String, status: Int, message: String) {
        synchronized(lock) {
            val name = packageName.ifBlank { last?.packageName.orEmpty() }
            last = Snapshot(sessionId, name, status, message, System.currentTimeMillis())
        }
    }

    fun get(sessionId: Int): Snapshot? = synchronized(lock) {
        val snapshot = last ?: return null
        if (sessionId < 0 || snapshot.sessionId == sessionId) snapshot else null
    }
}
