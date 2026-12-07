import { audit } from "@/lib/audit";
import { auditActor, requireActor } from "@/lib/auth";
import { HttpError, route } from "@/lib/http";
import { hasOtpGrant } from "@/lib/otp";

/**
 * Owner xuất dữ liệu của quán ra CSV (mở bằng Excel). Dùng được cả khi quán bị tạm ngưng
 * (BUSINESS_PROCESS: tạm ngưng vẫn cho owner xem & xuất dữ liệu). Xuất log cần OTP như khi xem log.
 * Không xuất bất kỳ hash/token/mật khẩu nào.
 */
const EXPORTS: Record<string, { title: string; sql: string; needsOtp?: boolean }> = {
    bills: {
        title: "phieu-thanh-toan",
        sql: `SELECT b.series || '-' || lpad(b.number::text, 7, '0') AS so_phieu, b.kind AS loai, b.issued_at AS thoi_diem,
                     b.buyer_company AS don_vi_mua, b.buyer_tax_code AS mst_nguoi_mua,
                     l.line_no AS dong, l.name AS ten_hang, l.unit AS don_vi_tinh, l.quantity AS so_luong, l.unit_price AS don_gia,
                     l.discount AS giam_gia, l.line_total AS thanh_tien, b.total AS tong_phieu
              FROM bills b JOIN bill_lines l ON l.bill_id = b.id
              WHERE b.status = 'issued' ORDER BY b.number, l.line_no`,
    },
    payments: {
        title: "thanh-toan",
        sql: `SELECT b.series || '-' || lpad(b.number::text, 7, '0') AS so_phieu, p.method AS hinh_thuc, p.amount AS so_tien,
                     p.cash_received AS tien_khach_dua, p.change_given AS tien_thoi, p.transfer_content AS noi_dung_ck,
                     p.status AS trang_thai, p.confirmed_at AS thoi_diem_xac_nhan, a.username AS thu_ngan
              FROM payments p JOIN bills b ON b.id = p.bill_id LEFT JOIN accounts a ON a.id = p.confirmed_by
              ORDER BY p.created_at`,
    },
    items: {
        title: "mon-da-goi",
        sql: `SELECT i.created_at AS thoi_diem, i.name AS mon, i.unit AS don_vi_tinh, i.quantity AS so_luong, i.unit_price AS don_gia,
                     i.line_total AS thanh_tien, i.status AS trang_thai, i.cancel_stage AS kieu_huy, i.cancel_reason AS ly_do_huy,
                     s.order_type AS loai_don, s.id AS ma_phien
              FROM order_items i JOIN table_sessions s ON s.id = i.session_id ORDER BY i.created_at`,
    },
    menu: {
        title: "thuc-don",
        sql: `SELECT c.name AS danh_muc, m.name AS mon, m.unit AS don_vi_tinh, m.price AS gia, m.is_available AS dang_ban,
                     m.manual_portions AS so_phan_con, m.deleted_at AS da_xoa_luc
              FROM menu_items m JOIN menu_categories c ON c.id = m.category_id ORDER BY c.sort_order, m.sort_order`,
    },
    audit: {
        title: "nhat-ky",
        needsOtp: true,
        sql: `SELECT id, occurred_at AS thoi_diem, category AS loai, actor_label AS nguoi_thuc_hien, role_context AS vai_tro,
                     is_elevated AS bat_kha_khang, action AS hanh_dong, entity_type AS doi_tuong, entity_id AS ma_doi_tuong,
                     reason AS ly_do, before_data::text AS truoc, after_data::text AS sau
              FROM audit_log ORDER BY id`,
    },
};

function csvCell(value: unknown) {
    if (value === null || value === undefined) return "";
    const text = value instanceof Date ? value.toISOString() : String(value);
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export const GET = route(async (request) => {
    const actor = await requireActor("admin", { allowSuspended: true });
    const type = request.nextUrl.searchParams.get("type") ?? "";
    const definition = EXPORTS[type];
    if (!definition) throw new HttpError(400, "Loại dữ liệu xuất không hợp lệ.");
    if (definition.needsOtp && !await hasOtpGrant(actor, "view_audit")) {
        throw new HttpError(403, "Xuất nhật ký cần mã OTP gửi về email owner.", "otp_required");
    }
    const result = await actor.db.query(definition.sql);
    const columns = result.fields.map((field) => field.name);
    const csv = "﻿" + [columns.join(","), ...result.rows.map((row) => columns.map((column) => csvCell(row[column])).join(","))].join("\r\n");
    await audit(actor.db, auditActor(actor, "admin"), { action: "data.exported", after: { type, rows: result.rowCount }, retention: "financial" });
    const date = new Date().toISOString().slice(0, 10);
    return new Response(csv, {
        headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="${actor.tenant.slug}-${definition.title}-${date}.csv"`,
            "Cache-Control": "no-store",
        },
    });
});
