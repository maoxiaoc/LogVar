package app.logvar

import android.content.Context
import android.content.Intent
import java.net.HttpURLConnection
import java.net.URL

internal object ServiceLifecycle {
    private enum class Status { STOPPED, OURS, OTHER }
    fun running(): Boolean = probe() == Status.OURS

    private fun probe(): Status {
        val connection = URL("http://127.0.0.1:9321/_logvar/health").openConnection() as HttpURLConnection
        return try {
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 300
            connection.readTimeout = 300
            if (connection.responseCode == 200 &&
                connection.getHeaderField("X-Logvar-Edition") == "rust" &&
                connection.inputStream.bufferedReader().use { it.readLine()?.contains("\"ready\":true") == true }
            ) Status.OURS else Status.OTHER
        } catch (_: Exception) { Status.STOPPED } finally { connection.disconnect() }
    }

    fun setRunning(context: Context, value: Boolean) {
        if (value) check(probe() != Status.OTHER) { "端口 9321 已占用，请先停止另一版服务" }
        val intent = Intent(context, ServerService::class.java)
        if (value) context.startForegroundService(intent) else context.stopService(intent)
        // Bounded readiness checks only during a user-requested transition; no idle polling.
        repeat(if (value) 100 else 30) {
            if (running() == value) return
            Thread.sleep(100)
        }
        if (value) context.stopService(intent)
        error(if (value) "服务启动超时，请重试" else "服务尚未停止，请重试")
    }
}
