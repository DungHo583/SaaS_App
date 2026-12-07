-- Ghi số liệu ngày vào saas_platform. Dùng chung: src/lib/platform/stats.ts và scripts/collect-stats.mjs.
INSERT INTO tenant_daily_stats (tenant_id, stat_date, sessions_count, bills_count, revenue, abnormal_close_count, loss_amount,
                                 cancelled_after_cook_count, audit_head_id, audit_head_hash, collected_at)
 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, now())
 ON CONFLICT (tenant_id, stat_date) DO UPDATE SET
    sessions_count = EXCLUDED.sessions_count, bills_count = EXCLUDED.bills_count, revenue = EXCLUDED.revenue,
    abnormal_close_count = EXCLUDED.abnormal_close_count, loss_amount = EXCLUDED.loss_amount,
    cancelled_after_cook_count = EXCLUDED.cancelled_after_cook_count,
    audit_head_id = EXCLUDED.audit_head_id, audit_head_hash = EXCLUDED.audit_head_hash, collected_at = now();
