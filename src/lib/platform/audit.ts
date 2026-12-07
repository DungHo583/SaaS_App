import { audit } from "@/lib/audit";
import { platformDb, tenantPool, type Queryable } from "@/lib/db";

export type PlatformActor = { adminId: string | null; label: string; ip: string | null; userAgent: string };

/** Ghi platform_audit_log (bất biến). */
export async function platformAudit(actor: PlatformActor, action: string, details?: unknown, tenantId?: string | null, db: Queryable = platformDb()) {
    await db.query(
        `INSERT INTO platform_audit_log (admin_id, actor_label, action, tenant_id, ip, user_agent, details)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [actor.adminId, actor.label, action, tenantId ?? null, actor.ip, actor.userAgent.slice(0, 300), details === undefined ? null : JSON.stringify(details)],
    );
}

/**
 * Mỗi lần master truy cập / thao tác trên 1 quán: ghi CẢ log nền tảng LẪN audit_log của quán đó,
 * để owner nhìn thấy trong Nhật ký (BUSINESS_PROCESS mục 2, DATABASE_DESIGN mục 9).
 */
export async function auditTenantAccess(actor: PlatformActor, tenant: { id: string; dbName: string }, action: string, details?: unknown) {
    await platformAudit(actor, action, details, tenant.id);
    await audit(tenantPool(tenant.dbName), { type: "platform_admin", label: actor.label, ip: actor.ip, userAgent: actor.userAgent }, {
        action,
        after: details,
        retention: "financial",
    });
}
