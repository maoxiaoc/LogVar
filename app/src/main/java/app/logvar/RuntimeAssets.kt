package app.logvar

import android.content.Context
import java.io.File
import java.io.RandomAccessFile

internal object RuntimeAssets {
    // The activity and the boot-started service run in different processes.
    @Synchronized @JvmStatic
    fun prepare(context: Context): File {
        val root = File(context.filesDir, "nodejs-project")
        val revision = context.packageManager.getPackageInfo(context.packageName, 0).lastUpdateTime.toString()
        val marker = File(root, ".asset-revision")
        RandomAccessFile(File(context.filesDir, ".runtime-assets.lock"), "rw").use { lock ->
            lock.channel.lock().use {
                val dependencies = File(root, "node_modules")
                if (marker.isFile && marker.readText() == revision && dependencies.isDirectory &&
                    File(root, "main.cjs").isFile && File(root, "package.json").isFile &&
                    File(root, "danmu_api/server.js").isFile) return root

                // Only packaged files are updated. Keep config, tokens, control and caches.
                val staged = File(context.filesDir, "node_modules.staging")
                check(staged.deleteRecursively()) { "无法清理服务临时文件" }
                copy(context, "nodejs-project/node_modules", staged)
                check(!marker.exists() || marker.delete()) { "无法更新服务版本标记" }
                val files = checkNotNull(context.assets.list("nodejs-project"))
                for (name in files) {
                    if (name != "node_modules") copy(context, "nodejs-project/$name", File(root, name))
                }
                check(dependencies.deleteRecursively() && staged.renameTo(dependencies)) { "无法更新服务依赖" }
                marker.writeText(revision)
            }
        }
        return root
    }

    private fun copy(context: Context, from: String, to: File) {
        val entries = checkNotNull(context.assets.list(from))
        if (entries.isEmpty()) {
            to.parentFile?.mkdirs()
            context.assets.open(from).use { input -> to.outputStream().use { input.copyTo(it) } }
        } else {
            to.mkdirs()
            entries.forEach { copy(context, "$from/$it", File(to, it)) }
        }
    }
}
