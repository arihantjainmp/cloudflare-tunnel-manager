import Database from "better-sqlite3";
import { config } from "./config";

export const db = new Database(config.dbPath);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT
  );

  CREATE TABLE IF NOT EXISTS admin (
    id            INTEGER PRIMARY KEY CHECK (id = 1),
    username      TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at    TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS mappings (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    mode            TEXT NOT NULL DEFAULT 'persistent',
    subdomain       TEXT,
    fqdn            TEXT,
    public_url      TEXT,
    target_host     TEXT NOT NULL,
    target_port     INTEGER NOT NULL,
    scheme          TEXT NOT NULL DEFAULT 'http',
    no_tls_verify   INTEGER NOT NULL DEFAULT 0,
    status          TEXT NOT NULL DEFAULT 'pending',
    created_at      TEXT NOT NULL
  );

  -- fqdn is unique only for persistent mappings (quick tunnels have none).
  CREATE UNIQUE INDEX IF NOT EXISTS idx_mappings_fqdn
    ON mappings (fqdn) WHERE fqdn IS NOT NULL;
`);

export type TunnelMode = "persistent" | "quick";

export interface MappingRow {
  id: number;
  mode: TunnelMode;
  subdomain: string | null;
  fqdn: string | null;
  public_url: string | null;
  target_host: string;
  target_port: number;
  scheme: "http" | "https";
  no_tls_verify: 0 | 1;
  status: string;
  created_at: string;
}

export interface AdminRow {
  id: number;
  username: string;
  password_hash: string;
  created_at: string;
}

export const settingsRepo = {
  get(key: string): string | undefined {
    const row = db
      .prepare("SELECT value FROM settings WHERE key = ?")
      .get(key) as { value: string } | undefined;
    return row?.value;
  },
  set(key: string, value: string): void {
    db.prepare(
      `INSERT INTO settings (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    ).run(key, value);
  },
  delete(key: string): void {
    db.prepare("DELETE FROM settings WHERE key = ?").run(key);
  },
};

export const adminRepo = {
  get(): AdminRow | undefined {
    return db.prepare("SELECT * FROM admin WHERE id = 1").get() as
      AdminRow | undefined;
  },
  upsert(username: string, passwordHash: string): void {
    db.prepare(
      `INSERT INTO admin (id, username, password_hash, created_at)
       VALUES (1, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET username = excluded.username,
                                     password_hash = excluded.password_hash`
    ).run(username, passwordHash, new Date().toISOString());
  },
};

export const mappingsRepo = {
  all(): MappingRow[] {
    return db
      .prepare("SELECT * FROM mappings ORDER BY created_at DESC")
      .all() as MappingRow[];
  },
  get(id: number): MappingRow | undefined {
    return db.prepare("SELECT * FROM mappings WHERE id = ?").get(id) as
      MappingRow | undefined;
  },
  getByFqdn(fqdn: string): MappingRow | undefined {
    return db.prepare("SELECT * FROM mappings WHERE fqdn = ?").get(fqdn) as
      MappingRow | undefined;
  },
  create(m: Omit<MappingRow, "id" | "created_at">): MappingRow {
    const info = db
      .prepare(
        `INSERT INTO mappings
         (mode, subdomain, fqdn, public_url, target_host, target_port, scheme, no_tls_verify, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        m.mode,
        m.subdomain,
        m.fqdn,
        m.public_url,
        m.target_host,
        m.target_port,
        m.scheme,
        m.no_tls_verify,
        m.status,
        new Date().toISOString()
      );
    return this.get(Number(info.lastInsertRowid))!;
  },
  updateStatus(id: number, status: string): void {
    db.prepare("UPDATE mappings SET status = ? WHERE id = ?").run(status, id);
  },
  updateQuick(id: number, publicUrl: string | null, status: string): void {
    db.prepare(
      "UPDATE mappings SET public_url = ?, status = ? WHERE id = ?"
    ).run(publicUrl, status, id);
  },
  delete(id: number): void {
    db.prepare("DELETE FROM mappings WHERE id = ?").run(id);
  },
  deleteAll(): void {
    db.prepare("DELETE FROM mappings").run();
  },
};
