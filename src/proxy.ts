import { NextResponse, type NextRequest } from "next/server";

/**
 * Tách host master và host của quán (lớp phòng thủ bổ sung — mỗi route vẫn tự kiểm tra host & quyền):
 * - admin-master.<domain>: chỉ phục vụ /platform/** và /api/platform/**; đường khác → chuyển về /platform.
 * - <slug>.<domain>: /platform/** và /api/platform/** coi như không tồn tại (404).
 */
export function proxy(request: NextRequest) {
    const hostname = (request.headers.get("host") ?? "").split(":")[0].toLowerCase();
    const platformHost = `admin-master.${(process.env.APP_BASE_DOMAIN ?? "localhost").toLowerCase()}`;
    const { pathname } = request.nextUrl;
    const isPlatformPath = pathname === "/platform" || pathname.startsWith("/platform/") || pathname.startsWith("/api/platform/");

    if (hostname === platformHost) {
        if (isPlatformPath) return NextResponse.next();
        if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Không tìm thấy." }, { status: 404 });
        return NextResponse.redirect(new URL("/platform", request.url));
    }
    if (isPlatformPath) {
        return pathname.startsWith("/api/")
            ? NextResponse.json({ error: "Không tìm thấy." }, { status: 404 })
            : new NextResponse("Không tìm thấy trang.", { status: 404 });
    }
    return NextResponse.next();
}

export const config = {
    // Bỏ qua file tĩnh để không chặn CSS/JS/ảnh.
    matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
