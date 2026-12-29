// SPDX-License-Identifier: AGPL-3.0-only
package app.logvar;

import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.URL;
import java.nio.charset.StandardCharsets;

public final class RuntimeCheck {
    private static void check(boolean condition) {
        if (!condition) throw new AssertionError();
    }

    public static void main(String[] args) throws Exception {
        try {
            check(RustRuntime.start(-1) == -1);
            check(RustRuntime.start(65536) == -1);
            check(RustRuntime.start(9321) == -1);
            int port;
            try (var socket = new ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"))) {
                port = socket.getLocalPort();
                check(RustRuntime.start(port) == -3);
            }
            for (int i = 0; i < 5; i++) {
                check(RustRuntime.start(port) == port);
                check(RustRuntime.start(0) == port);
                check(RustRuntime.start(port == 8000 ? 8001 : 8000) == -2);
                var connection = (HttpURLConnection) new URL(
                    "http://127.0.0.1:" + port + "/_logvar/health").openConnection();
                try {
                    connection.setConnectTimeout(1000);
                    connection.setReadTimeout(1000);
                    check(connection.getResponseCode() == 200);
                    try (var stream = connection.getInputStream()) {
                        check(new String(stream.readAllBytes(), StandardCharsets.UTF_8)
                            .contains("\"ready\":true"));
                    }
                } finally { connection.disconnect(); }
                check(RustRuntime.stop() == 0);
            }
        } finally { check(RustRuntime.stop() == 0); }
        System.out.println("JNI lifecycle passed");
    }
}
