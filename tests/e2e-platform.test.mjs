/**
 * E2E Module 1 — Quản trị nền tảng (master) + quán tạm ngưng.
 * Chạy trên DATABASE NỀN TẢNG RIÊNG (không đụng saas_platform thật), email ghi ra file để đọc OTP:
 *
 *   createdb saas_platform_e2e  (tests tự tạo qua migrate.mjs)
 *   PLATFORM_DATABASE_URL=.../saas_platform_e2e MAIL_TRANSPORT=file MAIL_FILE=/tmp/e2e-mail.jsonl npx next dev -p 3100
 *   PLATFORM_DATABASE_URL=.../saas_platform_e2e MAIL_FILE=/tmp/e2e-mail.jsonl node tests/e2e-platform.test.mjs <file_in_ra_cua_create-platform-admin>
 *
 * Kiểm tra cả yêu cầu bảo mật: KHÔNG response nào chứa hash / token / mật khẩu (trừ mật khẩu tạm hiển thị 1 lần).
 */
import fs from "node:fs";
import http from "node:http";
import pg from "pg";

const PORT = Number(process.env.E2E_PORT ?? 3100);
const PLATFORM = `admin-master.localhost:${PORT}`;
const MAIL_FILE = process.env.MAIL_FILE ?? "/tmp/e2e-mail.jsonl";
const platformDb = new pg.Client({ connectionString: process.env.PLATFORM_DATABASE_URL });
const adminOutput = fs.readFileSync(process.argv[2], "utf8");
const TEMP = adminOutput.match(/một lần, đổi ngay sau khi đăng nhập\): (.+)/)[1].trim();
const ADMIN_EMAIL = adminOutput.match(/OTP gửi tới (\S+)/)[1];
const SLUG = `e2e-quan-${Date.now().toString(36)}`;
let pass = 0, fail = 0;
const responses = [];
const check = (name, cond, extra = "") => { if (cond) { pass++; console.log("  ✓", name); } else { fail++; console.log("  ✗", name, extra); } };

function client(name) {
    const jar = new Map();
    return (host, method, path, body) => new Promise((resolve, reject) => {
        const payload = body === undefined ? undefined : JSON.stringify(body);
        const req = http.request({ host: "127.0.0.1", port: PORT, path, method, headers: {
            host, "user-agent": `e2e-${name}`, ...(payload ? { "content-type": "application/json" } : {}),
            cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "),
        } }, (res) => {
            for (const c of res.headers["set-cookie"] ?? []) { const [kv] = c.split(";"); const [k, v] = kv.split("="); if (/Max-Age=0|1970/i.test(c)) jar.delete(k); else jar.set(k, v); }
            let data = ""; res.on("data", (d) => data += d);
            res.on("end", () => { let json = null; try { json = JSON.parse(data); } catch {} responses.push({ path, json, raw: data }); resolve({ status: res.statusCode, body: json ?? {}, raw: data, headers: res.headers }); });
        });
        req.on("error", reject); if (payload) req.write(payload); req.end();
    });
}
function lastOtp(to) {
    const mails = fs.existsSync(MAIL_FILE) ? fs.readFileSync(MAIL_FILE, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)) : [];
    const mail = mails.filter((m) => m.to === to && /Mã xác thực (\d{6})/.test(m.subject)).at(-1);
    return mail?.subject.match(/(\d{6})/)[1];
}
const mailsTo = (to) => (fs.existsSync(MAIL_FILE) ? fs.readFileSync(MAIL_FILE, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)) : []).filter((m) => m.to === to);

await platformDb.connect();
const master = client("master"), master2 = client("master2"), owner = client("owner"), staff = client("staff"), guest = client("guest"), anon = client("anon");
const TENANT = `${SLUG}.localhost:${PORT}`;
const NEWPW = "Master#2026-Secure", OWNER_EMAIL = `owner-${SLUG}@test.local`;

console.log("1. Tách host master / quán");
let r = await anon(TENANT, "GET", "/api/platform/me");
check("API master trên host quán → 404", r.status === 404);
r = await anon(TENANT, "GET", "/platform");
check("trang master trên host quán → 404", r.status === 404);
r = await anon(PLATFORM, "GET", "/");
check("trang khách trên host master → chuyển về /platform", r.status === 307 && /\/platform$/.test(r.headers.location ?? ""), r.headers.location);
r = await anon(PLATFORM, "GET", "/api/public/menu");
check("API của quán trên host master → 404", r.status === 404);
r = await anon(PLATFORM, "GET", "/platform");
check("chưa đăng nhập → về /platform/login", r.status === 307 && /\/platform\/login/.test(r.headers.location ?? ""));

