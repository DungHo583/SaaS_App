import { headers } from "next/headers";
import { HttpError } from "@/lib/http";

/** Subdomain dành riêng cho trang master (đã chặn trong tenants_slug_check). */
export const PLATFORM_SUBDOMAIN = "admin-master";

export function platformHostname() {
    return `${PLATFORM_SUBDOMAIN}.${(process.env.APP_BASE_DOMAIN ?? "localhost").toLowerCase()}`;
}

export function isPlatformHost(host: string) {
    return host.split(":")[0].toLowerCase() === platformHostname();
}

/** Trang/API master chỉ phục vụ trên admin-master.<domain>; trên subdomain của quán coi như không tồn tại. */
export async function requirePlatformHost() {
    const host = (await headers()).get("host") ?? "";
    if (!isPlatformHost(host)) throw new HttpError(404, "Không tìm thấy trang.");
}
