import { audit } from "@/lib/audit";
import { platformDb, tenantPool, withTransaction } from "@/lib/db";
import { HttpError, ok, readJson, route, text, uuid } from "@/lib/http";
import { sendMail } from "@/lib/mailer";
import { generateTemporaryPassword, hashSecret } from "@/lib/password";
import { platformAudit } from "@/lib/platform/audit";
import { requireMaster } from "@/lib/platform/auth";

/**
 * Cấp lại mật khẩu tạm cho owner (owner quên mật khẩu/PIN). Mật khẩu + PIN cũ mất hiệu lực, mọi ca của owner kết thúc.
 * Bắt buộc ghi lý do; ghi log ở cả nền tảng và quán; email báo owner. Mật khẩu tạm chỉ trả về MỘT lần.
 */
export const POST = route<{ id: string }>(async (request, params) => {
    const actor = await requireMaster();
    const reason = text((await readJson(request)).reason, { max: 300, required: true, label: "Lý do" });
    const tenant = (await platformDb().query("SELECT * FROM tenants WHERE id = $1 AND status IN ('active', 'suspended')", [uuid(params.id, "Mã quán")])).rows[0];
    if (!tenant) throw new HttpError(404, "Không tìm thấy quán.");

    const temporaryPassword = generateTemporaryPassword();
    const owner = await withTransaction(tenantPool(tenant.db_name), async (client) => {
        const row = (await client.query(
            `UPDATE accounts SET password_hash = $1, must_change_password = true, pin_hash = NULL, pin_failed_attempts = 0
             WHERE account_type = 'owner' RETURNING id, username, email`,
            [hashSecret(temporaryPassword)],
        )).rows[0];
        if (!row) throw new HttpError(404, "Quán chưa có tài khoản owner.");
        await client.query("UPDATE shifts SET ended_at = now(), end_reason = 'password_changed' WHERE account_id = $1 AND ended_at IS NULL", [row.id]);
        await audit(client, { type: "platform_admin", label: actor.label, ip: actor.ip, userAgent: actor.userAgent }, {
            action: "platform.owner_password_reset",
            entityType: "account",
            entityId: row.id,
            reason,
            retention: "financial",
        });
        return row;
    });
    await platformAudit(actor, "platform.owner_password_reset", { slug: tenant.slug, owner: owner.username, reason }, tenant.id);
    if (owner.email) {
        await sendMail({
            to: owner.email,
            subject: `[${tenant.display_name}] Mật khẩu owner đã được cấp lại`,
            text: `Nhà cung cấp vừa cấp lại mật khẩu tạm cho tài khoản owner ${owner.username}. Lý do: ${reason}. Nếu bạn không yêu cầu, hãy liên hệ nhà cung cấp ngay.`,
            html: `<p>Nhà cung cấp vừa cấp lại mật khẩu tạm cho tài khoản owner <b>${owner.username}</b>.</p><p>Lý do: ${reason}</p><p>Nếu bạn không yêu cầu, hãy liên hệ nhà cung cấp ngay.</p>`,
        }).catch((error) => console.error("Owner reset email failed:", error));
    }
    return ok({ ownerUsername: owner.username, temporaryPassword });
});
