import { platformDb } from "@/lib/db";
import { ok, route } from "@/lib/http";
import { publicAdmin, requireMaster } from "@/lib/platform/auth";

/** Thông tin tài khoản master (không có hash; email đã che) + số mã khôi phục còn lại. */
export const GET = route(async () => {
    const actor = await requireMaster({ allowMustChange: true });
    const codes = await platformDb().query(
        "SELECT count(*)::int AS remaining FROM platform_recovery_codes WHERE admin_id = $1 AND used_at IS NULL",
        [actor.admin.id],
    );
    return ok({ admin: publicAdmin(actor.admin), recoveryCodesRemaining: codes.rows[0].remaining });
});
