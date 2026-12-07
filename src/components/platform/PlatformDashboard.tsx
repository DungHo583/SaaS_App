"use client";

import { faCopy, faPlus, faStore } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/components/ui/api";
import Dialog from "@/components/ui/Dialog";
import { ui } from "@/components/ui/styles";
import { formatDateTime, formatPrice } from "@/lib/format";
import PlatformShell from "./PlatformShell";

type TenantRow = {
    id: string; slug: string; display_name: string; status: "active" | "suspended" | "provisioning"; owner_email: string | null;
    schema_version: string | null; created_at: string; suspend_reason: string | null;
    revenue_today: string; bills_today: number; revenue_7d: string; revenue_30d: string; loss_30d: string; collected_at: string | null;
};
type Created = { ownerUsername: string; temporaryPassword: string; url: string };

const STATUS: Record<string, string> = { active: "bg-green-100 text-green-700", suspended: "bg-amber-100 text-amber-800", provisioning: "bg-gray-100 text-gray-700" };
const STATUS_LABEL: Record<string, string> = { active: "Hoạt động", suspended: "Tạm ngưng", provisioning: "Đang tạo (lỗi?)" };

/** Dashboard tổng: mọi quán + doanh thu, tạo quán mới. */
export default function PlatformDashboard({ username }: { username: string }) {
    const [tenants, setTenants] = useState<TenantRow[]>([]);
    const [baseDomain, setBaseDomain] = useState("");
    const [error, setError] = useState("");
    const [open, setOpen] = useState(false);
    const [saving, setSaving] = useState(false);
    const [formError, setFormError] = useState("");
    const [created, setCreated] = useState<Created | null>(null);
    const [copied, setCopied] = useState(false);

    const load = useCallback(() => api<{ tenants: TenantRow[]; baseDomain: string; statsFailures: string[] }>("/api/platform/tenants").then(
        (data) => {
            setTenants(data.tenants);
            setBaseDomain(data.baseDomain);
            setError(data.statsFailures.length ? `Không thu thập được số liệu của: ${data.statsFailures.join(", ")}` : "");
        },
        (err: unknown) => setError(errorMessage(err)),
    ), []);

    useEffect(() => { void load(); }, [load]);

    async function createTenant(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setSaving(true);
        setFormError("");
        const form = Object.fromEntries(new FormData(event.currentTarget));
        try {
            const data = await api<Created>("/api/platform/tenants", { body: form });
            setOpen(false);
            setCreated(data);
            await load();
        } catch (err) {
            setFormError(errorMessage(err));
        } finally {
            setSaving(false);
        }
    }

    const total = (key: "revenue_today" | "revenue_30d" | "loss_30d") => tenants.reduce((sum, tenant) => sum + Number(tenant[key]), 0);
    const cards = [
        { label: "Quán đang hoạt động", value: `${tenants.filter((tenant) => tenant.status === "active").length} / ${tenants.length}` },
        { label: "Doanh thu hôm nay (mọi quán)", value: formatPrice(total("revenue_today")) },
        { label: "Doanh thu 30 ngày", value: formatPrice(total("revenue_30d")) },
        { label: "Thất thoát 30 ngày", value: formatPrice(total("loss_30d")) },
    ];

    return (
        <PlatformShell username={username} title="Tổng quan quán" actions={<button type="button" onClick={() => { setFormError(""); setOpen(true); }} className={`${ui.primary} min-h-11 text-sm`}><FontAwesomeIcon icon={faPlus} /> Tạo quán</button>}>
            <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {cards.map((card) => <article key={card.label} className={`${ui.card} p-5`}><p className="text-sm text-[#806d62]">{card.label}</p><strong className="mt-2 block text-2xl">{card.value}</strong></article>)}
            </div>
            {error && <p role="alert" className={`${ui.error} mb-4`}>{error}</p>}
            <section className={`${ui.card} overflow-x-auto`}>
                <table className="w-full min-w-[760px] text-left text-sm">
                    <thead className="border-b border-[#eee3d7] text-xs text-[#806d62]">
                        <tr><th className="p-3">Quán</th><th className="p-3">Trạng thái</th><th className="p-3 text-right">Hôm nay</th><th className="p-3 text-right">7 ngày</th><th className="p-3 text-right">30 ngày</th><th className="p-3">Owner</th></tr>
                    </thead>
                    <tbody className="divide-y divide-[#eee3d7]">
                        {tenants.map((tenant) => (
                            <tr key={tenant.id}>
                                <td className="p-3">
                                    <Link href={`/platform/tenants/${tenant.id}`} className="font-bold underline-offset-2 hover:underline"><FontAwesomeIcon icon={faStore} /> {tenant.display_name}</Link>
                                    <span className="block text-xs text-[#806d62]">{tenant.slug}.{baseDomain} · schema {tenant.schema_version ?? "?"}</span>
                                </td>
                                <td className="p-3"><span className={`${ui.badge} ${STATUS[tenant.status]}`}>{STATUS_LABEL[tenant.status]}</span>{tenant.suspend_reason && <span className="block text-xs text-[#806d62]">{tenant.suspend_reason}</span>}</td>
                                <td className="p-3 text-right">{formatPrice(Number(tenant.revenue_today))}<span className="block text-xs text-[#806d62]">{tenant.bills_today} phiếu</span></td>
                                <td className="p-3 text-right">{formatPrice(Number(tenant.revenue_7d))}</td>
                                <td className="p-3 text-right">{formatPrice(Number(tenant.revenue_30d))}</td>
                                <td className="p-3 text-xs">{tenant.owner_email ?? "—"}<span className="block text-[#806d62]">Tạo {formatDateTime(tenant.created_at)}</span></td>
                            </tr>
                        ))}
                    </tbody>
                </table>
                {tenants.length === 0 && <p className="p-8 text-center text-sm text-[#806d62]">Chưa có quán nào.</p>}
            </section>

            <Dialog open={open} onClose={() => setOpen(false)} title="Tạo quán mới">
                {formError && <p role="alert" className={`${ui.error} mb-4`}>{formError}</p>}
                <form onSubmit={createTenant} className="grid gap-4">
                    <div><label htmlFor="tenant-name" className={ui.label}>Tên quán</label><input id="tenant-name" name="displayName" required maxLength={120} className={ui.input} /></div>
                    <div>
                        <label htmlFor="tenant-slug" className={ui.label}>Subdomain</label>
                        <div className="flex overflow-hidden rounded-xl border border-[#d9cbbf] bg-white focus-within:border-[#ef7d32]">
                            <input id="tenant-slug" name="slug" required pattern="[a-z0-9][a-z0-9-]{1,38}[a-z0-9]" autoCapitalize="none" spellCheck={false} placeholder="vd. bep-nha" className="min-h-12 min-w-0 flex-1 px-3 outline-none" />
                            <span className="grid place-items-center border-l border-[#eee3d7] px-3 text-sm text-[#806d62]">.{baseDomain}</span>
                        </div>
                        <p className={ui.hint}>Chữ thường không dấu, số, dấu gạch ngang. Không đổi được sau khi tạo.</p>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                        <div><label htmlFor="owner-username" className={ui.label}>Username owner</label><input id="owner-username" name="ownerUsername" required pattern="[a-z0-9][a-z0-9._]{1,30}[a-z0-9]" autoCapitalize="none" spellCheck={false} className={ui.input} /></div>
                        <div><label htmlFor="owner-name" className={ui.label}>Họ tên owner</label><input id="owner-name" name="ownerName" required maxLength={100} className={ui.input} /></div>
                    </div>
                    <div><label htmlFor="owner-email" className={ui.label}>Email owner (nhận OTP)</label><input id="owner-email" name="ownerEmail" type="email" required className={ui.input} /></div>
                    <p className={ui.hint}>Hệ thống tạo database riêng cho quán và sinh mật khẩu tạm cho owner (hiện 1 lần).</p>
                    <div className="grid grid-cols-2 gap-3">
                        <button type="button" onClick={() => setOpen(false)} className={ui.secondary}>Huỷ</button>
                        <button type="submit" disabled={saving} className={ui.primary}>{saving ? "Đang tạo..." : "Tạo quán"}</button>
                    </div>
                </form>
            </Dialog>

            <Dialog open={Boolean(created)} onClose={() => { setCreated(null); setCopied(false); }} title="Đã tạo quán">
                {created && (
                    <div className="grid gap-4">
                        <p className={ui.success}>Địa chỉ quán: <b>{created.url}</b>. Gửi cho owner <b>@{created.ownerUsername}</b> mật khẩu tạm dưới đây — chỉ hiển thị <b>một lần</b>.</p>
                        <output className="code-input block rounded-xl border border-[#d9cbbf] bg-[#fffaf3] px-3 py-3 text-xl">{created.temporaryPassword}</output>
                        <button type="button" className={ui.primary} onClick={async () => { await navigator.clipboard.writeText(created.temporaryPassword); setCopied(true); }}>
                            <FontAwesomeIcon icon={faCopy} /> {copied ? "Đã sao chép" : "Sao chép"}
                        </button>
                    </div>
                )}
            </Dialog>
        </PlatformShell>
    );
}
