/* Sửa dữ liệu mẫu cũ bị lệch trên các database đã tạo trước đây (bản seed cũ nhập tay số tiền).
   Chạy tự động bởi setup-db.bat; chạy lại nhiều lần an toàn (lần sau không còn gì để sửa).
   Chỉ chạm vào dòng đang sai: đơn do ứng dụng tạo luôn khớp chi tiết nên không bị ảnh hưởng.

   1. Đơn giá dòng hàng của 30 đơn mẫu đầu tiên = giá bán sản phẩm. Đơn có tạm tính khác tổng dòng hàng, hoặc đơn mẫu (POS cũ, không có checkout_key) dùng khuyến mãi
      ngoài thời hạn / chưa đủ giá trị tối thiểu: tính lại tạm tính, giảm giá, thành tiền; đồng bộ hóa đơn,
      dòng hóa đơn và thanh toán.
   2. Phiếu nhập: giá nhập >= giá bán (gõ nhầm) đổi về giá vốn; tổng tiền khác tổng các dòng.
   3. Nhật ký kho: khôi phục chữ bị mất dấu, đổi mã phiếu cũ (PO0001, mã tạm) sang mã hiện tại, xóa dòng "nhập hàng" của phiếu chưa hoàn tất.
      ghi bù dòng nhập kho còn thiếu của phiếu đã hoàn tất; ghi bù thanh toán cho đơn đã thanh toán mà thiếu giao dịch.
   4. Giá vốn sản phẩm bằng 0 hoặc >= giá bán: lấy giá nhập gần nhất hợp lý, không có thì 70% giá bán.
   5. Voucher không dùng giới hạn lượt chung; số lượt đã dùng = số đơn chưa hủy có lượt sử dụng khuyến mãi.
   6. Đơn POS tiền mặt thiếu tiền khách đưa; đơn POS thiếu dòng "Xuất bán"; đơn có khuyến mãi thiếu lượt sử dụng.
      Một lần (dấu 'demo-ledger-v1'): tích điểm cho 30 đơn mẫu gốc và cân sổ kho (tồn kho = tổng nhật ký kho). */
SET NOCOUNT ON;
SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET ARITHABORT ON;
BEGIN TRANSACTION;

/* ---------- 1. Đơn hàng mẫu lệch tiền ---------- */
-- Bản seed cũ (30 đơn POS đầu tiên, không có checkout_key) nhập tay đơn giá không khớp sản phẩm
-- (vd. máy xay sinh tố 20.000đ, kẹo 600.000đ): đơn giá = giá bán của sản phẩm.
UPDATE oi SET unit_price = p.selling_price, total_price = oi.quantity * p.selling_price
FROM dbo.order_items oi
JOIN dbo.[orders] o ON o.id = oi.order_id
JOIN dbo.products p ON p.id = oi.product_id
WHERE o.id <= 30 AND o.order_type = 'pos' AND o.checkout_key IS NULL AND o.note IS NULL
  AND o.order_number = CONCAT('DH-', FORMAT(o.id, '000'))
  AND (oi.unit_price <> p.selling_price OR oi.total_price <> oi.quantity * p.selling_price);
DECLARE @fixedLines int = @@ROWCOUNT;
-- Dòng hàng nào cũng phải có thành tiền = số lượng × đơn giá.
UPDATE dbo.order_items SET total_price = quantity * unit_price WHERE total_price <> quantity * unit_price;
SET @fixedLines += @@ROWCOUNT;

DECLARE @fix TABLE (order_id int PRIMARY KEY, subtotal decimal(12,2), promotion_id int NULL, discount decimal(12,2), total decimal(12,2));

