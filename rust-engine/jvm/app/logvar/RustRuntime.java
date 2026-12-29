// SPDX-License-Identifier: AGPL-3.0-only
package app.logvar;

/** Test harness binding. Keep outside Android production sources until API parity. */
final class RustRuntime {
    static { System.loadLibrary("logvar_engine"); }
    private RustRuntime() {}

    /** 0 requests an ephemeral port. Returns the bound port or a negative error. */
    static native int start(int port);
    static native int stop();
}
