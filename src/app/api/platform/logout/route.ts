import { cookies } from "next/headers";
import { platformDb } from "@/lib/db";
import { ok, route } from "@/lib/http";
import { platformAudit } from "@/lib/platform/audit";
import { getMasterActor, MASTER_COOKIE } from "@/lib/platform/auth";

export const POST = route(async () => {
    const actor = await getMasterActor();
    if (actor) {
        await platformDb().query("UPDATE platform_sessions SET ended_at = now(), end_reason = 'logout' WHERE id = $1", [actor.sessionId]);
        await platformAudit(actor, "auth.logout");
    }
    (await cookies()).delete(MASTER_COOKIE);
    return ok({ ok: true });
});
