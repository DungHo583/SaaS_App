import { platformDb } from "@/lib/db";
import { HttpError, ok, readJson, route, text } from "@/lib/http";
import { isValidEmail } from "@/lib/mailer";
import { verifySecret } from "@/lib/password";
import { platformAudit } from "@/lib/platform/audit";
import { requireMaster, sendPlatformOtp } from "@/lib/platform/auth";

/**
 * Bắt đầu đổi email nhận OTP (BUSINESS_PROCESS mục 9): mật khẩu hiện tại → OTP gửi về EMAIL CŨ.
 * Bước tiếp: /email-change/verify (email cũ) → OTP gửi về email mới → /email-change/verify (email mới) → hoàn tất.
 */
export const POST = route(async (request) => {
    const actor = await requireMaster();
    const body = await readJson(request);
    const currentPassword = text(body.currentPassword, { max: 128, required: true, label: "Mật khẩu hiện tại" });
    const newEmail = text(body.newEmail, { max: 254, required: true, label: "Email mới" }).toLowerCase();
    if (!verifySecret(currentPassword, actor.admin.password_hash)) throw new HttpError(400, "Mật khẩu hiện tại không đúng.");
    if (!isValidEmail(newEmail)) throw new HttpError(400, "Email mới không hợp lệ.");
    if (newEmail === actor.admin.otp_email) throw new HttpError(400, "Email mới trùng email hiện tại.");

    const db = platformDb();
    await db.query(
        "UPDATE platform_email_changes SET cancelled_at = now() WHERE admin_id = $1 AND completed_at IS NULL AND cancelled_at IS NULL",
        [actor.admin.id],
    );
    const change = (await db.query(
        `INSERT INTO platform_email_changes (admin_id, old_email, new_email, expires_at)
         VALUES ($1, $2, $3, now() + interval '30 minutes') RETURNING id`,
        [actor.admin.id, actor.admin.otp_email, newEmail],
    )).rows[0];
    const challenge = await sendPlatformOtp(actor.admin.id, "change_email_old", actor.admin.otp_email, change.id);
    await platformAudit(actor, "account.email_change_started");
    return ok({ changeId: change.id, step: "old", ...challenge });
});
