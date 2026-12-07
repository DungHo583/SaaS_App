-- Ca đăng nhập kéo dài đến hết ngày, chỉ khoá màn hình khi người dùng bấm nút ổ khoá (CHANGELOG 23/11/2026).
-- - Ca (shifts.expires_at) tự kết thúc lúc 23:59:59 theo restaurant_settings.timezone của ngày đăng nhập.
-- - Bỏ khoá PIN tự động khi không thao tác: shifts.pin_verified_at chỉ về NULL khi bấm khoá
--   (POST /api/auth/lock) → PIN còn hiệu lực đến khi khoá hoặc hết ca.
-- Vì vậy 2 cấu hình cũ không còn dùng.
ALTER TABLE restaurant_settings DROP COLUMN idle_logout_seconds;
ALTER TABLE restaurant_settings DROP COLUMN shift_max_hours;

COMMENT ON COLUMN shifts.pin_verified_at IS
    'Lần mở khoá PIN gần nhất của ca; NULL = màn hình đang khoá (bấm nút ổ khoá). Không tự hết hạn theo thời gian.';

-- Ca đang mở: rút hạn về cuối ngày đăng nhập (không kéo dài thêm ca nào).
UPDATE shifts s
   SET expires_at = LEAST(
       s.expires_at,
       (date_trunc('day', (s.started_at + interval '1 second') AT TIME ZONE rs.timezone) + interval '1 day' - interval '1 second') AT TIME ZONE rs.timezone)
  FROM restaurant_settings rs
 WHERE rs.id = 1 AND s.ended_at IS NULL;
