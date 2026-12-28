#!/usr/bin/env python3
"""Isolated PostgreSQL + Valkey recovery benchmark for ORP Phase 2 pending queue cases.

Tests the three pending acceptance scenarios recorded in results/queue-report.md using
ONLY Python stdlib + local PostgreSQL (initdb/pg_ctl/psql) + local Valkey (valkey-server):

  1. DB-commit vs. broker-publish failure recovery (durable outbox + reconciliation sweep
     re-publishing the same run_id and idempotency_key).
  2. Atomic QUEUED state guard on worker claim + duplicate deliveries (both before and
     after COMPLETED), plus client Idempotency-Key replay, ensuring zero duplicate
     PlanningRun, PlanVersion, Approval, or KPI effects and no claim_attempts drift.
  3. Queued message across Valkey restart:
       (a) AOF persistence enabled: queued message survives restart and executes once.
       (b) Nonpersistent broker loss: queued message is dropped on restart and recovered
           by the stale-QUEUED reconciliation sweep with the same run_id/idempotency_key.

NOTE: When Celery/Kombu/redis-py are not installed in this environment, this script uses
a minimal stdlib TCP RESP client talking directly to real valkey-server and reports the
exact transport explicitly so results are never misrepresented as Celery/Kombu evidence.
"""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import shlex
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import uuid


class RespClient:
    """Minimal synchronous RESP2 TCP client (stdlib only) for real valkey-server."""

    def __init__(self, host: str, port: int, timeout: float = 5.0):
        self.host = host
        self.port = port
        self.timeout = timeout

    def _encode(self, *parts: str) -> bytes:
        out = [f"*{len(parts)}\r\n".encode("ascii")]
        for part in parts:
            data = part.encode("utf-8")
            out.append(f"${len(data)}\r\n".encode("ascii") + data + b"\r\n")
        return b"".join(out)

    def _read_line(self, rfile) -> bytes:
        line = rfile.readline()
        if not line:
            raise ConnectionError("Unexpected EOF from Valkey")
        return line.rstrip(b"\r\n")

    def _read_value(self, rfile):
        line = self._read_line(rfile)
        prefix, payload = line[:1], line[1:]
        if prefix == b"+":
            return payload.decode("utf-8")
        if prefix == b":":
            return int(payload)
        if prefix == b"$":
            length = int(payload)
            if length == -1:
                return None
            data = rfile.read(length)
            crlf = rfile.read(2)
            if len(data) != length or crlf != b"\r\n":
                raise ConnectionError("Malformed bulk string from Valkey")
            return data.decode("utf-8")
        if prefix == b"*":
            count = int(payload)
            if count == -1:
                return None
            return [self._read_value(rfile) for _ in range(count)]
        if prefix == b"-":
            raise RuntimeError(f"Valkey error: {payload.decode('utf-8', errors='replace')}")
        raise RuntimeError(f"Unexpected RESP prefix: {prefix!r}")

    def cmd(self, *parts: str):
        with socket.create_connection((self.host, self.port), timeout=self.timeout) as sock:
            sock.settimeout(self.timeout)
            sock.sendall(self._encode(*parts))
            with sock.makefile("rb") as rfile:
                return self._read_value(rfile)


def find_pg_bin() -> Path:
    for candidate in (Path("/usr/lib/postgresql/16/bin"), Path("/usr/lib/postgresql/17/bin"),
                      Path("/usr/lib/postgresql/15/bin")):
        if (candidate / "initdb").is_file() and (candidate / "pg_ctl").is_file() and (candidate / "psql").is_file():
            return candidate
    for name in ("initdb", "pg_ctl", "psql"):
        if not shutil.which(name):
            raise FileNotFoundError(f"PostgreSQL binary {name!r} not found")
    return Path(shutil.which("psql")).parent


