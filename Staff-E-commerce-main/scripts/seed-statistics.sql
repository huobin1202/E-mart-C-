/* Dữ liệu thống kê mẫu rải đều từ 01/2024 đến hết hôm qua (thay cho seed-statistics-history.sql,
   seed-statistics-2026.sql, seed-product-quarters-2026.sql, seed-statistics-demo.sql).
   Chạy tự động bởi setup-db.bat. Chỉ chạy một lần cho mỗi database (dấu 'statistics-demo-v3');
   lần đầu sẽ xóa dữ liệu thống kê mẫu cũ (bản v2 và DEMO24/25/26, D26P, DEMO-ORD/INV) rồi sinh lại.
   Không sinh đơn trong ngày chạy (giờ Việt Nam) để số liệu "hôm nay" chỉ gồm đơn thật.

   Theo đúng nghiệp vụ của ứng dụng:
   - Đơn POS hoàn tất: thành tiền = tổng (số lượng × đơn giá bán), có thanh toán, hóa đơn và dòng hóa đơn khớp đơn.
   - Khách có tài khoản được 1 điểm / 10.000đ; khách lẻ không có điểm.
   - Mỗi tháng nhập hàng theo nhà cung cấp, đơn giá nhập = giá vốn sản phẩm, đúng bằng lượng bán trong tháng;
     nhật ký kho ghi "Nhập hàng" (+) và "Xuất bán" (−) nên tồn kho hiện tại không đổi.
   - Số đơn tăng theo năm (2025 +25%, 2026 +50%) và theo mùa (cuối năm cao, đầu năm thấp);
     mỗi quý có nhiều hơn 10 sản phẩm, nhóm bán chạy thay đổi theo quý để Top 10 có ý nghĩa.
   - Dữ liệu sinh bằng bộ số giả ngẫu nhiên có hạt giống cố định: mọi máy có cùng một bộ dữ liệu. */
SET NOCOUNT ON;
SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET ARITHABORT ON;
BEGIN TRANSACTION;

IF EXISTS (SELECT 1 FROM dbo.authorization_migrations WHERE name = 'statistics-demo-v3')
BEGIN
    COMMIT TRANSACTION;
    PRINT N'Dữ liệu thống kê mẫu đã có (statistics-demo-v3), bỏ qua.';
    RETURN;
END;

/* ---------- Dọn dữ liệu thống kê mẫu cũ ---------- */
DECLARE @oldOrders TABLE (id int PRIMARY KEY, order_number varchar(100), customer_id int NULL, points int);
INSERT @oldOrders
SELECT id, order_number, customer_id, ISNULL(points_earned, 0) FROM dbo.[orders]
WHERE order_number LIKE 'DEMO2[456]-%' OR order_number LIKE 'D26P-%' OR order_number LIKE 'DEMO-ORD-%'
   OR note LIKE N'[[]TK-DEMO]%';

UPDATE c SET reward_points = CASE WHEN c.reward_points > x.points THEN c.reward_points - x.points ELSE 0 END
FROM dbo.customers c
JOIN (SELECT customer_id, SUM(points) AS points FROM @oldOrders WHERE customer_id IS NOT NULL GROUP BY customer_id) x
  ON x.customer_id = c.id;
DELETE a FROM dbo.inventory_adjustments a JOIN @oldOrders o ON a.reason = N'Xuất bán ' + o.order_number;

DISABLE TRIGGER dbo.trg_invoices_lock_paid_amounts ON dbo.invoices;
DISABLE TRIGGER dbo.trg_invoice_items_lock_paid_snapshot ON dbo.invoice_items;
DELETE ii FROM dbo.invoice_items ii JOIN dbo.invoices i ON i.id = ii.invoice_id
WHERE i.order_id IN (SELECT id FROM @oldOrders) OR i.invoice_number LIKE 'DEMO-INV-%';
DELETE FROM dbo.invoices WHERE order_id IN (SELECT id FROM @oldOrders) OR invoice_number LIKE 'DEMO-INV-%';
ENABLE TRIGGER dbo.trg_invoice_items_lock_paid_snapshot ON dbo.invoice_items;
ENABLE TRIGGER dbo.trg_invoices_lock_paid_amounts ON dbo.invoices;

