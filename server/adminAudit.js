/**
 * Журнал админ-действий (append-only JSONL).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.ORACUL_DATA_DIR
  ? path.resolve(process.env.ORACUL_DATA_DIR)
  : path.join(__dirname, "data");
const AUDIT_FILE = path.join(DATA_DIR, "admin-audit.jsonl");

export function appendAdminAudit(entry) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const row = {
      at: new Date().toISOString(),
      action: String(entry?.action || "unknown").slice(0, 64),
      login: entry?.login ? String(entry.login).slice(0, 64) : null,
      detail: entry?.detail ? String(entry.detail).slice(0, 240) : null,
      meta:
        entry?.meta && typeof entry.meta === "object"
          ? entry.meta
          : undefined,
    };
    fs.appendFileSync(AUDIT_FILE, `${JSON.stringify(row)}\n`, "utf8");
  } catch (e) {
    console.warn("[admin-audit] write fail:", e.message);
  }
}

export function readAdminAudit(limit = 80) {
  const n = Math.max(1, Math.min(300, Math.floor(Number(limit) || 80)));
  try {
    if (!fs.existsSync(AUDIT_FILE)) return [];
    const lines = fs.readFileSync(AUDIT_FILE, "utf8").split("\n").filter(Boolean);
    const out = [];
    for (let i = lines.length - 1; i >= 0 && out.length < n; i--) {
      try {
        out.push(JSON.parse(lines[i]));
      } catch {
        /* skip */
      }
    }
    return out;
  } catch {
    return [];
  }
}
