"""Local-only PostgreSQL lab, adapted from CC-David-CC/general-webos-app-templates."""

from contextlib import contextmanager
import json
import os
from pathlib import Path
import socket
import shlex
import subprocess as sp
import sys
import tempfile
import time
import uuid

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
import psycopg


def migrate(backend, root, env, origin, profile, compute):
    sys.path.insert(0, str(backend / "packages"))
    from webos_accounts import jose

    issuer = root / "issuer"
    issuer.mkdir(mode=0o700)
    key = ec.generate_private_key(ec.SECP256R1())
    (issuer / "issuer.pem").write_bytes(key.private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
    roles = {name + "_role": "demo_" + name
             for name in ("files", "issuer", "management", "ledger", "renewal", "compute", "mail", "mail_worker")}
    if compute:
        roles["queue_role"] = "demo_queue"
    roles.update(runtime_role=roles["issuer_role"], storage_role=roles["files_role"])
    options = dict(roles, origin=origin, thumbprint=jose.thumbprint(jose.public_jwk(key)),
                   owner_subject="user:" + str(uuid.uuid4()))
    command = ["psql", "-Xq", "-h", root, "-p", "5443", "-U", "fixture", "-d", "postgres", "-v", "ON_ERROR_STOP=1"]
    for name, value in options.items():
        command.extend(["-v", name + "=" + value])
    command.extend(["-c", " ".join("CREATE ROLE " + role + " LOGIN;" for role in sorted(set(roles.values())))])

    def scripts(folder):
        return sorted((backend / folder).glob("[0-9][0-9][0-9]_*.*sql"))

    accounts = scripts("migrations/postgres")
    ledger = scripts("migrations/ledger/postgres")
    files = scripts("migrations/storage/postgres")
    counts = {"template": (17, 11, 58), "base": (17, 11, 62),
              "routing": (18, 12, 62), "drawing": (18, 12, 62), "story": (18, 12, 62),
              "windows": (18, 12, 62), "release": (18, 12, 62)}
    if tuple(len(group) for group in (accounts, ledger, files)) != counts[profile]:
        raise ValueError("Review the pinned migration set and dependencies before testing")
    # Accounts 005 binds an initial operator. This synthetic row has no usable password.
    for path in accounts[:8] + ledger + accounts[8:] + files:
        if path == accounts[4]:
            command.extend(["-c", "INSERT INTO webos_identity.account(subject,username,password_hash,created) "
                            f"VALUES ('{options['owner_subject']}','testoperator','disabled',"
                            "extract(epoch from clock_timestamp())::bigint)"])
        command.extend(["-f", path])
    if compute:
        for path in scripts("webos_compute/migrations"):
            command.extend(["-f", path])
        # Bootstrap only the empty, disposable Ledger on this private Unix socket.
        command.extend(["-c", """
            SET LOCAL search_path=webos_ledger,pg_catalog;
            INSERT INTO treasury SELECT 1,subject FROM webos_identity.account WHERE username='testoperator';
            INSERT INTO wallet VALUES ('treasury',NULL,'treasury');
            WITH issue AS (
              INSERT INTO operations(reference,kind,amount,description,status,created_at,finished_at)
              VALUES ('treasury:issuance','issue',9000000000000000000,'Treasury issuance','posted',0,0)
              RETURNING seq,amount)
            INSERT INTO movements(operation,destination,amount) SELECT seq,'treasury',amount FROM issue;
        """])
    sp.run(command, check=True, env=env, stdout=sp.DEVNULL)
    print("PASS  Fresh Accounts, Ledger and Files migrations", flush=True)


@contextmanager
def lab(build, *, compute=False, live_key=None, paused=False, adapter=None):
    if os.geteuid() == 0:
        raise RuntimeError("Run the local tests as a non-root user")
    backend = build / "backend"
    profile = json.loads((build / "site/viewer-profile.json").read_bytes())
    report = build / "review/rehearsal.json"
    previous = json.loads(report.read_text())["previousPreviews"] if report.exists() else []
    released = report.exists() and json.loads(report.read_text()).get("audience") == "signed-in"
    previews = previous if released else previous + ["motion-studio"]
    if profile.get("accountCanaries") != previews or profile.get("offlineCache") is not False:
        raise ValueError("Use the expected profile and preview list")
    os.umask(0o077)
    with tempfile.TemporaryDirectory(prefix="motion-lab-", dir="/tmp") as temp:
        root = Path(temp)
        # Inherited libpq and deployment settings never choose the test database.
        env = {key: value for key, value in os.environ.items() if not key.startswith(("PG", "WEBOS_", "DATABASE_"))}
        env.update(HOME=temp, PYTHONPATH=str(backend / "packages"), PGSERVICEFILE=str(root / "services"),
                   WEBOS_ACCOUNT_CANARIES=",".join(previews), PGCLIENTENCODING="UTF8", PGOPTIONS="-c client_min_messages=warning")
        roles = ["issuer", "files"]
        if compute:
            roles.extend(["ledger", "compute", "queue"])
            worker = root / "test-worker"
            script = Path(__file__).resolve().with_name("worker.mjs")
            worker.write_text("#!/bin/sh\nexec node " + shlex.quote(str(script)) + "\n")
            worker.chmod(0o700)
            if live_key:
                # Private one-run key. Never put it in a browser environment or in the viewer.
                (root / "fixture-key").write_text(live_key)
            env.update(WEBOS_LEDGER="1", WEBOS_GPU_BILLING="paused" if paused else "enabled",
                       WEBOS_TEXT_RENDER_COMMAND=str(adapter or worker))
        (root / "services").write_text("".join(
            f"[demo_{role}]\nhost={temp}\nport=5443\ndbname=postgres\nuser=demo_{role}\n"
            for role in roles))
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = str(sock.getsockname()[1])
        origin = "http://127.0.0.1:" + port
        data = root / "postgres"
        sp.run(["initdb", "-D", data, "-U", "fixture", "-E", "UTF8", "--locale=C",
                "--auth-local=trust", "--auth-host=reject", "--no-sync"], env=env, check=True, stdout=sp.DEVNULL)
        pg = ["pg_ctl", "-D", data, "-s", "-w"]
        sp.run([*pg, "-l", root / "pg.log", "-o", f"-k {temp} -p 5443 -h ''", "start"], env=env, check=True)
        try:
            migrate(backend, root, env, origin, json.loads((build / "source.json").read_text())["profile"], compute)
            command = [sys.executable, "-B", backend / "run_development.py", "--port", port,
                       "--public-root", build / "site", "--private-root", root / "gateway",
                       "--postgres-service", "demo_issuer", "--postgres-issuer-dir", root / "issuer",
                       "--postgres-homes-service", "demo_files", "--postgres-file-tree", "--postgres-admission"]
            if compute:
                command.extend(["--postgres-ledger-service", "demo_ledger",
                                "--postgres-compute-credit-service", "demo_compute",
                                "--postgres-compute-queue-service", "demo_queue"])
            with (root / "server.log").open("w") as log:
                server = sp.Popen(command, env=env, stdout=log, stderr=log, cwd=root)
                try:
                    for _ in range(300):
                        if server.poll() is not None:
                            raise RuntimeError("Temporary WebOS gateway stopped during startup. " +
                                               (root / "server.log").read_text()[-1400:])
                        if origin in (root / "server.log").read_text():
                            break
                        time.sleep(0.1)
                    else:
                        raise TimeoutError("WebOS did not start")
                    # Clear inherited libpq settings (especially hostaddr and service)
                    # before opening a connection to the test-only Unix socket.
                    original = {k: v for k, v in os.environ.items() if k.startswith("PG")}
                    try:
                        for key in original:
                            del os.environ[key]
                        db = psycopg.connect(host=temp, port=5443, dbname="postgres", user="fixture", autocommit=True)
                    finally:
                        os.environ.update(original)
                    with db:
                        if db.execute("SELECT inet_server_addr(), current_setting('data_directory')").fetchone() != (None, str(data)):
                            raise RuntimeError("Unexpected database")
                        yield origin, db, root
                finally:
                    server.terminate()
                    try:
                        server.wait(timeout=10)
                    except sp.TimeoutExpired:
                        server.kill()
                        server.wait()
        finally:
            sp.run([*pg, "-m", "fast", "stop"], env=env, check=True)
