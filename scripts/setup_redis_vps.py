#!/usr/bin/env python3
"""Install Redis on Orakul VPS and wire REDIS_URL into orakul-api."""
from __future__ import annotations

import os
import sys

import paramiko

HOST = os.environ.get("ORACUL_VPS_HOST", "157.22.204.47")
USER = os.environ.get("ORACUL_VPS_USER", "root")
PASSWD = os.environ.get("ORACUL_ROOT_PASS", "").strip()
REDIS_URL = os.environ.get("ORACUL_REDIS_URL", "redis://127.0.0.1:6379/0")


def run(client: paramiko.SSHClient, cmd: str, timeout: int = 120) -> str:
    print(f"$ {cmd}")
    _stdin, stdout, stderr = client.exec_command(cmd, timeout=timeout)
    out = stdout.read().decode("utf-8", "replace")
    err = stderr.read().decode("utf-8", "replace")
    code = stdout.channel.recv_exit_status()
    if out.strip():
        print(out.rstrip())
    if err.strip():
        print(err.rstrip(), file=sys.stderr)
    if code != 0:
        raise SystemExit(f"fail ({code}): {cmd}")
    return out


def main() -> None:
    if not PASSWD:
        raise SystemExit("Задай ORACUL_ROOT_PASS в окружении")
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(HOST, username=USER, password=PASSWD, timeout=25)
    try:
        run(
            client,
            "export DEBIAN_FRONTEND=noninteractive; "
            "apt-get update -qq && apt-get install -y -qq redis-server",
            timeout=300,
        )
        run(
            client,
            "sed -i 's/^supervised .*/supervised systemd/' /etc/redis/redis.conf "
            "2>/dev/null || true; "
            "systemctl enable redis-server; systemctl restart redis-server; "
            "systemctl is-active redis-server; redis-cli ping",
        )
        dropin = "/etc/systemd/system/orakul-api.service.d/redis.conf"
        body = (
            "[Service]\n"
            f"Environment=REDIS_URL={REDIS_URL}\n"
            f"Environment=ORACUL_REDIS_URL={REDIS_URL}\n"
        )
        # Avoid shell-quoting hell: write via python on the box.
        py = (
            "import pathlib; "
            f"p=pathlib.Path({dropin!r}); p.parent.mkdir(parents=True, exist_ok=True); "
            f"p.write_text({body!r}, encoding='utf-8'); print(p)"
        )
        run(client, f"python3 -c {py!r}")
        run(client, "systemctl daemon-reload; systemctl restart orakul-api; sleep 2; systemctl is-active orakul-api")
        run(
            client,
            "curl -sS http://127.0.0.1:8787/api/health | head -c 500; echo; "
            "journalctl -u orakul-api -n 30 --no-pager | grep -i redis || true",
        )
        print("DONE redis")
    finally:
        client.close()


if __name__ == "__main__":
    main()
