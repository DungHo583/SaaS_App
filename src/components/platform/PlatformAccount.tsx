"use client";

import { faCheck, faEnvelope, faKey, faListOl } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/components/ui/api";
import CodeInput from "@/components/ui/CodeInput";
import { ui } from "@/components/ui/styles";
import PlatformShell from "./PlatformShell";

type Me = { admin: { username: string; otpEmail: string; mustChangePassword: boolean }; recoveryCodesRemaining: number };
type Status = { kind: "ok" | "error"; text: string } | null;
type EmailStep = { changeId: string; challengeId: string; step: "old" | "new"; sentTo: string } | null;

const RULES = [
    { test: (value: string) => value.length >= 12, label: "Ít nhất 12 ký tự" },
    { test: (value: string) => /[A-Z]/.test(value), label: "Có chữ hoa" },
    { test: (value: string) => /[a-z]/.test(value), label: "Có chữ thường" },
    { test: (value: string) => /[0-9]/.test(value), label: "Có chữ số" },
    { test: (value: string) => /[^A-Za-z0-9]/.test(value), label: "Có ký tự đặc biệt" },
];

function StatusLine({ status }: { status: Status }) {
    return status ? <p role="status" className={status.kind === "ok" ? ui.success : ui.error}>{status.text}</p> : null;
}

