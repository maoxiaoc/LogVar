// SPDX-License-Identifier: AGPL-3.0-only
//! Isolated Android engine. The production listener remains owned by Node.
pub mod blocked;
mod bridge;
pub mod chinese;
pub mod comments;
pub mod pipeline;
pub mod playback;
use axum::{Json, Router, routing::get};
use serde_json::{Value, json};
use std::{
    ffi::c_void,
    io,
    net::Ipv4Addr,
    panic::catch_unwind,
    sync::{Mutex, mpsc},
    thread::{self, JoinHandle},
};
use tokio::{net::TcpListener, runtime::Builder, sync::oneshot};

async fn health() -> Json<Value> {
    Json(json!({"ready": true, "version": env!("CARGO_PKG_VERSION")}))
}

struct Server {
    port: u16,
    shutdown: oneshot::Sender<()>,
    worker: JoinHandle<io::Result<()>>,
}

impl Server {
    fn start(port: u16) -> io::Result<Self> {
        let (shutdown, stop) = oneshot::channel();
        let (ready, bound) = mpsc::sync_channel(1);
        let worker = thread::Builder::new()
            .name("logvar-http".into())
            .spawn(move || {
                Builder::new_current_thread()
                    .enable_all()
                    .build()?
                    .block_on(async {
                        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, port)).await?;
                        let app = Router::new().route("/_logvar/health", get(health));
                        let _ = ready.send(listener.local_addr()?.port());
                        // Dropping this dedicated runtime also cancels idle and incomplete requests.
                        tokio::select! {
                            _ = stop => Ok(()),
                            result = axum::serve(listener, app) => result,
                        }
                    })
            })?;
        match bound.recv() {
            Ok(port) => Ok(Self {
                port,
                shutdown,
                worker,
            }),
            Err(_) => Err(worker
                .join()
                .ok()
                .and_then(Result::err)
                .unwrap_or_else(|| io::Error::other("HTTP worker exited during startup"))),
        }
    }

    fn stop(self) -> io::Result<()> {
        let _ = self.shutdown.send(());
        self.worker
            .join()
            .map_err(|_| io::Error::other("HTTP worker panicked"))?
    }
}

static ENGINE: Mutex<Option<Server>> = Mutex::new(None);

fn start(port: i32) -> i32 {
    let Ok(port) = u16::try_from(port) else {
        return -1;
    };
    if port == 9321 {
        return -1;
    }
    let mut engine = ENGINE.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(server) = engine.as_ref().filter(|s| !s.worker.is_finished()) {
        return if port == 0 || port == server.port {
            i32::from(server.port)
        } else {
            -2
        };
    }
    match Server::start(port) {
        Ok(server) => {
            let actual = server.port;
            *engine = Some(server);
            i32::from(actual)
        }
        Err(e) if e.kind() == io::ErrorKind::AddrInUse => -3,
        Err(_) => -4,
    }
}

fn stop() -> i32 {
    let mut engine = ENGINE.lock().unwrap_or_else(|e| e.into_inner());
    match engine.take().map(Server::stop) {
        Some(Err(_)) => -4,
        _ => 0,
    }
}

// No JVM references cross the thread boundary. jint is a signed 32-bit integer.
#[unsafe(no_mangle)]
pub extern "system" fn Java_app_logvar_RustRuntime_start(
    _env: *mut c_void,
    _class: *mut c_void,
    port: i32,
) -> i32 {
    catch_unwind(|| start(port)).unwrap_or(-4)
}

#[unsafe(no_mangle)]
pub extern "system" fn Java_app_logvar_RustRuntime_stop(
    _env: *mut c_void,
    _class: *mut c_void,
) -> i32 {
    catch_unwind(stop).unwrap_or(-4)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::{Read, Write},
        net::TcpStream,
        time::Duration,
    };

    fn request(port: u16, path: &str) -> String {
        let mut socket = TcpStream::connect((Ipv4Addr::LOCALHOST, port)).unwrap();
        socket
            .set_read_timeout(Some(Duration::from_secs(2)))
            .unwrap();
        write!(
            socket,
            "GET {path} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n"
        )
        .unwrap();
        let mut response = String::new();
        socket.read_to_string(&mut response).unwrap();
        response
    }

    #[test]
    fn health_and_no_player_routes() {
        let server = Server::start(0).unwrap();
        let response = request(server.port, "/_logvar/health");
        assert!(response.starts_with("HTTP/1.1 200"));
        let body = response.split_once("\r\n\r\n").unwrap().1;
        assert_eq!(
            serde_json::from_str::<Value>(body).unwrap(),
            json!({"ready":true,"version":env!("CARGO_PKG_VERSION")})
        );
        assert!(request(server.port, "/api/v2/comment/1").starts_with("HTTP/1.1 404"));
        server.stop().unwrap();
    }

    #[test]
    fn stop_releases_listener_with_partial_request() {
        let server = Server::start(0).unwrap();
        let port = server.port;
        let mut pending = TcpStream::connect((Ipv4Addr::LOCALHOST, port)).unwrap();
        pending.write_all(b"GET /").unwrap();
        server.stop().unwrap();
        Server::start(port).unwrap().stop().unwrap();
    }

    #[test]
    fn concurrent_starts_share_one_worker() {
        let tasks: Vec<_> = (0..8).map(|_| thread::spawn(|| start(0))).collect();
        let port = start(0);
        assert!(port > 0);
        for task in tasks {
            assert_eq!(task.join().unwrap(), port);
        }
        assert_eq!(stop(), 0);
        assert_eq!(stop(), 0);
    }
}
