-- Module 1 — Quản trị nền tảng (master). Thiết kế: docs/DATABASE_DESIGN.md mục 9.
-- Bảng platform_admins đang trống nên đổi cột trực tiếp được.

-- Đăng nhập bằng username (không dùng email làm tên đăng nhập); email chỉ để nhận OTP.
ALTER TABLE platform_admins DROP COLUMN login_email;
ALTER TABLE platform_admins ADD COLUMN username text NOT NULL
    CHECK (username ~ '^[a-z0-9][a-z0-9._]{1,30}[a-z0-9]$');
ALTER TABLE platform_admins ADD CONSTRAINT platform_admins_username_key UNIQUE (username);
ALTER TABLE platform_admins ADD CONSTRAINT platform_admins_otp_email_check
    CHECK (otp_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$');
-- Mật khẩu tạm: bắt buộc đổi ngay sau lần đăng nhập đầu.
ALTER TABLE platform_admins ADD COLUMN must_change_password boolean NOT NULL DEFAULT true;
ALTER TABLE platform_admins ADD COLUMN password_changed_at timestamptz;
ALTER TABLE platform_admins ADD COLUMN failed_login_attempts integer NOT NULL DEFAULT 0;
ALTER TABLE platform_admins ADD COLUMN locked_until timestamptz;

-- Phiên đăng nhập master: token ngẫu nhiên trong cookie, DB chỉ lưu SHA-256; thu hồi được.
CREATE TABLE platform_sessions (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    admin_id     uuid NOT NULL REFERENCES platform_admins (id),
    token_hash   text NOT NULL UNIQUE,
    created_at   timestamptz NOT NULL DEFAULT now(),
    expires_at   timestamptz NOT NULL,
    last_seen_at timestamptz NOT NULL DEFAULT now(),
    ended_at     timestamptz,
    end_reason   text CHECK (end_reason IN ('logout', 'expired', 'idle', 'password_changed', 'email_changed')),
    ip           inet,
    user_agent   text,
    CHECK (expires_at > created_at),
    CHECK ((ended_at IS NULL) = (end_reason IS NULL))
);
CREATE INDEX platform_sessions_active ON platform_sessions (admin_id) WHERE ended_at IS NULL;

-- OTP đăng nhập: gắn với lượt đăng nhập đã qua bước mật khẩu.
ALTER TABLE platform_otp_challenges ADD CONSTRAINT platform_otp_attempts_limit CHECK (attempts <= 5);

-- Subdomain dành riêng cho trang master: không quán nào được dùng.
ALTER TABLE tenants DROP CONSTRAINT tenants_slug_check;
ALTER TABLE tenants ADD CONSTRAINT tenants_slug_check CHECK (
    slug ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'
    AND slug NOT IN ('www', 'admin', 'admin-master', 'master', 'api', 'app', 'platform', 'mail', 'static', 'cdn')
);

-- Email owner (liên hệ, gửi thông báo tạm ngưng) để master không phải mở database của quán.
ALTER TABLE tenants ADD COLUMN owner_email text;