/** Tài khoản master: đổi mật khẩu (bắt buộc lần đầu), đổi email nhận OTP 2 bước, mã khôi phục. */
export default function PlatformAccount({ username, mustChangePassword }: { username: string; mustChangePassword: boolean }) {
    const [me, setMe] = useState<Me | null>(null);
    const [mustChange, setMustChange] = useState(mustChangePassword);
    const [newPassword, setNewPassword] = useState("");
    const [passwordStatus, setPasswordStatus] = useState<Status>(null);
    const [emailStep, setEmailStep] = useState<EmailStep>(null);
    const [emailCode, setEmailCode] = useState("");
    const [emailStatus, setEmailStatus] = useState<Status>(null);
    const [codes, setCodes] = useState<string[] | null>(null);
    const [codesStatus, setCodesStatus] = useState<Status>(null);

    const load = useCallback(() => api<Me>("/api/platform/me").then(setMe, () => {}), []);
    useEffect(() => { void load(); }, [load]);

    async function changePassword(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const formElement = event.currentTarget;
        const form = Object.fromEntries(new FormData(formElement)) as Record<string, string>;
        setPasswordStatus(null);
        if (RULES.some((rule) => !rule.test(newPassword))) return setPasswordStatus({ kind: "error", text: "Mật khẩu mới chưa đạt yêu cầu." });
        if (newPassword !== form.confirmPassword) return setPasswordStatus({ kind: "error", text: "Hai lần nhập mật khẩu không khớp." });
        try {
            await api("/api/platform/password", { body: { currentPassword: form.currentPassword, newPassword } });
            formElement.reset();
            setNewPassword("");
            setPasswordStatus({ kind: "ok", text: "Đã đổi mật khẩu. Các phiên đăng nhập khác đã bị kết thúc." });
            if (mustChange) window.location.assign("/platform");
            setMustChange(false);
        } catch (err) {
            setPasswordStatus({ kind: "error", text: errorMessage(err) });
        }
    }

    async function startEmailChange(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const form = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
        setEmailStatus(null);
        try {
            setEmailStep(await api<NonNullable<EmailStep>>("/api/platform/email-change", { body: form }));
            setEmailCode("");
        } catch (err) {
            setEmailStatus({ kind: "error", text: errorMessage(err) });
        }
    }

    async function verifyEmailStep(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!emailStep) return;
        setEmailStatus(null);
        try {
            const data = await api<{ step: "new" | "done"; changeId: string; challengeId?: string; sentTo?: string; otpEmail?: string }>("/api/platform/email-change/verify", {
                body: { changeId: emailStep.changeId, challengeId: emailStep.challengeId, code: emailCode },
            });
            setEmailCode("");
            if (data.step === "new") {
                setEmailStep({ changeId: data.changeId, challengeId: data.challengeId as string, step: "new", sentTo: data.sentTo as string });
            } else {
                setEmailStep(null);
                setEmailStatus({ kind: "ok", text: `Đã đổi email nhận OTP sang ${data.otpEmail}. Email cũ đã nhận thông báo.` });
                await load();
            }
        } catch (err) {
            setEmailStatus({ kind: "error", text: errorMessage(err) });
        }
    }

    async function regenerateCodes(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const formElement = event.currentTarget;
        if (!confirm("Tạo bộ mã khôi phục mới? Bộ mã cũ sẽ mất hiệu lực ngay.")) return;
        setCodesStatus(null);
        try {
            const data = await api<{ codes: string[] }>("/api/platform/recovery-codes", { body: Object.fromEntries(new FormData(formElement)) });
            formElement.reset();
            setCodes(data.codes);
            await load();
        } catch (err) {
            setCodesStatus({ kind: "error", text: errorMessage(err) });
        }
    }

    return (
        <PlatformShell username={username} title="Tài khoản master">
            {mustChange && <p className={`${ui.error} mb-5`}><b>Bắt buộc:</b> bạn đang dùng mật khẩu tạm. Đổi mật khẩu trước khi dùng các chức năng khác.</p>}
            <div className="grid gap-5 xl:grid-cols-2">
                <section className={`${ui.card} p-5`}>
                    <h2 className="mb-4 flex items-center gap-2 font-bold"><FontAwesomeIcon icon={faKey} /> Đổi mật khẩu</h2>
                    <form onSubmit={changePassword} className="grid gap-4">
                        <div><label htmlFor="current-password" className={ui.label}>{mustChange ? "Mật khẩu tạm" : "Mật khẩu hiện tại"}</label><input id="current-password" name="currentPassword" type="password" required autoComplete="current-password" className={ui.input} /></div>
                        <div>
                            <label htmlFor="new-password" className={ui.label}>Mật khẩu mới</label>
                            <input id="new-password" type="password" required autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} className={ui.input} />
                            <ul className="mt-2 grid grid-cols-2 gap-1 text-xs" aria-label="Yêu cầu mật khẩu">
                                {RULES.map((rule) => <li key={rule.label} className={rule.test(newPassword) ? "text-green-700" : "text-[#806d62]"}><FontAwesomeIcon icon={faCheck} className={rule.test(newPassword) ? "" : "opacity-30"} /> {rule.label}</li>)}
                            </ul>
                        </div>
                        <div><label htmlFor="confirm-password" className={ui.label}>Nhập lại mật khẩu mới</label><input id="confirm-password" name="confirmPassword" type="password" required autoComplete="new-password" className={ui.input} /></div>
                        <StatusLine status={passwordStatus} />
                        <button type="submit" className={ui.primary}>Đổi mật khẩu</button>
                    </form>
                </section>

                {!mustChange && (
                    <section className={`${ui.card} p-5`}>
                        <h2 className="mb-1 flex items-center gap-2 font-bold"><FontAwesomeIcon icon={faEnvelope} /> Email nhận OTP</h2>
                        <p className="mb-4 text-sm text-[#806d62]">Hiện tại: <b>{me?.admin.otpEmail ?? "…"}</b>. Đổi email cần xác thực OTP ở email cũ rồi email mới.</p>
                        {!emailStep ? (
                            <form onSubmit={startEmailChange} className="grid gap-4">
                                <div><label htmlFor="new-email" className={ui.label}>Email mới</label><input id="new-email" name="newEmail" type="email" required autoComplete="email" className={ui.input} /></div>
                                <div><label htmlFor="email-password" className={ui.label}>Mật khẩu hiện tại</label><input id="email-password" name="currentPassword" type="password" required autoComplete="current-password" className={ui.input} /></div>
                                <StatusLine status={emailStatus} />
                                <button type="submit" className={ui.primary}>Gửi mã tới email hiện tại</button>
                            </form>
                        ) : (
                            <form onSubmit={verifyEmailStep} className="grid gap-4">
                                <p className="text-sm font-semibold">Bước {emailStep.step === "old" ? "1/2: xác thực email HIỆN TẠI" : "2/2: xác thực email MỚI"}</p>
                                <CodeInput id="email-otp" name="otp" kind="otp" label="Mã OTP" hint={`Đã gửi tới ${emailStep.sentTo}.`} value={emailCode} onChange={setEmailCode} autoFocus />
                                <StatusLine status={emailStatus} />
                                <button type="submit" disabled={emailCode.length !== 6} className={ui.primary}>Xác thực</button>
                                <button type="button" onClick={() => setEmailStep(null)} className={ui.secondary}>Huỷ</button>
                            </form>
                        )}
                    </section>
                )}

                {!mustChange && (
                    <section className={`${ui.card} p-5`}>
                        <h2 className="mb-1 flex items-center gap-2 font-bold"><FontAwesomeIcon icon={faListOl} /> Mã khôi phục</h2>
                        <p className="mb-4 text-sm text-[#806d62]">Dùng khi không nhận được email OTP. Còn <b>{me?.recoveryCodesRemaining ?? "…"}</b> mã chưa dùng.</p>
                        {codes ? (
                            <div className="grid gap-3">
                                <p className={ui.success}>Bộ mã mới — chỉ hiển thị <b>một lần</b>. In ra hoặc chép vào nơi an toàn ngoài máy tính.</p>
                                <ol className="grid grid-cols-2 gap-2 font-mono">{codes.map((code) => <li key={code} className="rounded-lg bg-[#fffaf3] px-3 py-2 text-center">{code}</li>)}</ol>
                                <button type="button" onClick={() => setCodes(null)} className={ui.secondary}>Tôi đã lưu lại</button>
                            </div>
                        ) : (
                            <form onSubmit={regenerateCodes} className="grid gap-4">
                                <div><label htmlFor="codes-password" className={ui.label}>Mật khẩu hiện tại</label><input id="codes-password" name="currentPassword" type="password" required autoComplete="current-password" className={ui.input} /></div>
                                <StatusLine status={codesStatus} />
                                <button type="submit" className={ui.secondary}>Tạo bộ mã mới</button>
                            </form>
                        )}
                    </section>
                )}
            </div>
        </PlatformShell>
    );
}
