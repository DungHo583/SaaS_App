import { platformDb } from "@/lib/db";
import { HttpError, ok, readJson, route, text, uuid } from "@/lib/http";
import { maskEmail, sendMail } from "@/lib/mailer";
import { platformAudit } from "@/lib/platform/audit";
import { requireMaster, sendPlatformOtp, verifyPlatformOtp } from "@/lib/platform/auth";

/** Xác thực từng bước đổi email: email cũ → email mới → hoàn tất (thứ tự do CHECK trong DB bảo đảm). */
export const POST = route(async (request) => {
    const actor = await requireMaster();
    const body = await readJson(request);
    const changeId = uuid(body.changeId, "Mã yêu cầu");
    const challengeId = uuid(body.challengeId, "Mã xác thực");
    const code = text(body.code, { max: 6, required: true, label: "Mã OTP" });
    const db = platformDb();

    const change = (await db.query(
        `SELECT * FROM platform_email_changes
         WHERE id = $1 AND admin_id = $2 AND completed_at IS NULL AND cancelled_at IS NULL AND expires_at > now()`,
        [changeId, actor.admin.id],
    )).rows[0];
    if (!change) throw new HttpError(400, "Yêu cầu đổi email đã hết hạn. Bắt đầu lại.");

    const purpose = change.old_verified_at ? "change_email_new" : "change_email_old";
    const challenge = await verifyPlatformOtp(challengeId, purpose, code);
    if (challenge.email_change_id !== changeId || challenge.admin_id !== actor.admin.id) throw new HttpError(400, "Mã xác thực không thuộc yêu cầu này.");

    if (purpose === "change_email_old") {
        await db.query("UPDATE platform_email_changes SET old_verified_at = now() WHERE id = $1", [changeId]);
        const next = await sendPlatformOtp(actor.admin.id, "change_email_new", change.new_email, changeId);
        await platformAudit(actor, "account.email_change_old_verified");
        return ok({ changeId, step: "new", ...next });
    }

    await db.query("UPDATE platform_email_changes SET new_verified_at = now(), completed_at = now() WHERE id = $1", [changeId]);
    await db.query("UPDATE platform_admins SET otp_email = $2 WHERE id = $1", [actor.admin.id, change.new_email]);
    await db.query(
        "UPDATE platform_sessions SET ended_at = now(), end_reason = 'email_changed' WHERE admin_id = $1 AND id <> $2 AND ended_at IS NULL",
        [actor.admin.id, actor.sessionId],
    );
    await platformAudit(actor, "account.email_changed", { from: maskEmail(change.old_email), to: maskEmail(change.new_email) });
    await sendMail({
        to: change.old_email,
        subject: "Email nhận OTP của master đã được đổi",
        text: `Email nhận OTP của tài khoản master ${actor.admin.username} đã đổi sang ${maskEmail(change.new_email)}. Nếu không phải bạn, dùng mã khôi phục để đăng nhập ngay.`,
        html: `<p>Email nhận OTP của tài khoản master <b>${actor.admin.username}</b> đã đổi sang ${maskEmail(change.new_email)}.</p><p>Nếu không phải bạn, dùng mã khôi phục để đăng nhập ngay.</p>`,
    }).catch((error) => console.error("Email-changed notice failed:", error));
    return ok({ changeId, step: "done", otpEmail: maskEmail(change.new_email) });
});
