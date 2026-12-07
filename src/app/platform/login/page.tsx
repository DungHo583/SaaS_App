import { connection } from "next/server";
import PlatformLogin from "@/components/platform/PlatformLogin";
import { requirePlatformHostPage } from "@/lib/platform/page-auth";

export const instant = false;

export default async function PlatformLoginPage() {
    await connection();
    await requirePlatformHostPage();
    return <PlatformLogin />;
}
