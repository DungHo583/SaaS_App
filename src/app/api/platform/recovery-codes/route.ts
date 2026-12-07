import { platformDb, withTransaction } from "@/lib/db";
import { HttpError, ok, readJson, route, text } from "@/lib/http";
import { sendMail } from "@/lib/mailer";
import { generateRecoveryCode, hashSecret, verifySecret } from "@/lib/password";
import { platformAudit } from "@/lib/platform/audit";
import { requireMaster } from "@/lib/platform/auth";

/** Tạo bộ 10 mã khôi phục mới (bộ cũ mất hiệu lực). Mã chỉ trả về MỘT lần; DB lưu hash. */
export const POST = route(async (request) => {
    const actor = await requireMaster();
    const currentPassword = text((await readJson(request)).currentPassword, { max: 128, required: true, label: "Mật khẩu hiện tại" });
    if (!verifySecret(currentPassword, actor.admin.password_hash)) throw new HttpError(400, "Mật khẩu hiện tại không đúng.");

    const codes = Array.from({ length: 10 }, generateRecoveryCode);
    await withTransaction(platformDb(), async (client) => {
        await client.query("UPDATE platform_recovery_codes SET used_at = now() WHERE admin_id = $1 AND used_at IS NULL", [actor.admin.id]);
        for (const code of codes) {
            await client.query("INSERT INTO platform_recovery_codes (admin_id, code_hash) VALUES ($1, $2)", [actor.admin.id, hashSecret(code)]);
        }
        await platformAudit(actor, "account.recovery_codes_regenerated", undefined, null, client);
    });
    await sendMail({
        to: actor.admin.otp_email,
        subject: "Mã khôi phục master vừa được tạo lại",
        text: `Bộ mã khôi phục của tài khoản master ${actor.admin.username} vừa được tạo lại; bộ cũ đã mất hiệu lực. Nếu không phải bạn, đổi mật khẩu ngay.`,
        html: `<p>Bộ mã khôi phục của tài khoản master <b>${actor.admin.username}</b> vừa được tạo lại; bộ cũ đã mất hiệu lực.</p><p>Nếu không phải bạn, đổi mật khẩu ngay.</p>`,
    }).catch((error) => console.error("Recovery-codes notice failed:", error));
    return ok({ codes });
});