console.log("2. Đăng nhập master (mật khẩu → OTP)");
r = await master(PLATFORM, "POST", "/api/platform/login", { username: "master", password: "sai" });
check("sai mật khẩu → 401", r.status === 401);
r = await master(PLATFORM, "POST", "/api/platform/login", { username: "master", password: TEMP });
check("đúng mật khẩu → gửi OTP, email đã che", r.status === 200 && r.body.done === false && /\*\*\*/.test(r.body.sentTo), JSON.stringify(r.body));
const challengeId = r.body.challengeId;
r = await master(PLATFORM, "POST", "/api/platform/login/verify", { challengeId, code: "000000" });
check("OTP sai → 400", r.status === 400);
r = await master(PLATFORM, "POST", "/api/platform/login/verify", { challengeId, code: lastOtp(ADMIN_EMAIL) });
check("OTP đúng → đăng nhập, bắt đổi mật khẩu tạm", r.status === 200 && r.body.mustChangePassword === true, JSON.stringify(r.body));
r = await master(PLATFORM, "GET", "/api/platform/tenants");
check("còn mật khẩu tạm → 428", r.status === 428);
r = await master(PLATFORM, "POST", "/api/platform/password", { currentPassword: TEMP, newPassword: "Ngan#1aA" });
check("mật khẩu < 12 ký tự → 400", r.status === 400);
r = await master(PLATFORM, "POST", "/api/platform/password", { currentPassword: TEMP, newPassword: NEWPW });
check("đổi mật khẩu → 200", r.status === 200, JSON.stringify(r.body));
const stored = (await platformDb.query("SELECT password_hash, must_change_password FROM platform_admins WHERE username='master'")).rows[0];
check("DB chỉ lưu hash scrypt, hết cờ mật khẩu tạm", stored.password_hash.startsWith("scrypt$") && !stored.password_hash.includes(NEWPW) && !stored.must_change_password);
r = await master(PLATFORM, "GET", "/api/platform/me");
check("me: không có hash, email đã che, 10 mã khôi phục", r.status === 200 && !("password_hash" in (r.body.admin ?? {})) && /\*\*\*/.test(r.body.admin.otpEmail) && r.body.recoveryCodesRemaining === 10);