INSERT @fix (order_id, subtotal, promotion_id, discount, total)
SELECT o.id, x.total, o.promotion_id, 0, 0
FROM dbo.[orders] o
JOIN (SELECT order_id, SUM(total_price) AS total FROM dbo.order_items GROUP BY order_id) x ON x.order_id = o.id
LEFT JOIN dbo.promotions p ON p.id = o.promotion_id
LEFT JOIN dbo.invoice_promotions ip ON ip.promotion_id = o.promotion_id
WHERE o.subtotal <> x.total
   OR (o.order_type = 'pos' AND o.checkout_key IS NULL AND o.note IS NULL AND o.promotion_id IS NOT NULL
       AND (p.id IS NULL OR x.total < ISNULL(ip.min_invoice_amount, 0)
            OR CAST(o.created_at AS date) < CAST(p.start_date AS date)
            OR CAST(o.created_at AS date) > CAST(p.end_date AS date)));

-- Khuyến mãi chỉ giữ khi còn hiệu lực tại ngày bán và đủ giá trị tối thiểu.
UPDATE f SET promotion_id = NULL
FROM @fix f
JOIN dbo.[orders] o ON o.id = f.order_id
LEFT JOIN dbo.promotions p ON p.id = f.promotion_id
LEFT JOIN dbo.invoice_promotions ip ON ip.promotion_id = f.promotion_id
WHERE f.promotion_id IS NOT NULL
  AND (p.id IS NULL OR f.subtotal < ISNULL(ip.min_invoice_amount, 0)
       OR CAST(o.created_at AS date) < CAST(p.start_date AS date)
       OR CAST(o.created_at AS date) > CAST(p.end_date AS date));

UPDATE f SET discount = CASE
    WHEN p.discount_type = 'percent' THEN
      CASE WHEN p.max_discount IS NOT NULL AND ROUND(f.subtotal * p.discount_value / 100, 0) > p.max_discount
           THEN p.max_discount ELSE ROUND(f.subtotal * p.discount_value / 100, 0) END
    WHEN p.discount_value > f.subtotal THEN f.subtotal
    ELSE p.discount_value END
FROM @fix f JOIN dbo.promotions p ON p.id = f.promotion_id;

UPDATE @fix SET total = subtotal - discount;

-- Bỏ các đơn mà giá trị tính lại không đổi (chạy lại script sẽ không làm gì).
DELETE f FROM @fix f JOIN dbo.[orders] o ON o.id = f.order_id
WHERE o.subtotal = f.subtotal AND o.discount = f.discount AND o.total_amount = f.total
  AND ISNULL(o.promotion_id, -1) = ISNULL(f.promotion_id, -1)
  AND NOT EXISTS (SELECT 1 FROM dbo.invoices i WHERE i.order_id = o.id
                  AND (i.subtotal <> f.subtotal OR i.discount_amount <> f.discount
                       OR i.subtotal <> (SELECT ISNULL(SUM(ii.total_price), 0) FROM dbo.invoice_items ii WHERE ii.invoice_id = i.id)));

DECLARE @fixedOrders int = (SELECT COUNT(*) FROM @fix);
IF @fixedOrders > 0
BEGIN
    UPDATE o SET subtotal = f.subtotal, promotion_id = f.promotion_id, discount = f.discount, total_amount = f.total
    FROM dbo.[orders] o JOIN @fix f ON f.order_id = o.id;

    -- Hóa đơn đã thanh toán bị khóa số tiền bằng trigger; tạm tắt trong giao dịch này để sửa dữ liệu mẫu.
    DISABLE TRIGGER dbo.trg_invoices_lock_paid_amounts ON dbo.invoices;
    DISABLE TRIGGER dbo.trg_invoice_items_lock_paid_snapshot ON dbo.invoice_items;

    DELETE ii FROM dbo.invoice_items ii JOIN dbo.invoices i ON i.id = ii.invoice_id JOIN @fix f ON f.order_id = i.order_id;
    INSERT dbo.invoice_items (invoice_id, product_id, product_name, sku, quantity, unit_price, total_price)
    SELECT i.id, oi.product_id, COALESCE(p.product_name, N'Sản phẩm'), p.sku, SUM(oi.quantity),
           CAST(SUM(oi.total_price) / NULLIF(SUM(oi.quantity), 0) AS decimal(12,2)), SUM(oi.total_price)
    FROM dbo.invoices i JOIN @fix f ON f.order_id = i.order_id
    JOIN dbo.order_items oi ON oi.order_id = i.order_id
    LEFT JOIN dbo.products p ON p.id = oi.product_id
    GROUP BY i.id, oi.product_id, p.product_name, p.sku;
    UPDATE i SET subtotal = f.subtotal, discount_amount = f.discount,
                 total_amount = f.subtotal + i.tax_amount + i.shipping_fee - f.discount
    FROM dbo.invoices i JOIN @fix f ON f.order_id = i.order_id;

    ENABLE TRIGGER dbo.trg_invoice_items_lock_paid_snapshot ON dbo.invoice_items;
    ENABLE TRIGGER dbo.trg_invoices_lock_paid_amounts ON dbo.invoices;

    -- Thanh toán: đơn có đúng một giao dịch hoàn tất thì số tiền = thành tiền đơn.
    UPDATE pm SET amount = f.total
    FROM dbo.payments pm JOIN @fix f ON f.order_id = pm.order_id
    WHERE pm.status = 'completed'
      AND (SELECT COUNT(*) FROM dbo.payments x WHERE x.order_id = pm.order_id AND x.status = 'completed') = 1;
