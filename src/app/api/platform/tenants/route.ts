import { platformDb } from "@/lib/db";
import { HttpError, ok, readJson, route, text } from "@/lib/http";
import { isValidEmail, maskEmail } from "@/lib/mailer";
import { requireMaster } from "@/lib/platform/auth";
import { platformHostname } from "@/lib/platform/host";
import { provisionTenant } from "@/lib/platform/provision";
import { collectAllStats } from "@/lib/platform/stats";

/** Danh sách quán + số liệu hôm nay / 7 ngày / 30 ngày (thu thập mới nhất trước khi trả). */
export const GET = route(async () => {
    await requireMaster();
    const collected = await collectAllStats(2);
    const rows = (await platformDb().query(
        `SELECT t.id, t.slug, t.display_name, t.status, t.plan, t.owner_email, t.schema_version, t.created_at, t.suspended_at, t.suspend_reason,
                coalesce(sum(s.revenue) FILTER (WHERE s.stat_date = (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date), 0)::bigint AS revenue_today,
                coalesce(sum(s.bills_count) FILTER (WHERE s.stat_date = (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date), 0)::int AS bills_today,
                coalesce(sum(s.revenue) FILTER (WHERE s.stat_date > (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - 7), 0)::bigint AS revenue_7d,
                coalesce(sum(s.revenue) FILTER (WHERE s.stat_date > (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - 30), 0)::bigint AS revenue_30d,
                coalesce(sum(s.loss_amount) FILTER (WHERE s.stat_date > (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - 30), 0)::bigint AS loss_30d,
                max(s.collected_at) AS collected_at
         FROM tenants t LEFT JOIN tenant_daily_stats s ON s.tenant_id = t.id
         WHERE t.status <> 'cancelled'
         GROUP BY t.id ORDER BY t.created_at`,
    )).rows;
    return ok({
        tenants: rows.map((row) => ({ ...row, owner_email: row.owner_email ? maskEmail(row.owner_email) : null })),
        statsFailures: collected.failures,
        baseDomain: process.env.APP_BASE_DOMAIN ?? "localhost",
        platformHost: platformHostname(),
    });
});

/** Đăng ký quán mới. Mật khẩu tạm của owner chỉ trả về MỘT lần. */
export const POST = route(async (request) => {
    const actor = await requireMaster();
    const body = await readJson(request);
    const slug = text(body.slug, { max: 40, required: true, label: "Subdomain" }).toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(slug)) {
        throw new HttpError(400, "Subdomain chỉ gồm chữ thường không dấu, số và dấu gạch ngang (3–40 ký tự), không bắt đầu/kết thúc bằng gạch ngang.");
    }
    if (["www", "admin", "admin-master", "master", "api", "app", "platform", "mail", "static", "cdn"].includes(slug)) {
        throw new HttpError(400, "Subdomain này được dành riêng cho hệ thống.");
    }
    const ownerUsername = text(body.ownerUsername, { max: 32, required: true, label: "Username owner" }).toLowerCase();
    if (!/^[a-z0-9][a-z0-9._]{1,30}[a-z0-9]$/.test(ownerUsername)) throw new HttpError(400, "Username owner chỉ gồm chữ thường không dấu, số, dấu chấm hoặc gạch dưới (3–32 ký tự).");
    const ownerEmail = text(body.ownerEmail, { max: 254, required: true, label: "Email owner" }).toLowerCase();
    if (!isValidEmail(ownerEmail)) throw new HttpError(400, "Email owner không hợp lệ (cần để nhận OTP).");

    const result = await provisionTenant({
        slug,
        displayName: text(body.displayName, { max: 120, required: true, label: "Tên quán" }),
        ownerUsername,
        ownerName: text(body.ownerName, { max: 100, required: true, label: "Họ tên owner" }),
        ownerEmail,
    }, actor);
    return ok({ tenantId: result.tenantId, ownerUsername, temporaryPassword: result.temporaryPassword, url: `${slug}.${process.env.APP_BASE_DOMAIN ?? "localhost"}` }, 201);
});
