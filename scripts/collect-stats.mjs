/**
 * Thu thập số liệu ngày của mọi quán vào saas_platform.tenant_daily_stats (chạy bằng cron, vd. mỗi giờ).
 *   node --env-file=.env.local scripts/collect-stats.mjs [số_ngày=2]
 * Dùng chung câu SQL với trang master (db/queries/*.sql).
 */
import fs from "node:fs/promises";
import pg from "pg";
import { platformUrl, tenantUrl } from "./migrate.mjs";

const days = Number(process.argv[2] ?? 2);
const statsSql = await fs.readFile(new URL("../db/queries/tenant_daily_stats.sql", import.meta.url), "utf8");
const upsertSql = await fs.readFile(new URL("../db/queries/upsert_tenant_daily_stats.sql", import.meta.url), "utf8");

const platform = new pg.Client({ connectionString: platformUrl() });
await platform.connect();
let failed = 0;
try {
    const tenants = (await platform.query("SELECT id, slug, db_name FROM tenants WHERE status IN ('active', 'suspended')")).rows;
    for (const tenant of tenants) {
        const db = new pg.Client({ connectionString: tenantUrl(tenant.db_name) });
        try {
            await db.connect();
            const rows = (await db.query(statsSql, [days])).rows;
            const head = (await db.query("SELECT id, row_hash FROM audit_log ORDER BY id DESC LIMIT 1")).rows[0];
            for (const row of rows) {
                await platform.query(upsertSql, [tenant.id, row.day, row.sessions, row.bills, row.revenue, row.abnormal, row.loss, row.wasted, head?.id ?? null, head?.row_hash ?? null]);
            }
            console.log(`${tenant.slug}: ${rows.length} ngày`);
        } catch (error) {
            failed++;
            console.error(`${tenant.slug}: LỖI — ${error.message}`);
        } finally {
            await db.end().catch(() => {});
        }
    }
    await platform.query("INSERT INTO platform_audit_log (actor_label, action, details) VALUES ('system', 'stats.collected', $1)", [JSON.stringify({ days, tenants: tenants.length, failed })]);
} finally {
    await platform.end();
}
if (failed) process.exitCode = 1;
