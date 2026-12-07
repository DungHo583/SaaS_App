import { requestMeta } from "@/lib/auth";
import { platformDb } from "@/lib/db";
import { ok, readJson, route, text, uuid } from "@/lib/http";
import { platformAudit } from "@/lib/platform/audit";
import { startMasterSession, verifyPlatformOtp } from "@/lib/platform/auth";
import { requirePlatformHost } from "@/lib/platform/host";

/** Bước 2 đăng nhập master: mã OTP 6 số → tạo phiên (cookie bn_master). */
export const POST = route(async (request) => {
    await requirePlatformHost();
    const body = await readJson(request);
    const challenge = await verifyPlatformOtp(uuid(body.challengeId, "Mã xác thực"), "login", text(body.code, { max: 6, required: true, label: "Mã OTP" }));
    const admin = (await platformDb().query("SELECT id, username, must_change_password FROM platform_admins WHERE id = $1 AND is_active", [challenge.admin_id])).rows[0];
    await startMasterSession(admin.id);
    await platformAudit({ adminId: admin.id, label: `master:${admin.username}`, ...(await requestMeta()) }, "auth.login");
    return ok({ done: true, mustChangePassword: admin.must_change_password });
});
