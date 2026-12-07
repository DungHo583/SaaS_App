import { appendFile } from "node:fs/promises";
import nodemailer, { type Transporter } from "nodemailer";

export class MailNotConfiguredError extends Error {
    constructor(message = "Chưa cấu hình SMTP_HOST.") {
        super(message);
    }
}

let transporter: Transporter | null = null;

/**
 * Gửi email:
 * - Mặc định SMTP (production bắt buộc SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASS; development mặc định localhost:1025 = Mailpit).
 * - MAIL_TRANSPORT=file (chỉ development/test): ghi email vào MAIL_FILE (JSON mỗi dòng) — dùng khi chưa có SMTP
 *   và cho test tự động đọc mã OTP. Bị chặn ở production.
 */
function getTransporter() {
    if (transporter) return transporter;
    const host = process.env.SMTP_HOST ?? (process.env.NODE_ENV === "production" ? undefined : "localhost");
    if (!host) throw new MailNotConfiguredError();
    const port = Number(process.env.SMTP_PORT ?? (process.env.SMTP_HOST ? 587 : 1025));
    transporter = nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS ?? "" } : undefined,
    });
    return transporter;
}

export async function sendMail(message: { to: string; subject: string; html: string; text: string }) {
    const from = process.env.MAIL_FROM ?? "Bếp Nhà <no-reply@bepnha.local>";
    if (process.env.MAIL_TRANSPORT === "file") {
        if (process.env.NODE_ENV === "production") throw new MailNotConfiguredError("MAIL_TRANSPORT=file không được dùng ở production.");
        const file = process.env.MAIL_FILE ?? ".mail-outbox.jsonl";
        await appendFile(file, JSON.stringify({ at: new Date().toISOString(), from, ...message }) + "\n", "utf8");
        return;
    }
    await getTransporter().sendMail({ from, ...message });
}

export function isValidEmail(value: string) {
    return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

/** Che email khi hiển thị/ghi log: nguyenvana@gmail.com → n***@gmail.com */
export const maskEmail = (email: string) => email.replace(/^(.).*(@.*)$/, "$1***$2");
