//! Replaces pm2 in the single-container deployment.
//!
//! nginx keeps talking to :3000 (backend) and :4200 (frontend), but those ports
//! belong to this process. It starts the Node app behind a port when a
//! connection arrives, copies bytes both ways, and stops the app once no bytes
//! have moved for IDLE_TIMEOUT_SECONDS. The orchestrator publishes the
//! scheduled posts, so it always runs.

use std::process::{ExitStatus, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::process::{Child, Command};
use tokio::signal::unix::{signal, SignalKind};
use tokio::sync::{watch, Mutex};
use tokio::time::{sleep, timeout};

const START_TIMEOUT: Duration = Duration::from_secs(120);
const STOP_TIMEOUT: Duration = Duration::from_secs(25);

struct App {
    name: &'static str,
    dir: String,
    command: String,
    /// Where the Node app listens. Not used by the orchestrator.
    port: u16,
    child: Mutex<Option<Child>>,
    epoch: Instant,
    last_activity: AtomicU64,
}

impl App {
    fn new(name: &'static str, dir: &str, command: &str, port: u16) -> Arc<Self> {
        let var = |suffix: &str, default: &str| {
            std::env::var(format!("{}_{suffix}", name.to_uppercase()))
                .unwrap_or_else(|_| default.to_string())
        };
        Arc::new(App {
            name,
            dir: var("DIR", dir),
            command: var("COMMAND", command),
            port,
            child: Mutex::new(None),
            epoch: Instant::now(),
            last_activity: AtomicU64::new(0),
        })
    }

    fn touch(&self) {
        self.last_activity
            .store(self.epoch.elapsed().as_millis() as u64, Ordering::Relaxed);
    }

    fn idle_for(&self) -> Duration {
        let last = Duration::from_millis(self.last_activity.load(Ordering::Relaxed));
        self.epoch.elapsed().saturating_sub(last)
    }

    fn spawn(&self) -> std::io::Result<Child> {
        let mut parts = self.command.split_whitespace();
        let program = parts.next().unwrap_or("node");
        let mut command = Command::new(program);
        command
            .args(parts)
            .current_dir(&self.dir)
            .stdin(Stdio::null())
            // its own group, so a stop reaches everything the app started
            .process_group(0)
            .kill_on_drop(true);
        if self.port != 0 {
            command.env("PORT", self.port.to_string());
        }
        command.spawn()
    }

    /// Connect to the app, starting it when it is not running. The lock is held
    /// while it boots: requests that arrive together share one start, and a stop
    /// can't run in the middle.
    async fn connect(&self) -> std::io::Result<TcpStream> {
        let mut child = self.child.lock().await;
        self.touch();
        let running = match child.as_mut() {
            Some(c) => c.try_wait()?.is_none(),
            None => false,
        };
        if running {
            drop(child);
            return TcpStream::connect(("127.0.0.1", self.port)).await;
        }

        let started = Instant::now();
        println!("[supervisor] {} starting", self.name);
        *child = Some(self.spawn()?);
        loop {
            if let Ok(stream) = TcpStream::connect(("127.0.0.1", self.port)).await {
                println!(
                    "[supervisor] {} ready in {:.1}s",
                    self.name,
                    started.elapsed().as_secs_f32()
                );
                self.touch();
                return Ok(stream);
            }
            if let Some(status) = child.as_mut().and_then(|c| c.try_wait().ok().flatten()) {
                *child = None;
                return Err(std::io::Error::other(format!("exited on start: {status}")));
            }
            if started.elapsed() > START_TIMEOUT {
                stop(self.name, child.take()).await;
                return Err(std::io::Error::other("did not listen in time"));
            }
            sleep(Duration::from_millis(100)).await;
        }
    }

    async fn stop_if_idle(&self, limit: Duration) {
        if self.idle_for() < limit {
            return;
        }
        let mut child = self.child.lock().await;
        // a request may have come in while waiting for the lock
        if child.is_some() && self.idle_for() >= limit {
            println!("[supervisor] {} idle, stopping. memory {}", self.name, memory_report());
            stop(self.name, child.take()).await;
        }
    }
}

async fn stop(name: &str, child: Option<Child>) {
    let Some(mut child) = child else { return };
    let Some(pid) = child.id().map(|p| p as i32) else { return };
    unsafe { libc::kill(-pid, libc::SIGTERM) };
    if timeout(STOP_TIMEOUT, child.wait()).await.is_err() {
        println!("[supervisor] {name} did not stop in time, killing it");
    }
    unsafe { libc::kill(-pid, libc::SIGKILL) };
    let _ = child.wait().await;
}

/// One direction of a connection. Passes the end of the stream on, so half
/// closed connections keep working.
async fn pump<R, W>(mut from: R, mut to: W, app: &App) -> std::io::Result<()>
where
    R: AsyncRead + Unpin,
    W: AsyncWrite + Unpin,
{
    let mut buffer = vec![0u8; 16 * 1024];
    loop {
        let read = from.read(&mut buffer).await?;
        if read == 0 {
            return to.shutdown().await;
        }
        app.touch();
        to.write_all(&buffer[..read]).await?;
    }
}

async fn handle(app: Arc<App>, mut client: TcpStream) {
    let upstream = match app.connect().await {
        Ok(stream) => stream,
        Err(err) => {
            println!("[supervisor] {} unavailable: {err}", app.name);
            let _ = client
                .write_all(b"HTTP/1.1 503 Service Unavailable\r\nRetry-After: 10\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
                .await;
            return;
        }
    };
    let _ = client.set_nodelay(true);
    let _ = upstream.set_nodelay(true);
    let (client_read, client_write) = client.into_split();
    let (upstream_read, upstream_write) = upstream.into_split();
    let _ = tokio::try_join!(
        pump(client_read, upstream_write, &app),
        pump(upstream_read, client_write, &app)
    );
}

async fn serve(app: Arc<App>, listener: TcpListener) {
    loop {
        match listener.accept().await {
            Ok((client, _)) => {
                tokio::spawn(handle(app.clone(), client));
            }
            Err(err) => {
                println!("[supervisor] accept failed: {err}");
                sleep(Duration::from_millis(100)).await;
            }
        }
    }
}

/// Runs an app for as long as the container lives, restarting it with a growing
/// delay when it exits.
async fn keep_running(app: Arc<App>, mut stopping: watch::Receiver<bool>) {
    let mut delay = Duration::from_secs(1);
    loop {
        let started = Instant::now();
        println!("[supervisor] {} starting", app.name);
        match app.spawn() {
            Ok(mut child) => {
                let exited: Option<std::io::Result<ExitStatus>> = tokio::select! {
                    status = child.wait() => Some(status),
                    _ = stopping.wait_for(|s| *s) => None,
                };
                match exited {
                    Some(status) => println!("[supervisor] {} exited: {status:?}", app.name),
                    None => return stop(app.name, Some(child)).await,
                }
            }
            Err(err) => println!("[supervisor] {} failed to start: {err}", app.name),
        }
        if started.elapsed() > Duration::from_secs(60) {
            delay = Duration::from_secs(1);
        }
        tokio::select! {
            _ = sleep(delay) => {}
            _ = stopping.wait_for(|s| *s) => return,
        }
        delay = (delay * 2).min(Duration::from_secs(30));
    }
}

/// Resident memory of every process, by name, so the logs show what is left.
fn memory_report() -> String {
    let mut rows = vec![];
    for entry in std::fs::read_dir("/proc").into_iter().flatten().flatten() {
        let path = entry.path();
        let Ok(status) = std::fs::read_to_string(path.join("status")) else { continue };
        let field = |key: &str| {
            status
                .lines()
                .find_map(|l| l.strip_prefix(key))
                .map(|v| v.trim().to_string())
        };
        let (Some(name), Some(rss)) = (field("Name:"), field("VmRSS:")) else { continue };
        let kb: u64 = rss.split_whitespace().next().and_then(|n| n.parse().ok()).unwrap_or(0);
        let cwd = std::fs::read_link(path.join("cwd")).unwrap_or_default();
        let app = cwd.file_name().and_then(|n| n.to_str()).unwrap_or("/").to_string();
        rows.push((kb, format!("{name}({app})={}MB", kb / 1024)));
    }
    rows.sort_by(|a, b| b.0.cmp(&a.0));
    rows.into_iter().take(6).map(|r| r.1).collect::<Vec<_>>().join(" ")
}

fn seconds(name: &str, default: u64) -> Duration {
    let value = std::env::var(name).ok().and_then(|v| v.parse().ok());
    Duration::from_secs(value.unwrap_or(default))
}

#[tokio::main(flavor = "current_thread")]
async fn main() -> std::io::Result<()> {
    let idle = seconds("IDLE_TIMEOUT_SECONDS", 900);
    let node = "node --experimental-require-module";
    let backend = App::new(
        "backend",
        "/app/apps/backend",
        &format!("{node} ./dist/apps/backend/src/main.js"),
        3100,
    );
    let frontend = App::new(
        "frontend",
        "/app/apps/frontend",
        "node ../../node_modules/next/dist/bin/next start -p 4300",
        4300,
    );
    let orchestrator = App::new(
        "orchestrator",
        "/app/apps/orchestrator",
        &format!("{node} ./dist/apps/orchestrator/src/main.js"),
        0,
    );

    let backend_port = std::env::var("PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(3000);
    let (stop_all, stopping) = watch::channel(false);
    let jobs = tokio::spawn(keep_running(orchestrator, stopping));
    for (app, port) in [(&backend, backend_port), (&frontend, 4200u16)] {
        // IPv4 and IPv6: nginx resolves localhost to both
        let listener = TcpListener::bind(("::", port)).await?;
        tokio::spawn(serve(app.clone(), listener));
    }

    // The backend registers the recurring workflows when it boots, so every
    // deploy starts it once.
    let boot = backend.clone();
    tokio::spawn(async move {
        if let Err(err) = boot.connect().await {
            println!("[supervisor] backend unavailable: {err}");
        }
    });

    tokio::spawn(async {
        loop {
            sleep(seconds("MEMORY_REPORT_SECONDS", 900)).await;
            println!("[supervisor] memory {}", memory_report());
        }
    });

    let mut sigterm = signal(SignalKind::terminate())?;
    let mut sigint = signal(SignalKind::interrupt())?;
    loop {
        tokio::select! {
            _ = sigterm.recv() => break,
            _ = sigint.recv() => break,
            _ = sleep(Duration::from_secs(1).max(idle / 30)) => {
                tokio::join!(backend.stop_if_idle(idle), frontend.stop_if_idle(idle));
            }
        }
    }

    println!("[supervisor] stopping");
    let _ = stop_all.send(true);
    let halt = |app: Arc<App>| async move { stop(app.name, app.child.lock().await.take()).await };
    let _ = tokio::join!(jobs, halt(backend), halt(frontend));
    Ok(())
}