DELETE FROM dbo.promotion_redemptions WHERE order_id IN (SELECT id FROM @oldOrders);
-- Bảng ví voucher do backend tạo ở lần khởi động đầu tiên, có thể chưa tồn tại.
IF OBJECT_ID(N'dbo.customer_vouchers', N'U') IS NOT NULL
BEGIN
    SELECT id INTO #oldOrderIds FROM @oldOrders;
    EXEC (N'UPDATE dbo.customer_vouchers SET order_id = NULL, used_at = NULL WHERE order_id IN (SELECT id FROM #oldOrderIds);');
    DROP TABLE #oldOrderIds;
END;
DELETE FROM dbo.payments WHERE order_id IN (SELECT id FROM @oldOrders);
DELETE FROM dbo.order_items WHERE order_id IN (SELECT id FROM @oldOrders);
DELETE FROM dbo.[orders] WHERE id IN (SELECT id FROM @oldOrders);

DECLARE @oldPurchases TABLE (id int PRIMARY KEY, po_code varchar(20));
INSERT @oldPurchases SELECT id, po_code FROM dbo.purchase_orders
WHERE po_code LIKE 'DEMO2[456]-%' OR po_code LIKE 'D26P-%' OR note LIKE N'[[]TK-DEMO]%';
DELETE a FROM dbo.inventory_adjustments a JOIN @oldPurchases p ON a.reason = N'Nhập hàng ' + p.po_code;
DELETE FROM dbo.purchase_order_items WHERE purchase_order_id IN (SELECT id FROM @oldPurchases);
DELETE FROM dbo.purchase_orders WHERE id IN (SELECT id FROM @oldPurchases);

/* ---------- Dữ liệu gốc ---------- */
DECLARE @products TABLE (rn int PRIMARY KEY, id int, price decimal(12,2), cost decimal(12,2), supplier_id int);
INSERT @products
SELECT ROW_NUMBER() OVER (ORDER BY id), id, selling_price,
       CASE WHEN cost > 0 AND cost < selling_price THEN cost ELSE ROUND(selling_price * 0.7, -2) END, supplier_id
FROM dbo.products WHERE is_active = 1 AND selling_price > 0 AND supplier_id IS NOT NULL;
DECLARE @productCount int = (SELECT COUNT(*) FROM @products);
-- Nhóm bán chạy chỉ gồm hàng tiêu dùng thường ngày (< 100.000đ); hàng giá trị cao bán lẻ tẻ.
DECLARE @hotPool TABLE (rn int PRIMARY KEY, id int);
INSERT @hotPool SELECT ROW_NUMBER() OVER (ORDER BY rn), id FROM @products WHERE price < 100000;
DECLARE @hotCount int = (SELECT COUNT(*) FROM @hotPool);

DECLARE @staff TABLE (rn int PRIMARY KEY, user_id int, employee_id int NULL);
INSERT @staff SELECT ROW_NUMBER() OVER (ORDER BY id), id, employee_id FROM dbo.users WHERE is_active = 1 AND employee_id IS NOT NULL;
IF NOT EXISTS (SELECT 1 FROM @staff)
    INSERT @staff SELECT TOP (1) 1, id, employee_id FROM dbo.users ORDER BY id;
DECLARE @staffCount int = (SELECT COUNT(*) FROM @staff);

DECLARE @customers TABLE (rn int PRIMARY KEY, id int);
INSERT @customers SELECT ROW_NUMBER() OVER (ORDER BY id), id FROM dbo.customers WHERE is_active = 1;
DECLARE @customerCount int = (SELECT COUNT(*) FROM @customers);

IF @productCount < 15 OR @hotCount < 12 OR @staffCount = 0
    THROW 50001, 'Cần ít nhất 15 sản phẩm đang bán (có nhà cung cấp) và một tài khoản nhân viên.', 1;

