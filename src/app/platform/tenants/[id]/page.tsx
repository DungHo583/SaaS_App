import { connection } from "next/server";
import TenantDetail from "@/components/platform/TenantDetail";
import { requireMasterPage } from "@/lib/platform/page-auth";

export const instant = false;

export default async function PlatformTenantPage({ params }: { params: Promise<{ id: string }> }) {
    await connection();
    const actor = await requireMasterPage();
    const { id } = await params;
    return <TenantDetail username={actor.admin.username} tenantId={id} />;
}
