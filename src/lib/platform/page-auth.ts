import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { getMasterActor } from "./auth";
import { isPlatformHost } from "./host";

/** Bảo vệ trang master: sai host → 404; chưa đăng nhập → /platform/login; còn mật khẩu tạm → /platform/account. */
export async function requireMasterPage({ allowMustChange = false } = {}) {
    if (!isPlatformHost((await headers()).get("host") ?? "")) notFound();
    const actor = await getMasterActor();
    if (!actor) redirect("/platform/login");
    if (actor.admin.must_change_password && !allowMustChange) redirect("/platform/account");
    return actor;
}

export async function requirePlatformHostPage() {
    if (!isPlatformHost((await headers()).get("host") ?? "")) notFound();
}
