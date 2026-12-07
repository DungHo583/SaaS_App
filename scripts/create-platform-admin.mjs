/**
 * Tạo tài khoản quản trị nền tảng (master) — chỉ được có 1 tài khoản đang hoạt động.
 *
 *   node --env-file=.env.local scripts/create-platform-admin.mjs <username> <email_nhan_otp>
 *
 * In ra MỘT lần: mật khẩu tạm 12 ký tự (bắt buộc đổi sau lần đăng nhập đầu) và 10 mã khôi phục
 * (dùng khi mất quyền truy cập email). DB chỉ lưu hash (scrypt, salt riêng cho từng giá trị).
 */
import { randomInt } from "node:crypto";
import pg from "pg";
import { platformUrl } from "./migrate.mjs";
import { generateTemporaryPassword, hashSecret } from "./lib/password.mjs";

const [username, email] = process.argv.slice(2);
if (!username || !email) {
    console.error("Cách dùng: create-platform-admin.mjs <username> <email_nhan_otp>");
    process.exit(2);
}

/** Mã khôi phục dạng XXXXX-XXXXX (bảng chữ không gây nhầm lẫn). */
function generateRecoveryCode() {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const chars = Array.from({ length: 10 }, () => alphabet[randomInt(alphabet.length)]);
    return `${chars.slice(0, 5).join("")}-${chars.slice(5).join("")}`;
}

const client = new pg.Client({ connectionString: platformUrl() });
await client.connect();
try {
    await client.query("BEGIN");
    const existing = await client.query("SELECT username FROM platform_admins WHERE is_active");
    if (existing.rowCount) throw new Error(`Đã có tài khoản master đang hoạt động (${existing.rows[0].username}). Chỉ được có 1 tài khoản.`);

    const password = generateTemporaryPassword(12);
    const admin = (await client.query(
        `INSERT INTO platform_admins (username, otp_email, password_hash, must_change_password)
         VALUES ($1, $2, $3, true) RETURNING id`,
        [username.toLowerCase(), email.toLowerCase(), hashSecret(password)],
    )).rows[0];
    const codes = Array.from({ length: 10 }, generateRecoveryCode);
    for (const code of codes) {
        await client.query("INSERT INTO platform_recovery_codes (admin_id, code_hash) VALUES ($1, $2)", [admin.id, hashSecret(code)]);
    }
    await client.query(
        "INSERT INTO platform_audit_log (admin_id, actor_label, action, details) VALUES ($1, 'system', 'platform_admin.created', $2)",
        [admin.id, JSON.stringify({ username, otp_email: email.replace(/^(.).*(@.*)$/, "$1***$2") })],
    );
    await client.query("COMMIT");

    console.log(`Đã tạo tài khoản master "${username}" — OTP gửi tới ${email}`);
    console.log(`Mật khẩu tạm (chỉ hiển thị một lần, đổi ngay sau khi đăng nhập): ${password}`);
    console.log("Mã khôi phục (mỗi mã dùng 1 lần, cất ở nơi an toàn ngoài máy tính):");
    for (const code of codes) console.log(`  ${code}`);
} catch (error) {
    await client.query("ROLLBACK");
    console.error(error.message);
    process.exitCode = 1;
} finally {
    await client.end();
}
