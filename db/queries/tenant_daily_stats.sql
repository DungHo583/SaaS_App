-- Số liệu theo ngày của 1 quán ($1 = số ngày gần nhất). Dùng chung: src/lib/platform/stats.ts và scripts/collect-stats.mjs.
WITH tz AS (SELECT timezone FROM restaurant_settings WHERE id = 1),
      days AS (SELECT ((now() AT TIME ZONE (SELECT timezone FROM tz))::date - g) AS day FROM generate_series(0, $1 - 1) g)
 SELECT d.day,
    (SELECT count(*)::int FROM table_sessions s WHERE (s.opened_at AT TIME ZONE (SELECT timezone FROM tz))::date = d.day) AS sessions,
    (SELECT count(*)::int FROM bills b WHERE b.status = 'issued' AND b.kind = 'original' AND (b.issued_at AT TIME ZONE (SELECT timezone FROM tz))::date = d.day) AS bills,
    (SELECT coalesce(sum(b.total), 0)::bigint FROM bills b WHERE b.status = 'issued' AND (b.issued_at AT TIME ZONE (SELECT timezone FROM tz))::date = d.day) AS revenue,
    (SELECT count(*)::int FROM approvals a WHERE a.approval_type = 'abnormal_close' AND (a.requested_at AT TIME ZONE (SELECT timezone FROM tz))::date = d.day) AS abnormal,
    (SELECT coalesce(sum(a.amount), 0)::bigint FROM approvals a WHERE a.approval_type = 'abnormal_close' AND a.status = 'approved' AND (a.requested_at AT TIME ZONE (SELECT timezone FROM tz))::date = d.day) AS loss,
    (SELECT count(*)::int FROM order_items i WHERE i.cancel_stage = 'after_cook' AND (i.cancelled_at AT TIME ZONE (SELECT timezone FROM tz))::date = d.day) AS wasted
 FROM days d;