console.log("3. Tạo & quản lý quán");
r = await master(PLATFORM, "POST", "/api/platform/tenants", { slug: "admin-master", displayName: "X", ownerUsername: "o", ownerName: "O", ownerEmail: OWNER_EMAIL });
check("subdomain dành riêng → 400", r.status === 400);
r = await master(PLATFORM, "POST", "/api/platform/tenants", { slug: SLUG, displayName: "Quán E2E", ownerUsername: "chu.quan", ownerName: "Chủ quán", ownerEmail: OWNER_EMAIL });
check("tạo quán → 201 + mật khẩu tạm owner", r.status === 201 && r.body.temporaryPassword?.length === 12, JSON.stringify(r.body));
const tenantId = r.body.tenantId;
let ownerTemp = r.body.temporaryPassword;
r = await master(PLATFORM, "POST", "/api/platform/tenants", { slug: SLUG, displayName: "Trùng", ownerUsername: "a.b", ownerName: "A", ownerEmail: OWNER_EMAIL });
check("trùng subdomain → 409", r.status === 409);
const tenantRow = (await platformDb.query("SELECT status, schema_version, db_name FROM tenants WHERE id=$1", [tenantId])).rows[0];
check("quán active, schema mới nhất", tenantRow.status === "active" && tenantRow.schema_version === "0002", JSON.stringify(tenantRow));
const tenantDb = new pg.Client({ connectionString: process.env.PLATFORM_DATABASE_URL.replace(/\/[^/]+$/, `/${tenantRow.db_name}`) });
await tenantDb.connect();
r = await owner(TENANT, "POST", "/api/auth/login", { username: "chu.quan", password: ownerTemp });
check("owner đăng nhập quán mới bằng mật khẩu tạm", r.status === 200 && r.body.mustChangePassword === true);
r = await master(PLATFORM, "GET", "/api/platform/tenants");
check("danh sách quán có quán mới, email owner đã che", r.status === 200 && r.body.tenants.some((t) => t.id === tenantId && /\*\*\*/.test(t.owner_email)));
r = await master(PLATFORM, "GET", `/api/platform/tenants/${tenantId}`);
check("chi tiết quán", r.status === 200 && r.body.owner?.username === "chu.quan" && r.body.counts.audit_broken_at === null);
const seen = (await tenantDb.query("SELECT count(*)::int c FROM audit_log WHERE actor_type='platform_admin' AND action='platform.tenant_viewed'")).rows[0].c;
check("master xem quán → ghi vào log CỦA QUÁN", seen >= 1);
r = await master(PLATFORM, "POST", `/api/platform/tenants/${tenantId}/reset-owner`, {});
check("cấp lại mật khẩu owner thiếu lý do → 400", r.status === 400);
r = await master(PLATFORM, "POST", `/api/platform/tenants/${tenantId}/reset-owner`, { reason: "Owner gọi báo quên mật khẩu" });
check("cấp lại mật khẩu owner → mật khẩu tạm mới", r.status === 200 && r.body.temporaryPassword && r.body.temporaryPassword !== ownerTemp);
const resetTemp = r.body.temporaryPassword;
r = await owner(TENANT, "POST", "/api/auth/login", { username: "chu.quan", password: ownerTemp });
check("mật khẩu tạm cũ hết hiệu lực", r.status === 401);
ownerTemp = resetTemp;
r = await owner(TENANT, "POST", "/api/auth/login", { username: "chu.quan", password: ownerTemp });
check("đăng nhập bằng mật khẩu tạm mới", r.status === 200);
await owner(TENANT, "POST", "/api/auth/first-login", { newPassword: "Owner#2026x", pin: "135792" });
r = await owner(TENANT, "POST", "/api/admin/accounts", { username: "nv.a", fullName: "NV A", accountType: "staff", roles: ["order"] });
const staffTemp = r.body.temporaryPassword;
await staff(TENANT, "POST", "/api/auth/login", { username: "nv.a", password: staffTemp });
r = await staff(TENANT, "POST", "/api/auth/first-login", { newPassword: "Staff#2026x", pin: "246813" });
check("quán mới vận hành bình thường (owner cấp nhân viên)", r.status === 200);
check("có email báo owner khi cấp lại mật khẩu", mailsTo(OWNER_EMAIL).some((m) => /cấp lại/.test(m.subject)));

console.log("4. Tạm ngưng / mở lại");
r = await master(PLATFORM, "PATCH", `/api/platform/tenants/${tenantId}`, { action: "suspend" });
check("tạm ngưng thiếu lý do → 400", r.status === 400);
r = await master(PLATFORM, "PATCH", `/api/platform/tenants/${tenantId}`, { action: "suspend", reason: "Chưa gia hạn" });
check("tạm ngưng → 200", r.status === 200);
r = await guest(TENANT, "GET", "/api/public/menu");
check("khách không xem được thực đơn", r.status === 403 && r.body.code === "tenant_suspended");
r = await staff(TENANT, "GET", "/api/staff/board");
check("nhân viên bị chặn", r.status === 403 || r.status === 401);
r = await staff(TENANT, "POST", "/api/auth/login", { username: "nv.a", password: "Staff#2026x" });
check("nhân viên không đăng nhập được", r.status === 403 && r.body.code === "tenant_suspended");
r = await owner(TENANT, "POST", "/api/auth/login", { username: "chu.quan", password: "Owner#2026x" });
check("owner vẫn đăng nhập được", r.status === 200, JSON.stringify(r.body));
await owner(TENANT, "POST", "/api/auth/pin", { pin: "135792" });
r = await owner(TENANT, "GET", "/api/admin/settings");
check("owner xem được cài đặt", r.status === 200);
r = await owner(TENANT, "PATCH", "/api/admin/settings", { address: "Đổi khi tạm ngưng" });
check("owner KHÔNG sửa được dữ liệu", r.status === 403 && r.body.code === "tenant_suspended", JSON.stringify(r.body));
r = await owner(TENANT, "GET", "/api/admin/export?type=menu");
check("owner xuất được CSV", r.status === 200 && r.raw.startsWith("﻿") && /text\/csv/.test(r.headers["content-type"]));
r = await owner(TENANT, "GET", "/api/admin/export?type=audit");
check("xuất nhật ký vẫn cần OTP", r.status === 403 && r.body.code === "otp_required");
r = await master(PLATFORM, "PATCH", `/api/platform/tenants/${tenantId}`, { action: "reactivate" });
r = await guest(TENANT, "GET", "/api/public/menu");
check("mở lại → khách dùng được ngay", r.status === 200);
const logged = (await tenantDb.query("SELECT array_agg(action ORDER BY id) a FROM audit_log WHERE actor_type='platform_admin'")).rows[0].a;
check("log quán có tạm ngưng / mở lại / cấp lại mật khẩu do master", ["platform.tenant_suspended", "platform.tenant_reactivated", "platform.owner_password_reset"].every((a) => logged.includes(a)), logged.join());

