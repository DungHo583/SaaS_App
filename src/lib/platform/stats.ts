import { readFile } from "node:fs/promises";
import path from "node:path";
import { platformDb, tenantPool } from "@/lib/db";

const STATS_SQL = path.join(process.cwd(), "db", "queries", "tenant_daily_stats.sql");
const UPSERT_SQL = path.join(process.cwd(), "db", "queries", "upsert_tenant_daily_stats.sql");

/**
 * Thu thập số liệu ngày từ database của quán → saas_platform.tenant_daily_stats (DATABASE_DESIGN mục 9).
 * Kèm mỏ neo chuỗi log (id + hash dòng audit mới nhất) để phát hiện nếu log trong DB quán bị sửa về sau.
 * Ngày tính theo restaurant_settings.timezone của quán.
 */
export async function collectTenantStats(tenant: { id: string; db_name: string }, days = 1) {
    const db = tenantPool(tenant.db_name);
    const rows = (await db.query(await readFile(STATS_SQL, "utf8"), [days])).rows;
    const head = (await db.query("SELECT id, row_hash FROM audit_log ORDER BY id DESC LIMIT 1")).rows[0];
    const upsert = await readFile(UPSERT_SQL, "utf8");
    for (const row of rows) {
        await platformDb().query(
            upsert,
            [tenant.id, row.day, row.sessions, row.bills, row.revenue, row.abnormal, row.loss, row.wasted, head?.id ?? null, head?.row_hash ?? null],
        );
    }
}

/** Thu thập cho mọi quán đang hoạt động / tạm ngưng. Lỗi 1 quán không chặn các quán khác. */
export async function collectAllStats(days = 1) {
    const tenants = (await platformDb().query("SELECT id, slug, db_name FROM tenants WHERE status IN ('active', 'suspended')")).rows;
    const failures: string[] = [];
    await Promise.all(tenants.map((tenant) => collectTenantStats(tenant, days).catch((error) => {
        console.error(`Collect stats ${tenant.slug} failed:`, error);
        failures.push(tenant.slug);
    })));
    return { tenants: tenants.length, failures };
}
