"use client";

import { faChartPie, faRightFromBracket, faShieldHalved, faUserGear } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { api } from "@/components/ui/api";

const NAV = [
    { href: "/platform", label: "Tổng quan quán", icon: faChartPie },
    { href: "/platform/account", label: "Tài khoản master", icon: faUserGear },
];

/** Khung trang quản trị nền tảng (master) — giữ phong cách giao diện quản trị của quán. */
export default function PlatformShell({ username, title, actions, children }: {
    username: string;
    title: string;
    actions?: React.ReactNode;
    children: React.ReactNode;
}) {
    const pathname = usePathname();

    async function logout() {
        await api("/api/platform/logout", { method: "POST" }).catch(() => {});
        window.location.assign("/platform/login");
    }

    return (
        <main className="min-h-dvh bg-[#f7f3ed] pb-24 text-[#4a2d22] lg:pb-0">
            <aside className="fixed inset-y-0 left-0 z-20 hidden w-64 flex-col border-r border-[#eee3d7] bg-[#4a2d22] p-4 text-white lg:flex">
                <Link href="/platform" className="mb-8 flex items-center gap-3 px-2 py-3">
                    <div className="grid size-11 place-items-center rounded-xl bg-[#ef7d32] text-xl"><FontAwesomeIcon icon={faShieldHalved} /></div>
                    <div><p className="font-bold">Quản trị nền tảng</p><p className="text-xs text-white/70">@{username}</p></div>
                </Link>
                <nav className="flex flex-col gap-1" aria-label="Điều hướng master">
                    {NAV.map((item) => (
                        <Link key={item.href} href={item.href} aria-current={pathname === item.href ? "page" : undefined}
                            className={`flex min-h-12 items-center gap-3 rounded-xl px-4 text-sm ${pathname === item.href ? "bg-white font-semibold text-[#4a2d22]" : "text-white/80 hover:bg-white/10"}`}>
                            <FontAwesomeIcon icon={item.icon} className="w-5" />{item.label}
                        </Link>
                    ))}
                </nav>
                <button type="button" onClick={logout} className="mt-auto flex min-h-12 items-center justify-center gap-2 rounded-xl border border-white/20 text-sm font-semibold hover:bg-white/10">
                    <FontAwesomeIcon icon={faRightFromBracket} /> Đăng xuất
                </button>
            </aside>
            <section className="lg:ml-64">
                <header className="flex min-h-20 flex-wrap items-center justify-between gap-3 border-b border-[#eee3d7] bg-white px-4 py-3 sm:px-8">
                    <div><p className="text-xs text-[#806d62]">Quản trị nền tảng</p><h1 className="text-xl font-bold">{title}</h1></div>
                    <div className="flex items-center gap-2">{actions}</div>
                </header>
                <div className="p-4 sm:p-8">{children}</div>
            </section>
            <nav className="fixed inset-x-3 bottom-3 z-30 flex justify-around rounded-2xl border border-[#eee3d7] bg-white p-1.5 shadow-lg lg:hidden" aria-label="Điều hướng master di động">
                {NAV.map((item) => (
                    <Link key={item.href} href={item.href} aria-label={item.label} className={`grid min-h-12 min-w-14 place-items-center rounded-xl text-lg ${pathname === item.href ? "bg-[#4a2d22] text-white" : "text-[#806d62]"}`}>
                        <FontAwesomeIcon icon={item.icon} />
                    </Link>
                ))}
                <button type="button" onClick={logout} aria-label="Đăng xuất" className="grid min-h-12 min-w-14 place-items-center rounded-xl text-lg text-[#806d62]"><FontAwesomeIcon icon={faRightFromBracket} /></button>
            </nav>
        </main>
    );
}
