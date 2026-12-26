"""Run a local Celery/Valkey/PostgreSQL reliability experiment in WSL."""
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time
import uuid

from celery import Celery
from kombu import Connection

ROOT = Path(os.environ.get("ORP_BENCH_ROOT", Path.home() / ".local/share/orp-phase2"))
BIN = ROOT / "runtime/bin"
HERE = Path(__file__).resolve().parent


def main():
    run = Path(tempfile.mkdtemp(prefix="queue-", dir=ROOT))
    data = run / "postgres"
    sockets = run / "sockets"
    sockets.mkdir(mode=0o700)
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    broker = f"redis://127.0.0.1:{port}/0"
    env = dict(os.environ, PGHOST=str(sockets), PGPORT="15433", PGDATABASE="postgres",
               ORP_PSQL=str(BIN / "psql"), ORP_BROKER=broker, PYTHONPATH=str(HERE))
    results = {"broker": "redis://127.0.0.1:<allocated>/0", "concurrency": 1, "tests": {}}
    worker = valkey = None
    pg_started = False

    def command(*args):
        return subprocess.check_output(list(map(str, args)), env=env, text=True, stderr=subprocess.STDOUT).strip()

    def sql(query):
        return command(BIN / "psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-c", query)

    def wait_for(test, seconds=60):
        deadline = time.monotonic() + seconds
        while time.monotonic() < deadline:
            try:
                if test():
                    return
            except (OSError, subprocess.CalledProcessError):
                pass
            time.sleep(0.25)
        raise TimeoutError(f"Timed out; logs in {run}")

    def start_valkey():
        log = (run / "valkey.log").open("a")
        proc = subprocess.Popen([str(BIN / "valkey-server"), "--bind", "127.0.0.1", "--port", str(port),
                                 "--save", "", "--appendonly", "no"], env=env, stdout=log, stderr=subprocess.STDOUT)
        log.close()
        wait_for(lambda: command(BIN / "valkey-cli", "-h", "127.0.0.1", "-p", port, "ping") == "PONG")
        return proc

    def start_worker():
        log = (run / "worker.log").open("a")
        proc = subprocess.Popen([sys.executable, "-m", "celery", "-A", "queue_tasks:app", "worker",
                                 "--pool=prefork", "--concurrency=1", "--loglevel=INFO",
                                 "--without-gossip", "--without-mingle", "--without-heartbeat"],
                                env=env, stdout=log, stderr=subprocess.STDOUT, cwd=HERE)
        log.close()
        return proc

    def stop(proc):
        if proc and proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=20)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()

    def state(job):
        return sql(f"SELECT attempts || ':' || status || ':' || (SELECT count(*) FROM bench_results WHERE run_id='{job}') FROM bench_runs WHERE id='{job}'")

    app = Celery("sender", broker=broker)
    def send(job, crash=False, after_commit=False):
        app.send_task("orp.benchmark.run", args=[job, crash, after_commit], task_id=job)

    try:
        command(BIN / "initdb", "-D", data, "--locale=C", "--encoding=UTF8")
        command(BIN / "pg_ctl", "-D", data, "-l", run / "postgres.log", "-o",
                f"-k {sockets} -p 15433 -c listen_addresses=''", "-w", "start")
        pg_started = True
        results["postgres"] = sql("SELECT version()")
        sql("CREATE TABLE bench_runs(id text PRIMARY KEY, attempts integer NOT NULL, status text NOT NULL);"
            "CREATE TABLE bench_results(run_id text PRIMARY KEY REFERENCES bench_runs(id), value integer NOT NULL);")
        valkey = start_valkey()
        results["valkey"] = command(BIN / "valkey-server", "--version")
        import importlib.metadata
        results["versions"] = {n: importlib.metadata.version(n) for n in ("celery", "kombu", "redis")}
        for scheme in ("redis", "valkey"):
            try:
                with Connection(f"{scheme}://127.0.0.1:{port}/0", connect_timeout=2) as conn:
                    conn.ensure_connection(max_retries=0)
                results["tests"][f"scheme_{scheme}"] = "CONNECTED"
            except Exception as exc:
                results["tests"][f"scheme_{scheme}"] = f"{type(exc).__name__}: {exc}"
        worker = start_worker()
        job = uuid.uuid4().hex
        tick = time.monotonic()
        send(job)
        wait_for(lambda: state(job) == "1:DONE:1")
        results["tests"]["normal"] = {"state": state(job), "elapsed_s": time.monotonic() - tick}
        duplicate = uuid.uuid4().hex
        send(duplicate)
        send(duplicate)
        wait_for(lambda: state(duplicate) == "2:DONE:1")
        results["tests"]["duplicate"] = state(duplicate)
        crash = uuid.uuid4().hex
        tick = time.monotonic()
        send(crash, True)
        wait_for(lambda: state(crash) == "2:DONE:1", 90)
        results["tests"]["worker_child_crash_redelivery"] = {"state": state(crash), "elapsed_s": time.monotonic() - tick}
        committed = uuid.uuid4().hex
        send(committed, after_commit=True)
        wait_for(lambda: state(committed) == "2:DONE:1", 90)
        results["tests"]["crash_after_commit_redelivery"] = state(committed)
        stop(worker)
        worker = start_worker()
        restarted = uuid.uuid4().hex
        send(restarted)
        wait_for(lambda: state(restarted) == "1:DONE:1")
        results["tests"]["worker_restart"] = state(restarted)
        stop(valkey)
        time.sleep(2)
        valkey = start_valkey()
        reconnected = uuid.uuid4().hex
        send(reconnected)
        wait_for(lambda: state(reconnected) == "1:DONE:1", 90)
        results["tests"]["broker_restart_reconnect"] = state(reconnected)
        results["passed"] = True
    finally:
        stop(worker)
        stop(valkey)
        if pg_started:
            command(BIN / "pg_ctl", "-D", data, "-m", "fast", "-w", "stop")
        (run / "results.json").write_text(json.dumps(results, indent=2) + "\n")
        print(json.dumps(results, indent=2), flush=True)
        print(f"Local logs: {run}", flush=True)


if __name__ == "__main__":
    main()
