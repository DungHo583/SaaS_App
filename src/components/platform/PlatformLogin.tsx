"use client";

import { faEye, faEyeSlash, faKey, faShieldHalved } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useState } from "react";
import { api, errorMessage } from "@/components/ui/api";
import CodeInput from "@/components/ui/CodeInput";
import { ui } from "@/components/ui/styles";

type Step = { kind: "credentials" } | { kind: "otp"; challengeId: string; sentTo: string };

/** Đăng nhập master: username + mật khẩu → OTP email (hoặc mã khôi phục khi mất email). */
export default function PlatformLogin() {
    const [step, setStep] = useState<Step>({ kind: "credentials" });
    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [useRecovery, setUseRecovery] = useState(false);
    const [recoveryCode, setRecoveryCode] = useState("");
    const [code, setCode] = useState("");
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);

    function finish(mustChangePassword: boolean) {
        window.location.assign(mustChangePassword ? "/platform/account" : "/platform");
    }

    async function submitCredentials(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setLoading(true);
        setError("");
        try {
            const data = await api<{ done: boolean; mustChangePassword?: boolean; challengeId?: string; sentTo?: string }>("/api/platform/login", {
                body: { username, password, recoveryCode: useRecovery ? recoveryCode : undefined },
            });
            if (data.done) finish(Boolean(data.mustChangePassword));
            else setStep({ kind: "otp", challengeId: data.challengeId as string, sentTo: data.sentTo as string });
        } catch (err) {
            setError(errorMessage(err));
        } finally {
            setLoading(false);
        }
    }

    async function submitOtp(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (step.kind !== "otp") return;
        setLoading(true);
        setError("");
        try {
            const data = await api<{ mustChangePassword: boolean }>("/api/platform/login/verify", { body: { challengeId: step.challengeId, code } });
            finish(data.mustChangePassword);
        } catch (err) {
            setError(errorMessage(err));
            setCode("");
        } finally {
            setLoading(false);
        }
    }

    return (
        <main className="grid min-h-dvh place-items-center bg-[#4a2d22] px-4 py-8">
            <section className="w-full max-w-md rounded-3xl bg-white p-6 shadow-[0_20px_60px_rgba(0,0,0,0.25)] sm:p-9">
                <div className="mb-8 text-center">
                    <div className="mx-auto mb-4 grid size-14 place-items-center rounded-2xl bg-[#ef7d32] text-2xl text-white"><FontAwesomeIcon icon={step.kind === "otp" ? faKey : faShieldHalved} /></div>
                    <p className="mb-1 text-sm text-[#806d62]">Quản trị nền tảng</p>
                    <h1 className="text-3xl font-bold text-[#4a2d22]">{step.kind === "otp" ? "Nhập mã OTP" : "Đăng nhập master"}</h1>
                </div>
                {error && <p role="alert" className={`${ui.error} mb-5`}>{error}</p>}

                {step.kind === "credentials" ? (
                    <form key="credentials" onSubmit={submitCredentials} className="grid gap-4">
                        <div>
                            <label htmlFor="master-username" className={ui.label}>Username</label>
                            <input id="master-username" value={username} onChange={(event) => setUsername(event.target.value)} required autoComplete="username" autoCapitalize="none" spellCheck={false} className={ui.input} />
                        </div>
                        <div>
                            <label htmlFor="master-password" className={ui.label}>Mật khẩu</label>
                            <div className="relative">
                                <input id="master-password" type={showPassword ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} required autoComplete="current-password" className={`${ui.input} pr-14`} />
                                <button type="button" onClick={() => setShowPassword((value) => !value)} aria-pressed={showPassword} aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"} className="absolute right-1 top-1/2 grid min-h-11 min-w-11 -translate-y-1/2 place-items-center text-[#806d62]">
                                    <FontAwesomeIcon icon={showPassword ? faEyeSlash : faEye} />
                                </button>
                            </div>
                        </div>
                        <label className="flex items-center gap-2 text-sm">
                            <input type="checkbox" checked={useRecovery} onChange={(event) => setUseRecovery(event.target.checked)} className="size-5 accent-[#ef7d32]" />
                            Không nhận được email — dùng mã khôi phục
                        </label>
                        {useRecovery && (
                            <div>
                                <label htmlFor="recovery-code" className={ui.label}>Mã khôi phục</label>
                                <input id="recovery-code" value={recoveryCode} onChange={(event) => setRecoveryCode(event.target.value.toUpperCase())} required placeholder="XXXXX-XXXXX" autoComplete="off" spellCheck={false} className={`${ui.input} code-input`} />
                                <p className={ui.hint}>Mỗi mã chỉ dùng được 1 lần; hệ thống sẽ gửi email cảnh báo.</p>
                            </div>
                        )}
                        <button type="submit" disabled={loading} className={`${ui.primary} min-h-13 w-full`}>{loading ? "Đang kiểm tra..." : useRecovery ? "Đăng nhập bằng mã khôi phục" : "Tiếp tục"}</button>
                    </form>
                ) : (
                    <form key="otp" onSubmit={submitOtp} className="grid gap-4">
                        <CodeInput id="master-otp" name="otp" kind="otp" label="Mã OTP 6 số" hint={`Đã gửi tới ${step.sentTo}. Mã hết hạn sau 5 phút.`} value={code} onChange={setCode} autoFocus />
                        <button type="submit" disabled={loading || code.length !== 6} className={`${ui.primary} min-h-13 w-full`}>{loading ? "Đang xác thực..." : "Đăng nhập"}</button>
                        <button type="button" onClick={() => { setStep({ kind: "credentials" }); setCode(""); setError(""); }} className={ui.secondary}>Quay lại</button>
                    </form>
                )}
            </section>
        </main>
    );
}
