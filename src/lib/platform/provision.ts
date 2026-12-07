import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { Client } from "pg";
import { audit } from "@/lib/audit";
import { platformDb, tenantPool, withTransaction } from "@/lib/db";
import { HttpError } from "@/lib/http";
import { generateTemporaryPassword, hashSecret } from "@/lib/password";
import { platformAudit, type PlatformActor } from "./audit";

/**
 * Đăng ký quán từ trang master: tenants → CREATE DATABASE → migration → restaurant_settings + owner.
 * Migration runner dùng CÙNG thuật toán với scripts/migrate.mjs (file NNNN_*.sql, checksum SHA-256 nội dung,
 * bảng schema_migrations) để CLI và app luôn tương thích. Tài khoản Postgres của app cần quyền CREATEDB.
 */
const MIGRATIONS_DIR = path.join(process.cwd(), "db", "migrations", "tenant");

function tenantUrl(dbName: string) {
    const template = process.env.TENANT_DATABASE_URL_TEMPLATE ?? "postgresql://saas_app:saas_app_dev@localhost:5432/{db}";
    return template.replace("{db}", dbName);
}

async function migrateTenant(dbName: string) {
    const names = (await readdir(MIGRATIONS_DIR)).filter((name) => /^\d{4}_[a-z0-9_]+\.sql$/.test(name)).sort();
    const client = new Client({ connectionString: tenantUrl(dbName) });
    await client.connect();
    try {
        await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
            version text PRIMARY KEY, name text NOT NULL, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`);
        const done = new Set((await client.query("SELECT version FROM schema_migrations")).rows.map((row) => row.version));
        for (const name of names) {
            if (done.has(name.slice(0, 4))) continue;
            const sql = await readFile(path.join(MIGRATIONS_DIR, name), "utf8");
            await client.query("BEGIN");
            try {
                await client.query(sql);
                await client.query("INSERT INTO schema_migrations (version, name, checksum) VALUES ($1, $2, $3)", [
                    name.slice(0, 4), name, createHash("sha256").update(sql).digest("hex"),
                ]);
                await client.query("COMMIT");
            } catch (error) {
                await client.query("ROLLBACK");
                throw error;
            }
        }
        return names.at(-1)?.slice(0, 4) ?? null;
    } finally {
        await client.end();
    }
}

export type NewTenant = { slug: string; displayName: string; ownerUsername: string; ownerName: string; ownerEmail: string };

export async function provisionTenant(input: NewTenant, actor: PlatformActor) {
    const dbName = `tenant_${input.slug.replace(/-/g, "_")}`;
    const platform = platformDb();
    const exists = await platform.query("SELECT 1 FROM tenants WHERE slug = $1 OR db_name = $2", [input.slug, dbName]);
    if (exists.rowCount) throw new HttpError(409, "Subdomain này đã được dùng (kể cả quán đã huỷ).");

    const tenant = (await platform.query(
        "INSERT INTO tenants (slug, display_name, db_name, owner_email) VALUES ($1, $2, $3, $4) RETURNING id",
        [input.slug, input.displayName, dbName, input.ownerEmail],
    )).rows[0];

    try {
        const admin = new Client({ connectionString: tenantUrl("postgres") });
        await admin.connect();
        try {
            const found = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [dbName]);
            if (found.rowCount) throw new HttpError(409, `Database ${dbName} đã tồn tại trên server.`);
            await admin.query(`CREATE DATABASE ${admin.escapeIdentifier(dbName)}`);
        } finally {
            await admin.end();
        }
        const version = await migrateTenant(dbName);

        const temporaryPassword = generateTemporaryPassword();
        await withTransaction(tenantPool(dbName), async (client) => {
            await client.query("INSERT INTO restaurant_settings (display_name, email) VALUES ($1, $2)", [input.displayName, input.ownerEmail]);
            const owner = (await client.query(
                `INSERT INTO accounts (username, full_name, email, account_type, password_hash, must_change_password)
                 VALUES ($1, $2, $3, 'owner', $4, true) RETURNING id`,
                [input.ownerUsername, input.ownerName, input.ownerEmail, hashSecret(temporaryPassword)],
            )).rows[0];
            const platformActor = { type: "platform_admin" as const, label: actor.label, ip: actor.ip, userAgent: actor.userAgent };
            await audit(client, platformActor, { action: "tenant.created", entityType: "restaurant_settings", entityId: "1", after: { slug: input.slug, display_name: input.displayName } });
            await audit(client, platformActor, { action: "account.created", entityType: "account", entityId: owner.id, after: { username: input.ownerUsername, account_type: "owner" } });
        });

        await platform.query("UPDATE tenants SET status = 'active', activated_at = now(), schema_version = $2 WHERE id = $1", [tenant.id, version]);
        await platformAudit(actor, "tenant.created", { slug: input.slug, db_name: dbName, owner: input.ownerUsername }, tenant.id);
        return { tenantId: tenant.id as string, temporaryPassword };
    } catch (error) {
        await platformAudit(actor, "tenant.provision_failed", { slug: input.slug, error: error instanceof Error ? error.message : String(error) }, tenant.id);
        if (error instanceof HttpError) throw error;
        console.error("Provision tenant failed:", error);
        throw new HttpError(500, "Tạo quán thất bại giữa chừng (quán ở trạng thái 'provisioning'). Kiểm tra log máy chủ.");
    }
}
