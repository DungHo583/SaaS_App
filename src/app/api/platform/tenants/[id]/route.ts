import { platformDb, tenantPool } from "@/lib/db";
import { HttpError, ok, optionalText, readJson, route, uuid } from "@/lib/http";
import { maskEmail, sendMail } from "@/lib/mailer";
import { auditTenantAccess } from "@/lib/platform/audit";
import { requireMaster } from "@/lib/platform/auth";
import { collectTenantStats } from "@/lib/platform/stats";
import { forgetTenant } from "@/lib/tenant";

async function loadTenant(id: string) {
    const tenant = (await platformDb().query("SELECT * FROM tenants WHERE id = $1 AND status <> 'cancelled'", [id])).rows[0];
    if (!tenant) throw new HttpError(404, "Không tìm thấy quán.");
    return tenant;
}

/** Chi tiết 1 quán. Truy cập DB của quán → ghi vào log của CẢ nền tảng lẫn quán (owner nhìn thấy). */
export const GET = route<{ id: string }>(async (_request, params) => {
    const actor = await requireMaster();
    const tenant = await loadTenant(uuid(params.id, "Mã quán"));
    if (tenant.status === "active" || tenant.status === "suspended") await collectTenantStats(tenant, 30).catch(() => {});

    const db = tenantPool(tenant.db_name);
    const [stats, access, owner, counts] = await Promise.all([
        platformDb().query(
            `SELECT stat_date, sessions_count, bills_count, revenue, abnormal_close_count, loss_amount, cancelled_after_cook_count
             FROM tenant_daily_stats WHERE tenant_id = $1 AND stat_date > (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - 30 ORDER BY stat_date DESC`,
            [tenant.id],
        ),
        platformDb().query(
            "SELECT occurred_at, actor_label, action, host(ip) AS ip, details FROM platform_audit_log WHERE tenant_id = $1 ORDER BY id DESC LIMIT 50",
            [tenant.id],
        ),
        db.query("SELECT username, full_name, email, must_change_password, last_login_at, is_active FROM accounts WHERE account_type = 'owner'"),
        db.query(
            `SELECT (SELECT count(*)::int FROM accounts WHERE is_active) AS accounts,
                    (SELECT count(*)::int FROM dining_tables WHERE deleted_at IS NULL) AS tables,
                    (SELECT count(*)::int FROM menu_items WHERE deleted_at IS NULL) AS menu_items,
                    (SELECT count(*)::int FROM table_sessions WHERE status = 'open') AS open_sessions,
                    audit_verify_chain() AS audit_broken_at`,
        ),
    ]);
    await auditTenantAccess(actor, { id: tenant.id, dbName: tenant.db_name }, "platform.tenant_viewed", { slug: tenant.slug });

    const ownerRow = owner.rows[0];
    return ok({
        tenant: {
            id: tenant.id, slug: tenant.slug, display_name: tenant.display_name, status: tenant.status, plan: tenant.plan,
            schema_version: tenant.schema_version, created_at: tenant.created_at, activated_at: tenant.activated_at,
            suspended_at: tenant.suspended_at, suspend_reason: tenant.suspend_reason,
        },
        owner: ownerRow ? { ...ownerRow, email: ownerRow.email ? maskEmail(ownerRow.email) : null } : null,
        counts: counts.rows[0],
        stats: stats.rows,
        access: access.rows,
    });
});

/** Tạm ngưng / mở lại quán. Tạm ngưng: nhân viên bị đăng xuất; owner chỉ xem & xuất dữ liệu. */
export const PATCH = route<{ id: string }>(async (request, params) => {
    const actor = await requireMaster();
    const tenant = await loadTenant(uuid(params.id, "Mã quán"));
    const body = await readJson(request);
    const action = String(body.action ?? "");
    const reason = optionalText(body.reason, { max: 300, label: "Lý do" });
    if (!["suspend", "reactivate"].includes(action)) throw new HttpError(400, "Thao tác không hợp lệ.");
    if (action === "suspend" && !reason) throw new HttpError(400, "Tạm ngưng phải ghi lý do (hiển thị cho owner).");
    if (action === "suspend" && tenant.status !== "active") throw new HttpError(409, "Chỉ tạm ngưng được quán đang hoạt động.");
    if (action === "reactivate" && tenant.status !== "suspended") throw new HttpError(409, "Quán không ở trạng thái tạm ngưng.");

    await platformDb().query(
        action === "suspend"
            ? "UPDATE tenants SET status = 'suspended', suspended_at = now(), suspend_reason = $2 WHERE id = $1"
            : "UPDATE tenants SET status = 'active', suspended_at = NULL, suspend_reason = NULL WHERE id = $1",
        action === "suspend" ? [tenant.id, reason] : [tenant.id],
    );
    if (action === "suspend") {
        await tenantPool(tenant.db_name).query(
            `UPDATE shifts SET ended_at = now(), end_reason = 'revoked'
             WHERE ended_at IS NULL AND account_id IN (SELECT id FROM accounts WHERE account_type <> 'owner')`,
        );
    }
    forgetTenant(tenant.slug);
    await auditTenantAccess(actor, { id: tenant.id, dbName: tenant.db_name }, action === "suspend" ? "platform.tenant_suspended" : "platform.tenant_reactivated", { reason });

    if (tenant.owner_email) {
        const message = action === "suspend"
            ? `Quán ${tenant.display_name} tạm ngưng dịch vụ. Lý do: ${reason}. Owner vẫn đăng nhập được để xem và xuất dữ liệu.`
            : `Quán ${tenant.display_name} đã được mở lại dịch vụ.`;
        await sendMail({ to: tenant.owner_email, subject: `[${tenant.display_name}] ${action === "suspend" ? "Tạm ngưng dịch vụ" : "Mở lại dịch vụ"}`, text: message, html: `<p>${message}</p>` })
            .catch((error) => console.error("Tenant status email failed:", error));
    }
    return ok({ status: action === "suspend" ? "suspended" : "active" });
});
