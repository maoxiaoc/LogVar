package app.logvar;

final class NodeRuntime {
  static { System.loadLibrary("node"); System.loadLibrary("logvar_native"); }
  private static boolean started;
  static synchronized void start(android.content.Context context, Runnable onExit) {
    if (started) return;
    started = true;
    new Thread(() -> {
      try {
        String root = RuntimeAssets.prepare(context).getAbsolutePath();
        start(new String[]{"node", root + "/main.cjs", root, context.getApplicationInfo().nativeLibraryDir});
      } catch (Exception error) {
        android.util.Log.e("Logvar", "Service startup failed: " + error.getClass().getSimpleName());
      }
      finally { onExit.run(); }
    }, "Logvar server").start();
  }
  private static native int start(String[] args);
}
