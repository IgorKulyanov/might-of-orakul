#!/usr/bin/env python3
"""Поставить сторожа API + суточный бэкап сейвов на VPS (не ломает игру)."""
import os
import socket
import time

import paramiko

HOST = "157.22.204.47"
PASSWD = os.environ.get("ORACUL_ROOT_PASS", "Asdfgh12345!")
APP = "/opt/orakul"


def run(t: paramiko.Transport, cmd: str, timeout: int = 120) -> str:
    chan = t.open_session()
    chan.settimeout(timeout)
    chan.exec_command(cmd)
    out = b""
    err = b""
    while True:
        if chan.recv_ready():
            out += chan.recv(65535)
        if chan.recv_stderr_ready():
            err += chan.recv_stderr(65535)
        if (
            chan.exit_status_ready()
            and not chan.recv_ready()
            and not chan.recv_stderr_ready()
        ):
            break
        time.sleep(0.05)
    text = (out + err).decode("utf-8", "replace")
    print(text[-5000:])
    return text


def main() -> None:
    last: Exception | None = None
    for attempt in range(1, 6):
        try:
            sock = socket.create_connection((HOST, 22), timeout=30)
            t = paramiko.Transport(sock)
            t.banner_timeout = 60
            t.start_client(timeout=60)
            t.auth_password("root", PASSWD)
            run(
                t,
                "set -e; "
                f"cd {APP} && git fetch origin && git reset --hard origin/main && "
                "git log -2 --oneline; "
                "mkdir -p /var/lib/orakul /var/backups/orakul /var/log; "
                "install -m 755 server/deploy/watchdog.sh /usr/local/bin/orakul-watchdog.sh; "
                "install -m 755 server/deploy/backup.sh /usr/local/bin/orakul-backup.sh; "
                "install -m 644 server/deploy/orakul-watchdog.service /etc/systemd/system/; "
                "install -m 644 server/deploy/orakul-watchdog.timer /etc/systemd/system/; "
                "install -m 644 server/deploy/orakul-backup.service /etc/systemd/system/; "
                "install -m 644 server/deploy/orakul-backup.timer /etc/systemd/system/; "
                # API unit — обновить файл, но НЕ рестартить без нужды (сторож не требует).
                "install -m 644 server/deploy/orakul-api.service /etc/systemd/system/orakul-api.service; "
                "systemctl daemon-reload; "
                "systemctl enable --now orakul-watchdog.timer; "
                "systemctl enable --now orakul-backup.timer; "
                # Разовый бэкап сейчас + разовый прогон сторожа.
                "/usr/local/bin/orakul-backup.sh; "
                "/usr/local/bin/orakul-watchdog.sh; "
                "echo '=== timers ==='; "
                "systemctl list-timers orakul-watchdog.timer orakul-backup.timer --no-pager; "
                "echo '=== api ==='; "
                "systemctl is-active orakul-api; "
                "curl -sS -m 8 http://127.0.0.1:8787/api/health; echo; "
                "echo '=== watchdog log tail ==='; "
                "tail -n 5 /var/log/orakul-watchdog.log 2>/dev/null || echo '(log empty — значит health ok)'; "
                "ls -la /var/backups/orakul | tail -n 5",
            )
            t.close()
            print("DONE")
            return
        except Exception as e:
            last = e
            print("fail", type(e).__name__, e)
            time.sleep(3 * attempt)
    raise SystemExit(last)


if __name__ == "__main__":
    main()
