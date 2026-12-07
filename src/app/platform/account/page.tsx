import { connection } from "next/server";
import PlatformAccount from "@/components/platform/PlatformAccount";
import { requireMasterPage } from "@/lib/platform/page-auth";

export const instant = false;

export default async function PlatformAccountPage() {
    await connection();
    const actor = await requireMasterPage({ allowMustChange: true });
    return <PlatformAccount username={actor.admin.username} mustChangePassword={actor.admin.must_change_password} />;
}
