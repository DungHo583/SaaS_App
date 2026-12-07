import { platformDb } from "@/lib/db";
import { HttpError, ok, readJson, route, text } from "@/lib/http";
import { sendMail } from "@/lib/mailer";
import { hashSecret, passwordPolicyError, verifySecret } from "@/lib/password";
import { platformAudit } from "@/lib/platform/audit";
import { requireMaster } from "@/lib/platform/auth";

/** Đổi mật khẩu master (bắt buộc ngay sau lần đăng nhập đầu). Kết thúc mọi phiên khác. */
export const POST = route(async (request) => {
    const actor = await requireMaster({ allowMustChange: true });
    const body = await readJson(request);
    const currentPassword = text(body.currentPassword, { max: 128, required: true, label: "Mật khẩu hiện tại" });
    const newPassword = text(body.newPassword, { max: 128, required: true, label: "Mật khẩu mới" });
    if (!verifySecret(currentPassword, actor.admin.password_hash)) throw new HttpError(400, "Mật khẩu hiện tại không đúng.");
    const policy = passwordPolicyError(newPassword);
    if (policy) throw new HttpError(400, policy);
    if (newPassword.length < 12) throw new HttpError(400, "Mật khẩu master phải có ít nhất 12 ký tự.");
    if (verifySecret(newPassword, actor.admin.password_hash)) throw new HttpError(400, "Mật khẩu mới phải khác mật khẩu hiện tại.");

    const db = platformDb();
    await db.query(
        "UPDATE platform_admins SET password_hash = $2, must_change_password = false, password_changed_at = now() WHERE id = $1",
        [actor.admin.id, hashSecret(newPassword)],
    );
    await db.query(
        "UPDATE platform_sessions SET ended_at = now(), end_reason = 'password_changed' WHERE admin_id = $1 AND id <> $2 AND ended_at IS NULL",
        [actor.admin.id, actor.sessionId],
    );
    await platformAudit(actor, "auth.password_changed");
    await sendMail({
        to: actor.admin.otp_email,
        subject: "Mật khẩu master vừa được đổi",
        text: `Mật khẩu tài khoản master ${actor.admin.username} vừa được đổi (IP ${actor.ip ?? "?"}). Nếu không phải bạn, dùng mã khôi phục để đăng nhập và đổi lại ngay.`,
        html: `<p>Mật khẩu tài khoản master <b>${actor.admin.username}</b> vừa được đổi (IP ${actor.ip ?? "?"}).</p><p>Nếu không phải bạn, dùng mã khôi phục để đăng nhập và đổi lại ngay.</p>`,
    }).catch((error) => console.error("Password-changed email failed:", error));
    return ok({ ok: true });
});
