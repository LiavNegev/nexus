package io.github.liavnegev.nexus.ui.modules.shopping

import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import io.github.liavnegev.nexus.data.ApiException
import io.github.liavnegev.nexus.data.UnauthorizedException
import io.github.liavnegev.nexus.data.repo.ShoppingData
import io.github.liavnegev.nexus.data.repo.ShoppingRepository
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

enum class ShopError { NameTaken, Failed, Network }

internal fun shopError(e: Exception): ShopError = when {
    e is ApiException && e.status == 409 -> ShopError.NameTaken
    e is ApiException -> ShopError.Failed
    else -> ShopError.Network
}

/** The screen's state: the server's list, check-offs waiting to be sent, and one running change. */
@Stable
class ShoppingModel(private val scope: CoroutineScope, private val repo: ShoppingRepository) {
    private var server by mutableStateOf<ShoppingData?>(null)
    var offlineSinceMs by mutableStateOf<Long?>(null)
        private set
    var loading by mutableStateOf(false)
        private set
    var loadFailed by mutableStateOf(false)
        private set
    var busy by mutableStateOf(false)
        private set
    var error by mutableStateOf<ShopError?>(null)
    val pending = mutableStateListOf<PendingOp>()
    private var flushing = false

    /** What to draw: the server's list with the queued check-offs on top. */
    val data: ShoppingData? get() = server?.let { ShoppingLogic.applyPending(it, pending.toList()) }

    fun refresh() {
        if (loading) return
        scope.launch {
            loading = true
            try {
                val l = repo.load()
                server = l.value
                offlineSinceMs = l.offlineSinceMs
                loadFailed = false
            } catch (e: CancellationException) {
                throw e
            } catch (e: UnauthorizedException) {
                // The controller already moved the user to sign-in.
            } catch (e: Exception) {
                loadFailed = true
            } finally {
                loading = false
            }
        }
    }

    /** Check, uncheck, add to or remove from the list. Shows at once, syncs in the background. */
    fun setItemState(id: String, state: String) {
        val next = ShoppingLogic.enqueue(pending.toList(), id, state)
        pending.clear()
        pending.addAll(next)
        flush()
    }

    /** Sends queued check-offs one by one; stops at the first network failure and is retried by the screen. */
    fun flush() {
        if (flushing || pending.isEmpty()) return
        flushing = true
        scope.launch {
            try {
                while (pending.isNotEmpty()) {
                    val op = pending.first()
                    try {
                        server = repo.setState(op.id, op.state)
                        offlineSinceMs = null
                    } catch (e: CancellationException) {
                        throw e
                    } catch (e: UnauthorizedException) {
                        break
                    } catch (e: ApiException) {
                        // The server said no (item deleted meanwhile): the change is done with.
                    } catch (e: Exception) {
                        break // offline: keep the queue
                    }
                    pending.remove(op)
                }
            } finally {
                flushing = false
            }
        }
    }

    /** Any other change. Needs a connection; [onDone] gets true when it worked. */
    fun run(onDone: (Boolean) -> Unit = {}, block: suspend ShoppingRepository.() -> ShoppingData) {
        scope.launch {
            busy = true
            error = null
            try {
                server = repo.block()
                offlineSinceMs = null
                onDone(true)
            } catch (e: CancellationException) {
                throw e
            } catch (e: UnauthorizedException) {
                onDone(false)
            } catch (e: Exception) {
                error = shopError(e)
                onDone(false)
            } finally {
                busy = false
            }
        }
    }
}