/* ---------- Sinh dữ liệu theo tháng ---------- */
-- Mốc cắt: 0 giờ hôm nay theo giờ Việt Nam (UTC+7), đổi về UTC. Đơn mẫu chỉ nằm trước mốc này.
DECLARE @now datetime = DATEADD(hour, -7, CAST(CAST(DATEADD(hour, 7, GETUTCDATE()) AS date) AS datetime));
DECLARE @r bigint = 20240101, @v int;
DECLARE @year int = 2024, @month int, @quarter int, @hot int, @orderCount int, @i int, @lineCount int, @l int, @try int;
DECLARE @day int, @date datetime, @pick int, @product int, @price decimal(12,2), @qty int;
DECLARE @customer int, @user int, @employee int, @method varchar(20);
DECLARE @order int, @invoice int, @purchase int, @subtotal decimal(12,2), @number varchar(20), @supplier int;

DECLARE @monthOrders TABLE (seq int PRIMARY KEY, order_date datetime, customer_id int NULL, user_id int, employee_id int NULL, method varchar(20));
DECLARE @monthLines TABLE (seq int, product_id int, quantity int, unit_price decimal(12,2), PRIMARY KEY (seq, product_id));

WHILE DATEFROMPARTS(@year, 1, 1) <= @now
BEGIN
    SET @month = 1;
    WHILE @month <= 12 AND DATEFROMPARTS(@year, @month, 1) <= @now
    BEGIN
        DELETE FROM @monthOrders; DELETE FROM @monthLines;
        SET @quarter = (@month - 1) / 3 + 1;
        -- Nhóm hàng bán chạy dịch chuyển theo từng quý.
        SET @hot = (((@year - 2024) * 4 + @quarter) * 7) % @hotCount;
        SET @orderCount = ROUND(20.0 * CHOOSE(@month, 0.8, 0.7, 0.9, 0.9, 1.0, 1.0, 1.1, 1.0, 1.0, 1.1, 1.2, 1.5)
                                    * (1 + 0.25 * (@year - 2024)), 0);
        SET @i = 1;
        WHILE @i <= @orderCount
        BEGIN
            SET @r = (@r * 1103515245 + 12345) % 2147483648; SET @v = @r / 65536;
            SET @day = 1 + @v % 28;
            SET @r = (@r * 1103515245 + 12345) % 2147483648; SET @v = @r / 65536;
            -- 02:00–11:59 UTC = 09:00–18:59 giờ Việt Nam.
            SET @date = DATEADD(minute, @v % 600 + 120, CAST(DATEFROMPARTS(@year, @month, @day) AS datetime));
            IF @date < @now
            BEGIN
                SET @r = (@r * 1103515245 + 12345) % 2147483648; SET @v = @r / 65536;
                SET @customer = CASE WHEN @customerCount > 0 AND @v % 10 < 6
                                     THEN (SELECT id FROM @customers WHERE rn = 1 + (@v / 10) % @customerCount) END;
                SELECT @user = user_id, @employee = employee_id FROM @staff WHERE rn = 1 + (@v / 7) % @staffCount;
                SET @method = CHOOSE(1 + (@v / 3) % 3, 'cash', 'card', 'e_wallet');
                INSERT @monthOrders VALUES (@i, @date, @customer, @user, @employee, @method);

                SET @r = (@r * 1103515245 + 12345) % 2147483648; SET @v = @r / 65536;
                SET @lineCount = 1 + @v % 4;
                SET @l = 1;
                WHILE @l <= @lineCount
                BEGIN
                    SET @try = 0;
                    WHILE @try < 5
                    BEGIN
                        SET @r = (@r * 1103515245 + 12345) % 2147483648; SET @v = @r / 65536;
                        IF @v % 100 < 65
                            SELECT @product = p.id, @price = p.price FROM @hotPool h JOIN @products p ON p.id = h.id
                            WHERE h.rn = (@hot + (@v / 100) % 12) % @hotCount + 1;
                        ELSE
                            SELECT @product = id, @price = price FROM @products WHERE rn = (@v / 100) % @productCount + 1;
                        -- Hàng 100.000–300.000đ nhận 1/3, hàng >= 300.000đ nhận 1/6 số lần được chọn.
                        IF NOT EXISTS (SELECT 1 FROM @monthLines WHERE seq = @i AND product_id = @product)
                           AND (@price < 100000 OR (@price < 300000 AND (@v / 7) % 3 = 0) OR (@v / 7) % 6 = 0) BREAK;
                        SET @try += 1;
                    END;
                    IF @try < 5
                    BEGIN
                        SET @r = (@r * 1103515245 + 12345) % 2147483648; SET @v = @r / 65536;
                        -- Mỗi dòng hàng khoảng 30.000–150.000đ (tối đa 24 đơn vị, ví dụ một thùng mì); hàng >= 100.000đ mua 1 cái.
                        SET @qty = CASE WHEN @price >= 100000 THEN 1
                                        ELSE (SELECT MIN(x) FROM (VALUES (24), (CAST(CEILING((30000 + @v % 120000) / @price) AS int))) t(x)) END;
                        INSERT @monthLines VALUES (@i, @product, @qty, @price);
                    END;
                    SET @l += 1;
                END;
            END;
            SET @i += 1;
        END;

        /* Phiếu nhập đầu tháng, mỗi nhà cung cấp một phiếu, đủ lượng sẽ bán trong tháng. */
        SET @date = DATEADD(hour, 1, CAST(DATEFROMPARTS(@year, @month, 1) AS datetime));
        SELECT TOP (1) @user = user_id, @employee = employee_id FROM @staff ORDER BY rn;
        DECLARE supplier_cursor CURSOR LOCAL FAST_FORWARD FOR
            SELECT DISTINCT p.supplier_id FROM @monthLines l JOIN @products p ON p.id = l.product_id ORDER BY p.supplier_id;
        OPEN supplier_cursor;
        FETCH NEXT FROM supplier_cursor INTO @supplier;
        WHILE @@FETCH_STATUS = 0
        BEGIN
            INSERT dbo.purchase_orders (po_code, supplier_id, user_id, employee_id, total_amount, note, status, created_at, updated_at)
            VALUES (CONCAT('TK', @year % 100, RIGHT(CONCAT('0', @month), 2), '-', @supplier), @supplier, @user, @employee, 0,
                    CONCAT(N'[TK-DEMO] Nhập hàng tháng ', @month, N'/', @year), 'completed', @date, @date);
            SET @purchase = SCOPE_IDENTITY();
            SET @number = CONCAT('PN-', FORMAT(@purchase, '000'));
            INSERT dbo.purchase_order_items (purchase_order_id, product_id, quantity, unit_cost)
            SELECT @purchase, p.id, SUM(l.quantity), p.cost
            FROM @monthLines l JOIN @products p ON p.id = l.product_id
            WHERE p.supplier_id = @supplier GROUP BY p.id, p.cost;
            UPDATE dbo.purchase_orders
            SET po_code = @number,
                total_amount = (SELECT SUM(line_total) FROM dbo.purchase_order_items WHERE purchase_order_id = @purchase)
            WHERE id = @purchase;
            INSERT dbo.inventory_adjustments (product_id, change_amount, reason, user_id, created_at)
            SELECT product_id, quantity, N'Nhập hàng ' + @number, @user, @date
            FROM dbo.purchase_order_items WHERE purchase_order_id = @purchase;
            FETCH NEXT FROM supplier_cursor INTO @supplier;
        END;
        CLOSE supplier_cursor; DEALLOCATE supplier_cursor;

        /* Đơn bán, thanh toán, hóa đơn, nhật ký kho, điểm thưởng. */
        DECLARE order_cursor CURSOR LOCAL FAST_FORWARD FOR
            SELECT o.seq, o.order_date, o.customer_id, o.user_id, o.employee_id, o.method
            FROM @monthOrders o WHERE EXISTS (SELECT 1 FROM @monthLines l WHERE l.seq = o.seq) ORDER BY o.order_date, o.seq;
        OPEN order_cursor;
        FETCH NEXT FROM order_cursor INTO @i, @date, @customer, @user, @employee, @method;
        WHILE @@FETCH_STATUS = 0
        BEGIN
            SELECT @subtotal = SUM(quantity * unit_price) FROM @monthLines WHERE seq = @i;
            INSERT dbo.[orders] (order_number, customer_id, user_id, order_type, status, subtotal, discount, total_amount,
                payment_method, payment_status, note, created_at, updated_at, points_used, points_earned, cash_received)
            VALUES (CONCAT('TK-', NEWID()), @customer, @user, 'pos', 'completed', @subtotal, 0, @subtotal,
                @method, 'paid', N'[TK-DEMO] Dữ liệu thống kê mẫu', @date, @date, 0,
                CASE WHEN @customer IS NULL THEN 0 ELSE FLOOR(@subtotal / 10000) END,
                CASE WHEN @method = 'cash' THEN @subtotal END);
            SET @order = SCOPE_IDENTITY();
            SET @number = CONCAT('DH-', FORMAT(@order, '000'));
            UPDATE dbo.[orders] SET order_number = @number WHERE id = @order;

            INSERT dbo.order_items (order_id, product_id, quantity, unit_price, total_price, created_at)
            SELECT @order, product_id, quantity, unit_price, quantity * unit_price, @date FROM @monthLines WHERE seq = @i;
            INSERT dbo.payments (order_id, amount, method, transaction_ref, status, created_at)
            VALUES (@order, @subtotal, @method, CASE WHEN @method <> 'cash' THEN CONCAT('TK', @order) END, 'completed', @date);

            INSERT dbo.invoices (order_id, employee_id, customer_id, invoice_number, invoice_status, payment_status, payment_method,
                customer_name, customer_phone, customer_email, customer_address, subtotal, tax_amount, shipping_fee,
                discount_amount, total_amount, issued_at, updated_at)
            SELECT @order, @employee, @customer, CONCAT('INV-', FORMAT(@order, '000')), 'issued', 'pending', @method,
                   COALESCE(c.full_name, N'Khách lẻ'), c.phone, c.email, c.address, @subtotal, 0, 0, 0, @subtotal, @date, @date
            FROM (SELECT 1 AS one) x LEFT JOIN dbo.customers c ON c.id = @customer;
            SET @invoice = SCOPE_IDENTITY();
            INSERT dbo.invoice_items (invoice_id, product_id, product_name, sku, quantity, unit_price, total_price)
            SELECT @invoice, l.product_id, p.product_name, p.sku, l.quantity, l.unit_price, l.quantity * l.unit_price
            FROM @monthLines l JOIN dbo.products p ON p.id = l.product_id WHERE l.seq = @i;
            UPDATE dbo.invoices SET invoice_status = 'paid', payment_status = 'paid' WHERE id = @invoice;

            INSERT dbo.inventory_adjustments (product_id, change_amount, reason, user_id, created_at)
            SELECT product_id, -quantity, N'Xuất bán ' + @number, @user, @date FROM @monthLines WHERE seq = @i;
            IF @customer IS NOT NULL
                UPDATE dbo.customers SET reward_points = reward_points + FLOOR(@subtotal / 10000) WHERE id = @customer;

            FETCH NEXT FROM order_cursor INTO @i, @date, @customer, @user, @employee, @method;
        END;
        CLOSE order_cursor; DEALLOCATE order_cursor;

        SET @month += 1;
    END;
    SET @year += 1;
END;

INSERT dbo.authorization_migrations (name) VALUES ('statistics-demo-v3');
COMMIT TRANSACTION;

/* Tóm tắt theo quý (giờ Việt Nam). */
SELECT YEAR(DATEADD(hour, 7, o.created_at)) AS nam, DATEPART(quarter, DATEADD(hour, 7, o.created_at)) AS quy,
       COUNT(DISTINCT o.id) AS so_don, COUNT(DISTINCT i.product_id) AS so_san_pham, SUM(i.total_price) AS doanh_thu
FROM dbo.[orders] o JOIN dbo.order_items i ON i.order_id = o.id
WHERE o.note LIKE N'[[]TK-DEMO]%'
GROUP BY YEAR(DATEADD(hour, 7, o.created_at)), DATEPART(quarter, DATEADD(hour, 7, o.created_at))
ORDER BY nam, quy;
