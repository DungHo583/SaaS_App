import { requestMeta } from "@/lib/auth";
import { platformDb } from "@/lib/db";
import { HttpError, ok, optionalText, readJson, route, text } from "@/lib/http";
import { MailNotConfiguredError, sendMail } from "@/lib/mailer";
import { verifySecret } from "@/lib/password";
import { platformAudit } from "@/lib/platform/audit";
import { sendPlatformOtp, startMasterSession } from "@/lib/platform/auth";
import { requirePlatformHost } from "@/lib/platform/host";

const MAX_FAILURES = 5;
const LOCK_MINUTES = 15;

/**
 * Bước 1 đăng nhập master: username + mật khẩu → gửi OTP về email (bước 2: /login/verify).
 * Mất email: dùng 1 mã khôi phục thay cho OTP (mã chỉ dùng 1 lần, có email cảnh báo).
 */
export const POST = route(async (request) => {
    await requirePlatformHost();
    const body = await readJson(request);
    const username = text(body.username, { max: 32, required: true, label: "Username" }).toLowerCase();
    const password = text(body.password, { max: 128, required: true, label: "Mật khẩu" });
    const recoveryCode = optionalText(body.recoveryCode, { max: 20, label: "Mã khôi phục" })?.toUpperCase().replace(/\s/g, "") ?? null;
    const meta = await requestMeta();
    const db = platformDb();
    const actor = { adminId: null, label: username, ...meta };

    const admin = (await db.query("SELECT * FROM platform_admins WHERE username = $1 AND is_active", [username])).rows[0];
    if (admin?.locked_until && new Date(admin.locked_until) > new Date()) {
        throw new HttpError(429, `Tài khoản tạm khoá do đăng nhập sai nhiều lần. Thử lại sau ${LOCK_MINUTES} phút.`);
    }
    if (!admin || !verifySecret(password, admin.password_hash)) {
        if (admin) {
            await db.query(
                `UPDATE platform_admins SET failed_login_attempts = failed_login_attempts + 1,
                        locked_until = CASE WHEN failed_login_attempts + 1 >= $2 THEN now() + make_interval(mins => $3) END
                 WHERE id = $1`,
                [admin.id, MAX_FAILURES, LOCK_MINUTES],
            );
        }
        await platformAudit(actor, "auth.login_failed");
        throw new HttpError(401, "Sai username hoặc mật khẩu.");
    }

    if (recoveryCode) {
        const codes = (await db.query("SELECT id, code_hash FROM platform_recovery_codes WHERE admin_id = $1 AND used_at IS NULL", [admin.id])).rows;
        const match = codes.find((code) => verifySecret(recoveryCode, code.code_hash));
        if (!match) {
            await platformAudit({ ...actor, adminId: admin.id }, "auth.recovery_code_failed");
            throw new HttpError(401, "Mã khôi phục không đúng hoặc đã được dùng.");
        }
        await db.query("UPDATE platform_recovery_codes SET used_at = now() WHERE id = $1", [match.id]);
        await startMasterSession(admin.id);
        await platformAudit({ ...actor, adminId: admin.id, label: `master:${admin.username}` }, "auth.login_recovery_code", { remaining: codes.length - 1 });
        await sendMail({
            to: admin.otp_email,
            subject: "Cảnh báo: mã khôi phục master vừa được dùng",
            text: `Tài khoản master ${admin.username} vừa đăng nhập bằng mã khôi phục (còn ${codes.length - 1} mã). IP: ${meta.ip ?? "?"}. Nếu không phải bạn, hãy đổi mật khẩu và tạo lại mã khôi phục ngay.`,
            html: `<p>Tài khoản master <b>${admin.username}</b> vừa đăng nhập bằng mã khôi phục (còn ${codes.length - 1} mã). IP: ${meta.ip ?? "?"}.</p><p>Nếu không phải bạn, hãy đổi mật khẩu và tạo lại mã khôi phục ngay.</p>`,
        }).catch((error) => console.error("Recovery-code alert email failed:", error));
        return ok({ done: true, mustChangePassword: admin.must_change_password });
    }

    try {
        const challenge = await sendPlatformOtp(admin.id, "login", admin.otp_email);
        await platformAudit({ ...actor, adminId: admin.id }, "auth.otp_sent");
        return ok({ done: false, ...challenge });
    } catch (error) {
        if (error instanceof HttpError) throw error;
        if (error instanceof MailNotConfiguredError) throw new HttpError(503, "Máy chủ chưa cấu hình gửi email. Dùng mã khôi phục để đăng nhập.");
        console.error("Platform OTP email failed:", error);
        throw new HttpError(502, "Không gửi được email OTP. Thử lại, hoặc dùng mã khôi phục.");
    }
});
