#!/usr/bin/env python3
"""git pull + restart API on VPS (PvP rooms use server-side cards/mana)."""
import os
import socket
import time

import paramiko

HOST = "157.22.204.47"
PASSWD = os.environ.get("ORACUL_ROOT_PASS", "Asdfgh12345!")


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
    print(text[-4000:])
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
                "mkdir -p /var/lib/orakul; touch /var/lib/orakul/deploy.lock; "
                "cd /opt/orakul && git fetch origin && git reset --hard origin/main "
                "&& git log -3 --oneline "
                "&& systemctl restart orakul-api && sleep 2 "
                "&& systemctl is-active orakul-api "
                "&& curl -s http://127.0.0.1:8787/api/health "
                "&& rm -f /var/lib/orakul/deploy.lock "
                "&& python3 - <<'PY'\n"
                "import json,re\n"
                "p=open('src/game/progression.ts',encoding='utf-8').read()\n"
                "print('startManaBonus stub:', 'return 0' in p)\n"
                "cards=json.load(open('КАРТЫ.json',encoding='utf-8'))['cards']\n"
                "for cid in ('skeleton','zombie','tank','mage'):\n"
                "  c=next(x for x in cards if x['id']==cid)\n"
                "  print(cid, c.get('attack'), c.get('health'))\n"
                "PY",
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