END;

-- Hóa đơn phải gắn đúng khách hàng và nhân viên của đơn (bản seed cũ bỏ trống).
UPDATE i SET customer_id = o.customer_id
FROM dbo.invoices i JOIN dbo.[orders] o ON o.id = i.order_id
WHERE i.customer_id IS NULL AND o.customer_id IS NOT NULL;
UPDATE i SET employee_id = u.employee_id
FROM dbo.invoices i JOIN dbo.[orders] o ON o.id = i.order_id JOIN dbo.users u ON u.id = o.user_id
WHERE i.employee_id IS NULL AND u.employee_id IS NOT NULL;

/* ---------- 2. Phiếu nhập ---------- */
-- Giá nhập >= giá bán là gõ nhầm (vd. PN-004 nhập lon Coca 15.000đ với giá 50.000đ): dùng giá vốn hợp lý của sản phẩm.
-- Ứng dụng nay chặn trường hợp này khi lập phiếu nhập.
UPDATE i SET unit_cost = pr.cost
FROM dbo.purchase_order_items i JOIN dbo.products pr ON pr.id = i.product_id
WHERE pr.selling_price > 0 AND i.unit_cost >= pr.selling_price AND pr.cost > 0 AND pr.cost < pr.selling_price;
UPDATE p SET total_amount = x.total
FROM dbo.purchase_orders p
JOIN (SELECT purchase_order_id, SUM(line_total) AS total FROM dbo.purchase_order_items GROUP BY purchase_order_id) x
  ON x.purchase_order_id = p.id
WHERE p.total_amount <> x.total;
DECLARE @fixedPurchases int = @@ROWCOUNT;

/* ---------- 3. Nhật ký kho ---------- */
-- Dòng ghi trước khi cột chuyển sang Unicode đã mất dấu tiếng Việt (lưu thành '?').
UPDATE dbo.inventory_adjustments SET reason = N'Nhập hàng ' + SUBSTRING(reason, 11, 4000) WHERE reason LIKE N'Nh?p hàng %';
UPDATE dbo.inventory_adjustments SET reason = N'Đặt hàng ' + SUBSTRING(reason, 10, 4000) WHERE reason LIKE N'Đ?t hàng %';
UPDATE dbo.inventory_adjustments SET reason = N'Hủy ' + SUBSTRING(reason, 5, 4000) WHERE reason LIKE N'H?y %';
UPDATE dbo.inventory_adjustments SET reason = N'Hàng hư hỏng' WHERE reason = N'Hàng hư h?ng';
-- Mã phiếu kiểu cũ PO0001 (trước khi đổi sang PN-001).
UPDATE a SET reason = N'Nhập hàng ' + p.po_code
FROM dbo.inventory_adjustments a
JOIN dbo.purchase_orders p ON a.reason = N'Nhập hàng PO' + RIGHT('0000' + CAST(p.id AS varchar(10)), 4)
WHERE a.reason LIKE N'Nhập hàng PO[0-9][0-9][0-9][0-9]';
-- Mã tạm còn sót khi phiếu được hoàn tất trước lúc gán số chính thức: khớp theo thời điểm, sản phẩm, số lượng.
UPDATE a SET reason = N'Nhập hàng ' + p.po_code
FROM dbo.inventory_adjustments a
JOIN dbo.purchase_orders p ON p.status = 'completed' AND a.created_at = p.updated_at
JOIN dbo.purchase_order_items d ON d.purchase_order_id = p.id AND d.product_id = a.product_id AND d.quantity = a.change_amount
WHERE a.reason LIKE N'Nhập hàng %'
  AND NOT EXISTS (SELECT 1 FROM dbo.purchase_orders x WHERE a.reason = N'Nhập hàng ' + x.po_code);
