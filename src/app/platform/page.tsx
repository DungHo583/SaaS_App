import { connection } from "next/server";
import PlatformDashboard from "@/components/platform/PlatformDashboard";
import { requireMasterPage } from "@/lib/platform/page-auth";

export const instant = false;

export default async function PlatformPage() {
    await connection();
    const actor = await requireMasterPage();
    return <PlatformDashboard username={actor.admin.username} />;
}