console.log("5. Đổi email nhận OTP (2 bước)");
const NEW_EMAIL = `master-new-${SLUG}@test.local`;
r = await master(PLATFORM, "POST", "/api/platform/email-change", { newEmail: NEW_EMAIL, currentPassword: "sai" });
check("sai mật khẩu → 400", r.status === 400);
r = await master(PLATFORM, "POST", "/api/platform/email-change", { newEmail: NEW_EMAIL, currentPassword: NEWPW });
check("bước 1: OTP gửi tới email CŨ", r.status === 200 && r.body.step === "old");
let change = r.body;
r = await master(PLATFORM, "POST", "/api/platform/email-change/verify", { changeId: change.changeId, challengeId: change.challengeId, code: lastOtp(ADMIN_EMAIL) });
check("xác thực email cũ → OTP gửi tới email MỚI", r.status === 200 && r.body.step === "new");
change = r.body;
r = await master(PLATFORM, "POST", "/api/platform/email-change/verify", { changeId: change.changeId, challengeId: change.challengeId, code: lastOtp(NEW_EMAIL) });
check("xác thực email mới → hoàn tất", r.status === 200 && r.body.step === "done");
check("DB đổi email + email cũ nhận thông báo", (await platformDb.query("SELECT otp_email FROM platform_admins WHERE username='master'")).rows[0].otp_email === NEW_EMAIL && mailsTo(ADMIN_EMAIL).some((m) => /đã được đổi/.test(m.subject)));

console.log("6. Mã khôi phục");
r = await master(PLATFORM, "POST", "/api/platform/recovery-codes", { currentPassword: NEWPW });
check("tạo bộ mã mới → 10 mã", r.status === 200 && r.body.codes?.length === 10);
const code = r.body.codes[0];
r = await master2(PLATFORM, "POST", "/api/platform/login", { username: "master", password: NEWPW, recoveryCode: code });
check("đăng nhập bằng mã khôi phục (không cần OTP)", r.status === 200 && r.body.done === true);
r = await master2(PLATFORM, "POST", "/api/platform/login", { username: "master", password: NEWPW, recoveryCode: code });
check("dùng lại mã → 401", r.status === 401);
check("email cảnh báo dùng mã khôi phục", mailsTo(NEW_EMAIL).some((m) => /mã khôi phục/.test(m.subject)));

console.log("7. Bảo mật");
const leaks = responses.filter(({ json, raw, path }) => {
    const text = raw ?? "";
    if (/scrypt\$|"(password_hash|pin_hash|token_hash|code_hash|row_hash|prev_hash)"/.test(text)) return true;
    return json && typeof json === "object" && /"(password|pin|token)":/.test(JSON.stringify(json)) && !path.includes("login");
});
check(`không response nào lộ hash / token / mật khẩu (${responses.length} response)`, leaks.length === 0, leaks.map((l) => l.path).join(", "));
let immutable = false;
try { await platformDb.query("UPDATE platform_audit_log SET action='x'"); } catch { immutable = true; }
check("log nền tảng không sửa được", immutable);
for (let i = 0; i < 5; i++) await anon(PLATFORM, "POST", "/api/platform/login", { username: "master", password: "sai-nua" });
r = await anon(PLATFORM, "POST", "/api/platform/login", { username: "master", password: NEWPW });
check("sai 5 lần → khoá 15 phút (kể cả mật khẩu đúng)", r.status === 429);

console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
await tenantDb.end();
await platformDb.end();
process.exitCode = fail ? 1 : 0;