-- Phiếu chưa hoàn tất thì chưa được ghi nhập kho.
DELETE a FROM dbo.inventory_adjustments a
JOIN dbo.purchase_orders p ON a.reason = N'Nhập hàng ' + p.po_code
WHERE p.status <> 'completed';
-- Phiếu đã hoàn tất phải có dòng nhập kho cho từng sản phẩm (bản seed cũ thiếu một số dòng).
INSERT dbo.inventory_adjustments (product_id, change_amount, reason, user_id, created_at)
SELECT d.product_id, d.quantity, N'Nhập hàng ' + p.po_code, p.user_id, COALESCE(p.updated_at, p.created_at)
FROM dbo.purchase_order_items d JOIN dbo.purchase_orders p ON p.id = d.purchase_order_id
WHERE p.status = 'completed'
  AND NOT EXISTS (SELECT 1 FROM dbo.inventory_adjustments a WHERE a.product_id = d.product_id AND a.reason = N'Nhập hàng ' + p.po_code);

/* ---------- Thanh toán bị thiếu ---------- */
-- Đơn đã thanh toán nhưng không có giao dịch nào (tạo bởi phiên bản cũ): ghi bù một giao dịch đúng số tiền.
INSERT dbo.payments (order_id, amount, method, transaction_ref, status, created_at)
SELECT o.id, o.total_amount, COALESCE(o.payment_method, 'cash'), NULL, 'completed', COALESCE(o.updated_at, o.created_at)
FROM dbo.[orders] o
WHERE o.payment_status = 'paid' AND NOT EXISTS (SELECT 1 FROM dbo.payments p WHERE p.order_id = o.id);

/* ---------- Điểm thưởng chưa ghi trên đơn ---------- */
-- Phiên bản cũ cộng điểm vào tài khoản nhưng không ghi points_earned lên đơn. Chỉ ghi bù khi phần điểm
-- chênh lệch của khách khớp đúng tổng điểm (1 điểm / 10.000đ) của các đơn hoàn tất còn thiếu.
;WITH missing AS (
    SELECT o.customer_id, SUM(CAST(FLOOR(o.total_amount / 10000) AS int)) AS points
    FROM dbo.[orders] o
    WHERE o.customer_id IS NOT NULL AND o.status = 'completed' AND o.payment_status = 'paid' AND o.points_earned = 0
      AND o.total_amount >= 10000
    GROUP BY o.customer_id
), balance AS (
    SELECT c.id AS customer_id,
           c.reward_points - ISNULL((SELECT SUM(ISNULL(o.points_earned, 0) - ISNULL(o.points_used, 0))
                                     FROM dbo.[orders] o WHERE o.customer_id = c.id AND o.status <> 'cancelled'), 0) AS gap
    FROM dbo.customers c
)
UPDATE o SET points_earned = FLOOR(o.total_amount / 10000)
FROM dbo.[orders] o
JOIN missing m ON m.customer_id = o.customer_id
JOIN balance b ON b.customer_id = o.customer_id AND b.gap = m.points AND b.gap > 0
WHERE o.status = 'completed' AND o.payment_status = 'paid' AND o.points_earned = 0 AND o.total_amount >= 10000;

