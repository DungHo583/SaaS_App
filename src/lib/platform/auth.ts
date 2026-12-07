import { randomInt } from "node:crypto";
import { cookies } from "next/headers";
import { cookieOptions, randomToken, requestMeta, sha256 } from "@/lib/auth";
import { platformDb } from "@/lib/db";
import { HttpError } from "@/lib/http";
import { maskEmail, sendMail } from "@/lib/mailer";
import { hashSecret, verifySecret } from "@/lib/password";
import type { PlatformActor } from "./audit";
import { requirePlatformHost } from "./host";

/**
 * Xác thực master (BUSINESS_PROCESS mục 9): username + mật khẩu → OTP email → phiên.
 * Cookie bn_master chỉ gắn với admin-master.<domain>; DB lưu SHA-256 của token.
 * Phiên hết hạn sau 8 giờ, hoặc 30 phút không thao tác.
 */
export const MASTER_COOKIE = "bn_master";
const SESSION_HOURS = 8;
const IDLE_MINUTES = 30;

export type PlatformAdmin = { id: string; username: string; otp_email: string; must_change_password: boolean; password_hash: string };
export type MasterActor = PlatformActor & { admin: PlatformAdmin; sessionId: string };

/** Thông tin an toàn để trả cho client (không có hash, không có email đầy đủ). */
export const publicAdmin = (admin: PlatformAdmin) => ({
    username: admin.username,
    otpEmail: maskEmail(admin.otp_email),
    mustChangePassword: admin.must_change_password,
});

export async function getMasterActor(): Promise<MasterActor | null> {
    await requirePlatformHost();
    const token = (await cookies()).get(MASTER_COOKIE)?.value;
    if (!token) return null;
    const db = platformDb();
    const row = (await db.query(
        `SELECT s.id AS session_id, s.last_seen_at, a.id, a.username, a.otp_email, a.must_change_password, a.password_hash
         FROM platform_sessions s JOIN platform_admins a ON a.id = s.admin_id
         WHERE s.token_hash = $1 AND s.ended_at IS NULL AND s.expires_at > now() AND a.is_active`,
        [sha256(token)],
    )).rows[0];
    if (!row) return null;
    if (Date.now() - new Date(row.last_seen_at).getTime() > IDLE_MINUTES * 60_000) {
        await db.query("UPDATE platform_sessions SET ended_at = now(), end_reason = 'idle' WHERE id = $1", [row.session_id]);
        return null;
    }
    await db.query("UPDATE platform_sessions SET last_seen_at = now() WHERE id = $1", [row.session_id]);
    const meta = await requestMeta();
    const { session_id, last_seen_at: _lastSeen, ...admin } = row;
    void _lastSeen;
    return { admin, sessionId: session_id, adminId: admin.id, label: `master:${admin.username}`, ...meta };
}

/** 401 = cần đăng nhập; 428 = phải đổi mật khẩu tạm trước. */
export async function requireMaster({ allowMustChange = false } = {}): Promise<MasterActor> {
    const actor = await getMasterActor();
    if (!actor) throw new HttpError(401, "Phiên đăng nhập master đã hết hạn. Vui lòng đăng nhập lại.", "login_required");
    if (actor.admin.must_change_password && !allowMustChange) {
        throw new HttpError(428, "Cần đổi mật khẩu tạm trước khi tiếp tục.", "password_change_required");
    }
    return actor;
}

export async function startMasterSession(adminId: string) {
    const token = randomToken();
    const meta = await requestMeta();
    await platformDb().query(
        `INSERT INTO platform_sessions (admin_id, token_hash, expires_at, ip, user_agent)
         VALUES ($1, $2, now() + make_interval(hours => $3), $4, $5)`,
        [adminId, sha256(token), SESSION_HOURS, meta.ip, meta.userAgent.slice(0, 300)],
    );
    await platformDb().query("UPDATE platform_admins SET last_login_at = now(), failed_login_attempts = 0, locked_until = NULL WHERE id = $1", [adminId]);
    (await cookies()).set(MASTER_COOKIE, token, cookieOptions(SESSION_HOURS * 3600));
}

export type PlatformOtpPurpose = "login" | "change_email_old" | "change_email_new";

const OTP_LABELS: Record<PlatformOtpPurpose, string> = {
    login: "đăng nhập trang quản trị nền tảng",
    change_email_old: "xác nhận đổi email nhận OTP (email hiện tại)",
    change_email_new: "xác nhận email nhận OTP mới",
};

/** Gửi OTP 6 số (hết hạn 5 phút, tối đa 5 lần nhập). Trả id challenge + email đã che. */
export async function sendPlatformOtp(adminId: string, purpose: PlatformOtpPurpose, sentTo: string, emailChangeId: string | null = null) {
    const db = platformDb();
    const recent = await db.query(
        "SELECT count(*)::int AS count FROM platform_otp_challenges WHERE admin_id = $1 AND created_at > now() - interval '10 minutes'",
        [adminId],
    );
    if (recent.rows[0].count >= 6) throw new HttpError(429, "Đã gửi quá nhiều mã. Vui lòng thử lại sau 10 phút.");
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    const meta = await requestMeta();
    const challenge = (await db.query(
        `INSERT INTO platform_otp_challenges (admin_id, purpose, email_change_id, sent_to, code_hash, expires_at, ip)
         VALUES ($1, $2, $3, $4, $5, now() + interval '5 minutes', $6) RETURNING id`,
        [adminId, purpose, emailChangeId, sentTo, hashSecret(code), meta.ip],
    )).rows[0];
    await sendMail({
        to: sentTo,
        subject: `Mã xác thực ${code} - Quản trị nền tảng`,
        text: `Mã xác thực để ${OTP_LABELS[purpose]}: ${code}\nMã hết hạn sau 5 phút. Nếu không phải bạn, hãy đổi mật khẩu master ngay.`,
        html: `<p>Mã xác thực để <b>${OTP_LABELS[purpose]}</b>:</p><p style="font-size:28px;font-weight:700;letter-spacing:6px">${code}</p><p>Mã hết hạn sau 5 phút. Nếu không phải bạn, hãy đổi mật khẩu master ngay.</p>`,
    });
    return { challengeId: challenge.id as string, sentTo: maskEmail(sentTo) };
}

/** Xác thực OTP; sai quá 5 lần hoặc hết hạn → phải gửi mã mới. Trả bản ghi challenge. */
export async function verifyPlatformOtp(challengeId: string, purpose: PlatformOtpPurpose, code: string) {
    const db = platformDb();
    const row = (await db.query(
        "SELECT * FROM platform_otp_challenges WHERE id = $1 AND purpose = $2",
        [challengeId, purpose],
    )).rows[0];
    if (!row || row.consumed_at || new Date(row.expires_at) < new Date() || row.attempts >= 5) {
        throw new HttpError(400, "Mã xác thực đã hết hạn. Vui lòng gửi mã mới.", "otp_expired");
    }
    if (!/^\d{6}$/.test(code) || !verifySecret(code, row.code_hash)) {
        await db.query("UPDATE platform_otp_challenges SET attempts = attempts + 1 WHERE id = $1", [challengeId]);
        throw new HttpError(400, `Mã xác thực không đúng (còn ${Math.max(0, 4 - row.attempts)} lần thử).`, "otp_wrong");
    }
    await db.query("UPDATE platform_otp_challenges SET consumed_at = now() WHERE id = $1", [challengeId]);
    return row as { id: string; admin_id: string; email_change_id: string | null; sent_to: string };
}
