"use client";

import { faArrowLeft, faCirclePause, faCirclePlay, faCopy, faKey } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/components/ui/api";
import Dialog from "@/components/ui/Dialog";
import { ui } from "@/components/ui/styles";
import { formatDateTime, formatPrice } from "@/lib/format";
import PlatformShell from "./PlatformShell";

type Detail = {
    tenant: { id: string; slug: string; display_name: string; status: string; plan: string; schema_version: string | null; created_at: string; activated_at: string | null; suspended_at: string | null; suspend_reason: string | null };
    owner: { username: string; full_name: string; email: string | null; must_change_password: boolean; last_login_at: string | null; is_active: boolean } | null;
    counts: { accounts: number; tables: number; menu_items: number; open_sessions: number; audit_broken_at: string | null };
    stats: Array<{ stat_date: string; sessions_count: number; bills_count: number; revenue: string; abnormal_close_count: number; loss_amount: string; cancelled_after_cook_count: number }>;
    access: Array<{ occurred_at: string; actor_label: string; action: string; ip: string | null }>;
};

/** Chi tiết 1 quán. Mỗi lần mở trang được ghi vào Nhật ký của quán (owner nhìn thấy). */
export default function TenantDetail({ username, tenantId }: { username: string; tenantId: string }) {
    const [detail, setDetail] = useState<Detail | null>(null);
    const [error, setError] = useState("");
    const [secret, setSecret] = useState<{ username: string; password: string } | null>(null);
    const [copied, setCopied] = useState(false);
    const [busy, setBusy] = useState(false);

    const load = useCallback(() => api<Detail>(`/api/platform/tenants/${tenantId}`).then(setDetail, (err: unknown) => setError(errorMessage(err))), [tenantId]);
    useEffect(() => { void load(); }, [load]);

    async function act(action: () => Promise<void>) {
        setBusy(true);
        setError("");
        try {
            await action();
            await load();
        } catch (err) {
            setError(errorMessage(err));
        } finally {
            setBusy(false);
        }
    }

    const changeStatus = (next: "suspend" | "reactivate") => act(async () => {
        const reason = next === "suspend" ? window.prompt("Lý do tạm ngưng (gửi cho owner), vd. chưa gia hạn:")?.trim() : "";
        if (next === "suspend" && !reason) return;
        if (next === "reactivate" && !confirm("Mở lại dịch vụ cho quán?")) return;
        await api(`/api/platform/tenants/${tenantId}`, { method: "PATCH", body: { action: next, reason } });
    });

    const resetOwner = () => act(async () => {
        const reason = window.prompt("Lý do cấp lại mật khẩu owner (vd. owner gọi điện báo quên mật khẩu):")?.trim();
        if (!reason) return;
        const data = await api<{ ownerUsername: string; temporaryPassword: string }>(`/api/platform/tenants/${tenantId}/reset-owner`, { body: { reason } });
        setSecret({ username: data.ownerUsername, password: data.temporaryPassword });
    });

    const tenant = detail?.tenant;
    return (
        <PlatformShell username={username} title={tenant?.display_name ?? "Chi tiết quán"} actions={<Link href="/platform" className={`${ui.secondary} min-h-11 text-sm`}><FontAwesomeIcon icon={faArrowLeft} /> Danh sách</Link>}>
            {error && <p role="alert" className={`${ui.error} mb-4`}>{error}</p>}
            {!detail || !tenant ? <p className="py-10 text-center text-[#806d62]">{error ? "" : "Đang tải..."}</p> : (
                <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
                    <div className="grid content-start gap-5">
                        <section className={`${ui.card} p-5`}>
                            <h2 className="mb-3 font-bold">Thông tin</h2>
                            <dl className="grid gap-2 text-sm sm:grid-cols-2">
                                <div><dt className="text-[#806d62]">Subdomain</dt><dd className="font-semibold">{tenant.slug}</dd></div>
                                <div><dt className="text-[#806d62]">Trạng thái</dt><dd className="font-semibold">{tenant.status === "active" ? "Hoạt động" : tenant.status === "suspended" ? `Tạm ngưng — ${tenant.suspend_reason ?? ""}` : tenant.status}</dd></div>
                                <div><dt className="text-[#806d62]">Tạo lúc</dt><dd>{formatDateTime(tenant.created_at)}</dd></div>
                                <div><dt className="text-[#806d62]">Schema</dt><dd>{tenant.schema_version ?? "?"}</dd></div>
                                <div><dt className="text-[#806d62]">Tài khoản / bàn / món</dt><dd>{detail.counts.accounts} / {detail.counts.tables} / {detail.counts.menu_items}</dd></div>
                                <div><dt className="text-[#806d62]">Bàn đang phục vụ</dt><dd>{detail.counts.open_sessions}</dd></div>
                                <div className="sm:col-span-2"><dt className="text-[#806d62]">Chuỗi log của quán</dt><dd className={detail.counts.audit_broken_at ? "font-bold text-red-700" : "text-green-700"}>{detail.counts.audit_broken_at ? `Bị thay đổi tại dòng #${detail.counts.audit_broken_at}` : "Toàn vẹn"}</dd></div>
                            </dl>
                        </section>
                        <section className={`${ui.card} overflow-x-auto`}>
                            <h2 className="p-5 pb-0 font-bold">Số liệu 30 ngày</h2>
                            <table className="mt-3 w-full min-w-[560px] text-left text-sm">
                                <thead className="border-y border-[#eee3d7] text-xs text-[#806d62]"><tr><th className="p-3">Ngày</th><th className="p-3 text-right">Phiên</th><th className="p-3 text-right">Phiếu</th><th className="p-3 text-right">Doanh thu</th><th className="p-3 text-right">Thất thoát</th><th className="p-3 text-right">Huỷ sau nấu</th></tr></thead>
                                <tbody className="divide-y divide-[#eee3d7]">
                                    {detail.stats.map((row) => (
                                        <tr key={row.stat_date}><td className="p-3">{new Date(row.stat_date).toLocaleDateString("vi-VN")}</td><td className="p-3 text-right">{row.sessions_count}</td><td className="p-3 text-right">{row.bills_count}</td><td className="p-3 text-right">{formatPrice(Number(row.revenue))}</td><td className="p-3 text-right">{formatPrice(Number(row.loss_amount))}</td><td className="p-3 text-right">{row.cancelled_after_cook_count}</td></tr>
                                    ))}
                                </tbody>
                            </table>
                        </section>
                    </div>
                    <div className="grid content-start gap-5">
                        <section className={`${ui.card} grid gap-3 p-5`}>
                            <h2 className="font-bold">Owner</h2>
                            {detail.owner ? (
                                <p className="text-sm">@{detail.owner.username} · {detail.owner.full_name}<br /><span className="text-[#806d62]">{detail.owner.email ?? "chưa có email"} · {detail.owner.must_change_password ? "chưa đổi mật khẩu tạm" : detail.owner.last_login_at ? `đăng nhập ${formatDateTime(detail.owner.last_login_at)}` : "chưa đăng nhập"}</span></p>
                            ) : <p className="text-sm text-[#806d62]">Chưa có owner.</p>}
                            <button type="button" onClick={resetOwner} disabled={busy || !detail.owner} className={ui.secondary}><FontAwesomeIcon icon={faKey} /> Cấp lại mật khẩu owner</button>
                            {tenant.status === "active" && <button type="button" onClick={() => changeStatus("suspend")} disabled={busy} className={ui.danger}><FontAwesomeIcon icon={faCirclePause} /> Tạm ngưng dịch vụ</button>}
                            {tenant.status === "suspended" && <button type="button" onClick={() => changeStatus("reactivate")} disabled={busy} className={ui.primary}><FontAwesomeIcon icon={faCirclePlay} /> Mở lại dịch vụ</button>}
                            <p className={ui.hint}>Tạm ngưng: nhân viên bị đăng xuất, khách không gọi món được; owner vẫn xem và xuất dữ liệu.</p>
                        </section>
                        <section className={`${ui.card} p-5`}>
                            <h2 className="mb-3 font-bold">Lịch sử truy cập của master</h2>
                            <ul className="grid gap-2 text-xs">
                                {detail.access.map((entry, index) => (
                                    <li key={index} className="rounded-lg bg-[#fffaf3] px-3 py-2"><span className="font-mono">{entry.action}</span><span className="block text-[#806d62]">{entry.actor_label} · {formatDateTime(entry.occurred_at)}{entry.ip ? ` · ${entry.ip}` : ""}</span></li>
                                ))}
                            </ul>
                        </section>
                    </div>
                </div>
            )}
            <Dialog open={Boolean(secret)} onClose={() => { setSecret(null); setCopied(false); }} title="Mật khẩu tạm của owner">
                {secret && (
                    <div className="grid gap-4">
                        <p className={ui.success}>Gửi cho owner <b>@{secret.username}</b>. Chỉ hiển thị <b>một lần</b>; owner phải đổi mật khẩu và đặt PIN mới khi đăng nhập.</p>
                        <output className="code-input block rounded-xl border border-[#d9cbbf] bg-[#fffaf3] px-3 py-3 text-xl">{secret.password}</output>
                        <button type="button" className={ui.primary} onClick={async () => { await navigator.clipboard.writeText(secret.password); setCopied(true); }}><FontAwesomeIcon icon={faCopy} /> {copied ? "Đã sao chép" : "Sao chép"}</button>
                    </div>
                )}
            </Dialog>
        </PlatformShell>
    );
}