/* ---------- Tên sản phẩm mất dấu ---------- */
UPDATE dbo.products SET product_name = N'Kem dưỡng da Pond''s'
WHERE sku = '8900000000022' AND product_name LIKE N'%?%';
DISABLE TRIGGER dbo.trg_invoice_items_lock_paid_snapshot ON dbo.invoice_items;
UPDATE ii SET product_name = p.product_name
FROM dbo.invoice_items ii JOIN dbo.products p ON p.id = ii.product_id
WHERE ii.product_name LIKE N'%?%' AND p.product_name NOT LIKE N'%?%';
ENABLE TRIGGER dbo.trg_invoice_items_lock_paid_snapshot ON dbo.invoice_items;

/* ---------- 6. Đơn mẫu gốc và sổ kho ---------- */
-- Đơn POS tiền mặt đã thu tiền phải ghi tiền khách đưa (đơn mẫu cũ để trống): khách đưa đúng số tiền.
UPDATE dbo.[orders] SET cash_received = total_amount
WHERE order_type = 'pos' AND payment_method = 'cash' AND payment_status = 'paid' AND cash_received IS NULL;
-- Đơn POS chưa hủy đã trừ kho thì phải có dòng "Xuất bán" trên nhật ký kho (đơn mẫu cũ thiếu).
INSERT dbo.inventory_adjustments (product_id, change_amount, reason, user_id, created_at)
SELECT oi.product_id, -SUM(oi.quantity), N'Xuất bán ' + o.order_number, o.user_id, o.created_at
FROM dbo.[orders] o JOIN dbo.order_items oi ON oi.order_id = o.id
WHERE o.order_type = 'pos' AND o.status <> 'cancelled'
  AND NOT EXISTS (SELECT 1 FROM dbo.inventory_adjustments a WHERE a.reason = N'Xuất bán ' + o.order_number)
GROUP BY oi.product_id, o.order_number, o.user_id, o.created_at;
-- Đơn hoàn tất có áp dụng khuyến mãi phải có lượt sử dụng (đơn mẫu cũ thiếu).
INSERT dbo.promotion_redemptions (promotion_id, customer_id, order_id, redeemed_at, discount_amount)
SELECT o.promotion_id, o.customer_id, o.id, COALESCE(o.updated_at, o.created_at),
       CASE WHEN o.discount - ISNULL(o.points_used, 0) * 1000 > 0 THEN o.discount - ISNULL(o.points_used, 0) * 1000 ELSE 0 END
FROM dbo.[orders] o
WHERE o.promotion_id IS NOT NULL AND o.status = 'completed'
  AND NOT EXISTS (SELECT 1 FROM dbo.promotion_redemptions r WHERE r.order_id = o.id AND r.promotion_id = o.promotion_id);
UPDATE r SET discount_amount = CASE WHEN o.discount - ISNULL(o.points_used, 0) * 1000 > 0 THEN o.discount - ISNULL(o.points_used, 0) * 1000 ELSE 0 END
FROM dbo.promotion_redemptions r JOIN dbo.[orders] o ON o.id = r.order_id
WHERE r.discount_amount IS NULL AND o.promotion_id = r.promotion_id;