def free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def sql_literal(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, help="Optional path to write JSON results.")
    parser.add_argument("--keep-logs", action="store_true", help="Keep temporary DB/broker directory.")
    args = parser.parse_args()

    pg_bin = find_pg_bin()
    valkey_bin = shutil.which("valkey-server")
    if not valkey_bin:
        raise FileNotFoundError("valkey-server not found on PATH")

    pg_port = free_port()
    valkey_port = free_port()
    run_dir = Path(tempfile.mkdtemp(prefix="orp-queue-recovery-"))
    pg_data = run_dir / "pgdata"
    pg_sock = run_dir / "pgsock"
    pg_sock.mkdir(mode=0o700)
    vk_dir = run_dir / "valkey"
    vk_dir.mkdir(mode=0o700)

    env = dict(os.environ, PGHOST=str(pg_sock), PGPORT=str(pg_port), PGDATABASE="postgres")
    # If running as root, initdb/pg_ctl refuse to run directly; use postgres user when available.
    run_as_postgres = os.geteuid() == 0
    if run_as_postgres:
        import pwd
        pg_uid = pwd.getpwnam("postgres").pw_uid
        pg_gid = pwd.getpwnam("postgres").pw_gid
        os.chown(run_dir, pg_uid, pg_gid)
        os.chmod(run_dir, 0o755)
        os.chown(pg_sock, pg_uid, pg_gid)
        pg_data.mkdir(mode=0o700)
        os.chown(pg_data, pg_uid, pg_gid)

    def as_pg(cmd_list: list[str]) -> list[str]:
        if run_as_postgres:
            return ["su", "-s", "/bin/sh", "postgres", "-c", shlex.join(cmd_list)]
        return cmd_list

    def exec_cmd(cmd_list: list[str], use_pg_user: bool = False, stdin_text: str | None = None) -> str:
        full = as_pg(cmd_list) if use_pg_user else cmd_list
        return subprocess.check_output(
            full, env=env, text=True, input=stdin_text, stderr=subprocess.STDOUT
        ).strip()

    def sql(query: str) -> str:
        cmd = [str(pg_bin / "psql"), "-X", "-qAt", "-v", "ON_ERROR_STOP=1",
               "-h", str(pg_sock), "-p", str(pg_port), "-d", "postgres"]
        return exec_cmd(cmd, use_pg_user=run_as_postgres, stdin_text=query)

    def wait_for(predicate, timeout: float = 20.0, label: str = "condition"):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            try:
                if predicate():
                    return
            except (OSError, RuntimeError, subprocess.CalledProcessError):
                pass
            time.sleep(0.15)
        raise TimeoutError(f"Timed out waiting for {label}; logs in {run_dir}")

    vk_proc = None
    pg_started = False
    vk = RespClient("127.0.0.1", valkey_port)
    queue_key = "orp:bench:planning_runs"

    def start_valkey(appendonly: bool) -> subprocess.Popen:
        log = (run_dir / "valkey.log").open("a")
        cmd = [valkey_bin, "--bind", "127.0.0.1", "--port", str(valkey_port),
               "--dir", str(vk_dir), "--save", ""]
        if appendonly:
            cmd += ["--appendonly", "yes", "--appendfsync", "always"]
        else:
            cmd += ["--appendonly", "no"]
        proc = subprocess.Popen(cmd, stdout=log, stderr=subprocess.STDOUT)
        log.close()
        wait_for(lambda: vk.cmd("PING") == "PONG", label="valkey PING")
        return proc

    def stop_proc(proc: subprocess.Popen | None):
        if proc and proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()

    def create_run_with_outbox(company_id: str, idempotency_key: str) -> tuple[str, bool]:
        """Atomically persist PlanningRun (QUEUED) + job_outbox; idempotent on (company_id, idempotency_key)."""
        new_id = f"run-{uuid.uuid4().hex[:12]}"
        out = sql(f"""
            WITH ins_run AS (
                INSERT INTO planning_runs(run_id, company_id, idempotency_key, status)
                VALUES ({sql_literal(new_id)}, {sql_literal(company_id)}, {sql_literal(idempotency_key)}, 'QUEUED')
                ON CONFLICT(company_id, idempotency_key) DO NOTHING
                RETURNING run_id
            ),
            ins_outbox AS (
                INSERT INTO job_outbox(run_id, idempotency_key, payload_json)
                SELECT run_id, {sql_literal(idempotency_key)},
                       json_build_object('run_id', run_id, 'idempotency_key', {sql_literal(idempotency_key)})::text
                FROM ins_run
            )
            SELECT COALESCE((SELECT run_id || ':CREATED' FROM ins_run),
                            (SELECT run_id || ':REPLAYED' FROM planning_runs
                             WHERE company_id = {sql_literal(company_id)}
                               AND idempotency_key = {sql_literal(idempotency_key)}));
        """)
        rid, outcome = out.split(":", 1)
        return rid, outcome == "CREATED"

    def reconcile_outbox(stale_after_seconds: int = 0, include_lost_after_publish: bool = False) -> int:
        """Re-publish unsent outbox rows (or stale QUEUED runs if broker lost message) using same run_id/key."""
        if include_lost_after_publish:
            condition = f"""
                r.status = 'QUEUED'
                AND (o.published_at IS NULL
                     OR r.queued_at <= now() - interval '{stale_after_seconds} seconds')
            """
        else:
            condition = "r.status = 'QUEUED' AND o.published_at IS NULL"
        rows = sql(f"""
            SELECT o.run_id || '|' || o.idempotency_key || '|' || o.payload_json
            FROM job_outbox o
            JOIN planning_runs r ON r.run_id = o.run_id
            WHERE {condition}
            ORDER BY o.id;
        """)
        if not rows:
            return 0
        count = 0
        for line in rows.splitlines():
            rid, idem, payload = line.split("|", 2)
            # Publish BEFORE marking broker_enqueued_at so a crash between the two simply re-publishes safely.
            vk.cmd("RPUSH", queue_key, payload)
            sql(f"""
                BEGIN;
                UPDATE job_outbox SET published_at = now(), publish_attempts = publish_attempts + 1
                 WHERE run_id = {sql_literal(rid)};
                UPDATE planning_runs SET broker_enqueued_at = COALESCE(broker_enqueued_at, now())
                 WHERE run_id = {sql_literal(rid)};
                COMMIT;
            """)
            count += 1
        return count

    def worker_process_one() -> dict | None:
        raw = vk.cmd("LPOP", queue_key)
        if raw is None:
            return None
        msg = json.loads(raw)
        rid = msg["run_id"]
        # Atomic QUEUED -> VALIDATING state guard: duplicate or post-COMPLETED deliveries are strict no-ops.
        claimed = sql(f"""
            UPDATE planning_runs
               SET status = 'VALIDATING',
                   claimed_at = now(),
                   claim_attempts = claim_attempts + 1
             WHERE run_id = {sql_literal(rid)}
               AND status = 'QUEUED'
         RETURNING run_id;
        """)
        if not claimed:
            return {"run_id": rid, "action": "IGNORED_BY_ATOMIC_GUARD"}
        sql(f"""
            BEGIN;
            INSERT INTO plan_versions(run_id, version_num, solver_outcome, verification_state)
            VALUES ({sql_literal(rid)}, 1, 'FEASIBLE', 'PASSED')
            ON CONFLICT(run_id, version_num) DO NOTHING;
            INSERT INTO approvals(run_id, version_num, state)
            VALUES ({sql_literal(rid)}, 1, 'PENDING_REVIEW')
            ON CONFLICT(run_id, version_num) DO NOTHING;
            INSERT INTO plan_kpis(run_id, version_num, served_count, unassigned_count, total_distance_m)
            VALUES ({sql_literal(rid)}, 1, 10, 0, 12345)
            ON CONFLICT(run_id, version_num) DO NOTHING;
            UPDATE planning_runs
               SET status = 'COMPLETED',
                   completed_at = now()
             WHERE run_id = {sql_literal(rid)}
               AND status = 'VALIDATING';
            COMMIT;
        """)
        return {"run_id": rid, "action": "COMPLETED"}

    def business_counts(rid: str) -> dict:
        row = sql(f"""
            SELECT r.status || '|' || r.claim_attempts || '|' || (r.broker_enqueued_at IS NOT NULL)::text
                || '|' || o.publish_attempts || '|' || (o.published_at IS NOT NULL)::text
                || '|' || (SELECT count(*) FROM plan_versions pv WHERE pv.run_id = r.run_id)
                || '|' || (SELECT count(*) FROM approvals a WHERE a.run_id = r.run_id)
                || '|' || (SELECT count(*) FROM plan_kpis k WHERE k.run_id = r.run_id)
            FROM planning_runs r
            JOIN job_outbox o ON o.run_id = r.run_id
            WHERE r.run_id = {sql_literal(rid)};
        """)
        parts = row.split("|")
        return {
            "status": parts[0],
            "claim_attempts": int(parts[1]),
            "broker_enqueued": parts[2] == "true",
            "publish_attempts": int(parts[3]),
            "outbox_published": parts[4] == "true",
            "plan_versions": int(parts[5]),
            "approvals": int(parts[6]),
            "kpi_rows": int(parts[7]),
        }

    results: dict = {
        "benchmark": "phase-2-queue-recovery",
        "transport": "stdlib-resp2-direct-valkey",
        "celery_tested": False,
        "scope_note": (
            "Validates PostgreSQL durable outbox, reconciliation sweep, atomic QUEUED state guard, "
            "and Valkey restart survival/loss recovery using real PostgreSQL + real Valkey. "
            "Does NOT replace rerunning with pinned Celery 5.7.0 / Kombu 5.7.0 / redis-py 8.2.1 / Valkey 9.2.2."
        ),
        "postgres_version": "",
        "valkey_version": "",
        "tests": {},
        "passed": False,
    }

    try:
        exec_cmd([str(pg_bin / "initdb"), "-D", str(pg_data), "--locale=C", "--encoding=UTF8", "-A", "trust"],
                 use_pg_user=run_as_postgres)
        exec_cmd([str(pg_bin / "pg_ctl"), "-D", str(pg_data), "-l", str(run_dir / "postgres.log"),
                  "-o", f"-k {pg_sock} -p {pg_port} -c listen_addresses=''", "-w", "start"],
                 use_pg_user=run_as_postgres)
        pg_started = True
        results["postgres_version"] = sql("SELECT version();")
        results["valkey_version"] = exec_cmd([valkey_bin, "--version"])

        sql("""
            CREATE TABLE planning_runs (
                run_id text PRIMARY KEY,
                company_id text NOT NULL,
                idempotency_key text NOT NULL,
                status text NOT NULL CHECK (status IN ('QUEUED', 'VALIDATING', 'COMPLETED', 'FAILED')),
                queued_at timestamptz NOT NULL DEFAULT now(),
                broker_enqueued_at timestamptz,
                claimed_at timestamptz,
                completed_at timestamptz,
                claim_attempts integer NOT NULL DEFAULT 0,
                UNIQUE (company_id, idempotency_key)
            );
            CREATE TABLE job_outbox (
                id bigserial PRIMARY KEY,
                run_id text NOT NULL UNIQUE REFERENCES planning_runs(run_id),
                idempotency_key text NOT NULL,
                payload_json text NOT NULL,
                publish_attempts integer NOT NULL DEFAULT 0,
                published_at timestamptz
            );
            CREATE TABLE plan_versions (
                run_id text NOT NULL REFERENCES planning_runs(run_id),
                version_num integer NOT NULL,
                solver_outcome text NOT NULL,
                verification_state text NOT NULL,
                PRIMARY KEY (run_id, version_num)
            );
            CREATE TABLE approvals (
                run_id text NOT NULL,
                version_num integer NOT NULL,
                state text NOT NULL,
                PRIMARY KEY (run_id, version_num),
                FOREIGN KEY (run_id, version_num) REFERENCES plan_versions(run_id, version_num)
            );
            CREATE TABLE plan_kpis (
                run_id text NOT NULL,
                version_num integer NOT NULL,
                served_count integer NOT NULL,
                unassigned_count integer NOT NULL,
                total_distance_m integer NOT NULL,
                PRIMARY KEY (run_id, version_num),
                FOREIGN KEY (run_id, version_num) REFERENCES plan_versions(run_id, version_num)
            );
        """)

        # ------------------------------------------------------------------
        # Case 1: DB commit succeeds, broker publish fails (Valkey offline)
        # ------------------------------------------------------------------
        rid1, created1 = create_run_with_outbox("co-1", "idem-outbox-fail-1")
        assert created1
        publish_failed = False
        try:
            vk.cmd("RPUSH", queue_key, json.dumps({"run_id": rid1, "idempotency_key": "idem-outbox-fail-1"}))
        except OSError:
            publish_failed = True
        assert publish_failed, "Expected publish failure while Valkey is stopped"
        before_recovery = business_counts(rid1)
        assert before_recovery["status"] == "QUEUED" and not before_recovery["outbox_published"]

        # Broker recovers -> reconciliation sweep publishes the same run_id/idempotency_key -> worker runs once.
        vk_proc = start_valkey(appendonly=True)
        reconciled_1 = reconcile_outbox()
        assert reconciled_1 == 1
        outcome_1 = worker_process_one()
        after_1 = business_counts(rid1)
        assert outcome_1 == {"run_id": rid1, "action": "COMPLETED"}
        assert after_1 == {
            "status": "COMPLETED", "claim_attempts": 1, "broker_enqueued": True,
            "publish_attempts": 1, "outbox_published": True,
            "plan_versions": 1, "approvals": 1, "kpi_rows": 1,
        }
        results["tests"]["outbox_publish_failure_recovery"] = {
            "passed": True,
            "publish_failed_while_broker_down": publish_failed,
            "reconciled_count": reconciled_1,
            "before_recovery": before_recovery,
            "after_recovery": after_1,
        }

        # ------------------------------------------------------------------
        # Case 2: Client Idempotency-Key replay + atomic QUEUED guard on
        #         duplicate deliveries (before claim & after COMPLETED)
        # ------------------------------------------------------------------
        rid2, created2 = create_run_with_outbox("co-1", "idem-atomic-guard-1")
        rid2_replay, created2_replay = create_run_with_outbox("co-1", "idem-atomic-guard-1")
        assert created2 and not created2_replay and rid2 == rid2_replay
        payload2 = json.dumps({"run_id": rid2, "idempotency_key": "idem-atomic-guard-1"})
        reconciled_2 = reconcile_outbox()
        assert reconciled_2 == 1
        # Simulate duplicate broker delivery BEFORE worker runs.
        vk.cmd("RPUSH", queue_key, payload2)
        first = worker_process_one()
        second = worker_process_one()
        # Simulate late redelivery AFTER COMPLETED.
        vk.cmd("RPUSH", queue_key, payload2)
        third = worker_process_one()
        after_2 = business_counts(rid2)
        run_row_count = int(sql("SELECT count(*) FROM planning_runs WHERE company_id='co-1' AND idempotency_key='idem-atomic-guard-1';"))
        assert run_row_count == 1
        assert first == {"run_id": rid2, "action": "COMPLETED"}
        assert second == {"run_id": rid2, "action": "IGNORED_BY_ATOMIC_GUARD"}
        assert third == {"run_id": rid2, "action": "IGNORED_BY_ATOMIC_GUARD"}
        assert after_2 == {
            "status": "COMPLETED", "claim_attempts": 1, "broker_enqueued": True,
            "publish_attempts": 1, "outbox_published": True,
            "plan_versions": 1, "approvals": 1, "kpi_rows": 1,
        }
        results["tests"]["atomic_queued_guard_and_duplicate_delivery"] = {
            "passed": True,
            "client_replay_same_run_id": rid2 == rid2_replay,
            "planning_run_rows_for_key": run_row_count,
            "worker_actions": [first["action"], second["action"], third["action"]],
            "final_state": after_2,
        }

        # ------------------------------------------------------------------
        # Case 3a: Queued message survives persistent Valkey restart (AOF)
        # ------------------------------------------------------------------
        rid3a, _ = create_run_with_outbox("co-1", "idem-aof-restart-1")
        assert reconcile_outbox() == 1
        assert vk.cmd("LLEN", queue_key) == 1
        stop_proc(vk_proc)
        vk_proc = start_valkey(appendonly=True)
        llen_after_aof_restart = vk.cmd("LLEN", queue_key)
        assert llen_after_aof_restart == 1
        outcome_3a = worker_process_one()
        after_3a = business_counts(rid3a)
        assert outcome_3a == {"run_id": rid3a, "action": "COMPLETED"}
        assert after_3a["claim_attempts"] == 1 and after_3a["plan_versions"] == 1 and after_3a["approvals"] == 1 and after_3a["kpi_rows"] == 1
        results["tests"]["queued_message_survives_persistent_restart"] = {
            "passed": True,
            "appendonly": "yes (appendfsync always)",
            "queue_len_after_restart": llen_after_aof_restart,
            "worker_action": outcome_3a["action"],
            "final_state": after_3a,
        }

        # ------------------------------------------------------------------
        # Case 3b: Nonpersistent broker loses queued message -> reconciliation
        #          sweep recovers stale QUEUED run with same run_id/key
        # ------------------------------------------------------------------
        stop_proc(vk_proc)
        for p in vk_dir.iterdir():
            if p.is_dir():
                shutil.rmtree(p)
            else:
                p.unlink()
        vk_proc = start_valkey(appendonly=False)
        rid3b, _ = create_run_with_outbox("co-1", "idem-broker-loss-1")
        assert reconcile_outbox() == 1
        assert vk.cmd("LLEN", queue_key) == 1
        # Simulate crash/restart losing the in-memory queue.
        stop_proc(vk_proc)
        vk_proc = start_valkey(appendonly=False)
        llen_after_loss = vk.cmd("LLEN", queue_key)
        assert llen_after_loss == 0
        # Age the un-claimed QUEUED run past grace window and reconcile.
        sql(f"UPDATE planning_runs SET queued_at = now() - interval '120 seconds' WHERE run_id = {sql_literal(rid3b)};")
        reconciled_3b = reconcile_outbox(stale_after_seconds=60, include_lost_after_publish=True)
        assert reconciled_3b == 1
        outcome_3b = worker_process_one()
        after_3b = business_counts(rid3b)
        assert outcome_3b == {"run_id": rid3b, "action": "COMPLETED"}
        assert after_3b == {
            "status": "COMPLETED", "claim_attempts": 1, "broker_enqueued": True,
            "publish_attempts": 2, "outbox_published": True,
            "plan_versions": 1, "approvals": 1, "kpi_rows": 1,
        }
        results["tests"]["broker_loss_stale_queued_reconciliation"] = {
            "passed": True,
            "queue_len_after_nonpersistent_restart": llen_after_loss,
            "reconciled_count": reconciled_3b,
            "worker_action": outcome_3b["action"],
            "final_state": after_3b,
        }

        results["passed"] = True
        return 0
    finally:
        stop_proc(vk_proc)
        if pg_started:
            exec_cmd([str(pg_bin / "pg_ctl"), "-D", str(pg_data), "-m", "fast", "-w", "stop"],
                     use_pg_user=run_as_postgres)
        if args.output:
            args.output.parent.mkdir(parents=True, exist_ok=True)
            args.output.write_text(json.dumps(results, indent=2) + "\n", encoding="utf-8")
        print(json.dumps(results, indent=2))
        if not args.keep_logs:
            shutil.rmtree(run_dir, ignore_errors=True)
        else:
            print(f"Kept logs in: {run_dir}", file=sys.stderr)


if __name__ == "__main__":
    raise SystemExit(main())