IF NOT EXISTS (SELECT 1 FROM dbo.authorization_migrations WHERE name = 'demo-ledger-v1')
BEGIN
    -- Đơn mẫu gốc (30 đơn đầu) hoàn tất nhưng chưa tích điểm: 1 điểm / 10.000đ, cộng vào tài khoản khách.
    DECLARE @earned TABLE (order_id int PRIMARY KEY, customer_id int, points int);
    INSERT @earned
    SELECT o.id, o.customer_id, CAST(FLOOR(o.total_amount / 10000) AS int)
    FROM dbo.[orders] o
    WHERE o.id <= 30 AND o.order_type = 'pos' AND o.checkout_key IS NULL AND o.order_number = CONCAT('DH-', FORMAT(o.id, '000'))
      AND o.customer_id IS NOT NULL AND o.status = 'completed' AND o.payment_status = 'paid'
      AND ISNULL(o.points_earned, 0) = 0 AND o.total_amount >= 10000;
    UPDATE o SET points_earned = e.points FROM dbo.[orders] o JOIN @earned e ON e.order_id = o.id;
    UPDATE c SET reward_points = c.reward_points + x.points
    FROM dbo.customers c JOIN (SELECT customer_id, SUM(points) AS points FROM @earned GROUP BY customer_id) x ON x.customer_id = c.id;

    -- Sổ kho: tồn hiện tại = tổng nhật ký. Thiếu thì ghi "Tồn đầu kỳ" (01/01/2024 giờ Việt Nam, trước mọi giao dịch).
    -- Dữ liệu mẫu cũ có phiếu nhập đã hoàn tất mà không cộng vào tồn: khi đó tồn đầu kỳ = 0 và tồn hiện tại = tổng nhập − xuất.
    DECLARE @ledger TABLE (product_id int PRIMARY KEY, gap int);
    INSERT @ledger
    SELECT p.id, p.stock_quantity - ISNULL((SELECT SUM(a.change_amount) FROM dbo.inventory_adjustments a WHERE a.product_id = p.id), 0)
    FROM dbo.products p;
    INSERT dbo.inventory_adjustments (product_id, change_amount, reason, user_id, created_at)
    SELECT product_id, gap, N'Tồn đầu kỳ', NULL, '2023-12-31T17:00:00' FROM @ledger WHERE gap > 0;
    UPDATE p SET stock_quantity = p.stock_quantity - l.gap, updated_at = GETUTCDATE()
    FROM dbo.products p JOIN @ledger l ON l.product_id = p.id WHERE l.gap < 0;

    INSERT dbo.authorization_migrations (name) VALUES ('demo-ledger-v1');
END;

/* ---------- 4. Giá vốn ---------- */
-- Giá vốn = giá nhập gần nhất hợp lý (thấp hơn giá bán); bỏ qua phiếu nhập giá vô lý (vd. 50.000đ cho lon 15.000đ).
UPDATE p SET cost = COALESCE((
    SELECT TOP (1) i.unit_cost FROM dbo.purchase_order_items i JOIN dbo.purchase_orders po ON po.id = i.purchase_order_id
    WHERE i.product_id = p.id AND po.status = 'completed' AND i.unit_cost > 0 AND i.unit_cost < p.selling_price
    ORDER BY po.created_at DESC, po.id DESC),
  ROUND(p.selling_price * 0.7, -2))
FROM dbo.products p WHERE (p.cost = 0 OR p.cost >= p.selling_price) AND p.selling_price > 0;
DECLARE @fixedCosts int = @@ROWCOUNT;

/* ---------- 5. Khuyến mãi ---------- */
UPDATE dbo.promotions SET usage_limit = NULL WHERE type = 'voucher' AND usage_limit IS NOT NULL;
-- Số lượt đã dùng = số đơn chưa hủy có lượt sử dụng (gồm cả khuyến mãi theo sản phẩm, vốn không ghi vào orders.promotion_id).
UPDATE pr SET used_count = x.used
FROM dbo.promotions pr
CROSS APPLY (SELECT COUNT(DISTINCT r.order_id) AS used FROM dbo.promotion_redemptions r JOIN dbo.[orders] o ON o.id = r.order_id
             WHERE r.promotion_id = pr.id AND o.status <> 'cancelled') x
WHERE pr.used_count <> x.used;
UPDATE dbo.promotions SET usage_limit = used_count
WHERE type <> 'voucher' AND usage_limit IS NOT NULL AND usage_limit < used_count;

COMMIT TRANSACTION;
PRINT CONCAT(N'Sửa dữ liệu mẫu: ', @fixedLines, N' dòng hàng, ', @fixedOrders, N' đơn, ', @fixedPurchases, N' phiếu nhập, ', @fixedCosts, N' giá vốn sản phẩm.');
