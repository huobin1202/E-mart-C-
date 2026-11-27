const fs = require('node:fs');
const path = require('node:path');
const out = path.join(__dirname, 'english');
fs.mkdirSync(out, { recursive: true });
const header = `@startuml
skinparam dpi 180
skinparam defaultFontName Arial
skinparam defaultFontSize 13
skinparam backgroundColor white
skinparam shadowing false
skinparam roundcorner 6
skinparam sequence {
  ArrowColor #243B53
  LifeLineBorderColor #94A3B8
  GroupBorderColor #64748B
  GroupBackgroundColor #F8FAFC
  GroupHeaderBackgroundColor #E2E8F0
}
hide footbox
autonumber
`;
function people(actor, ui, controller, service, repository) {
  return `actor "${actor}" as U
boundary "${ui}" as UI
control "${controller}" as C
control "${service}" as S
entity "${repository}\\n(DAO)" as R
database "SQL Server" as DB
`;
}
const charts = [
['UC01', 'Admin / Staff Login', people('Staff / Admin', 'Login Page', 'AuthController', 'AuthService', 'UserRepository'), String.raw`
U -> UI: Enter username and password; click Sign in
break Required fields are missing
  UI --> U: Request username and password
end
UI -> C: POST /api/auth/login
C -> C: Check login throttle (account / IP)
break Temporary lockout is active
  C --> UI: 429 + retry-after information
  UI --> U: Show temporary lockout message
end
C -> S: LoginAsync(request)
S -> R: GetForLoginAsync(username)
R -> DB: SELECT Users JOIN Roles
DB --> R: User or null
R --> S: User or null
alt User does not exist
  S --> C: Invalid credentials
else User exists
  S -> S: BCrypt.Verify(password, PasswordHash)
  alt Password is incorrect
    S --> C: Invalid credentials
  else Account is inactive / locked, or role is customer
    S --> C: Account / role is not allowed to sign in here
  else Credentials, account and role are valid
    S -> R: UpdateLastLoginAsync(user)
    R -> DB: UPDATE Users.LastLogin
    DB --> R: Saved
    R --> S: Saved
    S -> S: Generate JWT
    S --> C: AuthResponse(token, role)
  end
end
alt Invalid credentials
  C -> C: Register failed attempt
  C -> C: Lock for 5 minutes after 5 consecutive failures
  C --> UI: 401 + generic credentials message
  UI --> U: Show error; remain on Login Page
else Account / role is not allowed
  C --> UI: Account / role error message
  UI --> U: Show error; remain on Login Page
else Login succeeded
  C -> C: Reset failed-attempt counter
  C --> UI: 200 + AuthResponse
  UI -> UI: Store token; load granted permissions
  UI --> U: Open Dashboard; show permitted menu items
end
`],
['UC02', 'Search and Filter Products', people('Member / Guest', 'Customer App', 'StorefrontController', 'StorefrontService', 'StorefrontRepository'), String.raw`
U -> UI: Open Home tab
UI -> C: GET /api/storefront/products
alt Connection fails
  UI --> U: Show connection error and Retry action
else Request reaches the server
  C -> S: GetAvailableProductsAsync(memberPricing)
  S -> S: Check product cache (TTL: 15 minutes)
  alt Cache hit, not expired
    S -> S: Use cached catalog
  else Cache miss / expired / invalidated
    S -> R: GetCatalogAsync()
    R -> DB: SELECT Products, Categories, Promotions\nInclude out-of-stock products that are still active
    DB --> R: Current catalog
    R --> S: Catalog data
    S -> S: Map product DTOs; cache for 15 minutes
  end
  S --> C: List<StorefrontProductDTO>
  C --> UI: 200 + products
  UI -> UI: Keep product list in device memory
  UI --> U: Display products
  loop User changes keyword or filters
    U -> UI: Enter keyword; select filters / exclusions
    UI -> UI: Filter locally\nAcross groups: AND; within a group: OR; exclusions: NOT
    alt Matches exist
      UI --> U: Display matching products and result count
    else No matches
      UI --> U: Show no-results message and Reset filters
    end
  end
end
note over UI,S: Local filtering does not call the API again.\nServer writes invalidate relevant caches.\nThe app must reload its catalog to receive updated data.
`],
['UC03', 'Place an Online Order', people('Member / Guest', 'Customer App', 'StorefrontController', 'StorefrontCheckoutService', 'StorefrontRepository'), String.raw`
U -> UI: Enter recipient and payment method\nMember may select a voucher and reward points
UI -> UI: Create and persist requestId + exact checkout payload\nReuse both when retrying the same checkout
UI -> C: POST order (requestId, items, recipient, payment)
C -> S: CreateAsync(memberId or guestSession, request)
S -> S: Validate recipient, quantities (1..1000), payment method\nReject guest voucher / reward-point redemption
break Invalid input / guest attempts member-only benefits
  S --> C: Validation / membership error
  C --> UI: 400 / 403 + message
  UI --> U: Show error; no order created
end
S -> R: BeginSerializableTransactionAsync()\nFind order by checkout key and owner
R -> DB: BEGIN TRAN; SELECT Orders by checkout key
DB --> R: Existing order or null
R --> S: Lookup result
alt Same requestId, owner and payload already processed
  S -> R: End read transaction; release locks
  R -> DB: COMMIT
  S --> C: Existing order; do not repeat stock / points changes
else Existing key has different owner / payload
  S -> R: RollbackAsync()
  R -> DB: ROLLBACK
  S --> C: 403 / 409; reject checkout-key reuse
else New request
  S -> R: Read products and promotions\nLock member points / voucher records if applicable
  R -> DB: SELECT Products, Promotions, Customers, CustomerVouchers
  DB --> R: Current prices, benefits and balances
  R --> S: Checkout data
  S -> S: Recalculate total on server\nValidate benefits, point balance and customer-approved total
  alt Inactive product / invalid benefit / insufficient points / total changed
    S -> R: RollbackAsync()
    R -> DB: ROLLBACK
    S --> C: Business error; request cart review
  else Valid checkout
    S -> R: Create pending order and details\nReserve voucher; deduct redeemed points if applicable
    R -> DB: INSERT Orders, OrderDetails;\nUPDATE CustomerVouchers, Customers if applicable
    loop Each cart line; stop at first stock failure
      S -> R: TryReduceStockAsync(productId, qty)\nRecord inventory adjustment on success
      R -> DB: UPDATE Products SET stock = stock - qty\nWHERE id = @id AND stock >= @qty
      DB --> R: Affected-row count
      R --> S: Success / insufficient stock
    end
    alt Any stock reduction fails / persistence error
      S -> R: RollbackAsync()
      R -> DB: ROLLBACK order, stock, points and voucher changes
      S --> C: Stock conflict / persistence error
    else All changes succeed
      S -> R: SaveChangesAsync(); CommitAsync()
      R -> DB: Persist inventory history; COMMIT
      S -> S: Invalidate relevant caches\nNotify admin web: NewOrderPlaced
      opt Payment method is MoMo
        ref over S,DB: UC04: create payment link after COMMIT\nLink failure keeps the existing order available for retry
      end
      S --> C: CheckoutDTO(orderId, status, paymentUrl if available)
    end
  end
end
C --> UI: Existing order / new order / corresponding error
UI --> U: Show order number or error\nOpen MoMo when a payment link is available
note over S,DB: Order, stock, points and voucher updates are atomic.\nEnforce a unique checkout key; reject reuse with a different payload.
`],
['UC04', 'Pay with MoMo', people('Customer', 'Customer App / POS', 'PaymentController', 'PaymentService', 'PaymentRepository') + 'participant "MoMo Gateway\\n(or simulator)" as M\n', String.raw`
ref over UI,S: UC03 / UC06: order committed and awaiting payment\nThe checkout caller requests a payment link for orderId
UI -> C: Request / retry MoMo payment link
C -> S: CreatePaymentAsync(orderId, caller)
S -> R: Read order and payments\nCheck caller access, payment method and payable amount
R -> DB: SELECT Orders, Payments
DB --> R: Order + payment records
R --> S: Payment context
break Order cancelled / already fully paid / payment not allowed
  S --> C: Reject payment-link creation
  C --> UI: Business error
end
S -> R: Create pending payment with unique transaction reference
R -> DB: INSERT Payments; persist payment attempt
S -> M: Create payment (transactionRef, amount, signature)
alt Link creation fails / request times out
  M --> S: Error / no confirmed response
  S -> S: Record error; keep order unpaid\nReconcile uncertain attempts before creating another payment
  S --> C: Link unavailable; allow status check / safe retry
  C --> UI: Show payment-link error
else Payment link created
  M --> S: payUrl
  S --> C: PaymentDTO(payUrl)
  C --> UI: 200 + payUrl
  UI -> M: Open payment URL
  U -> M: Confirm / cancel payment
end
== Independent asynchronous payment notification ==
M -> C: IPN(callback)
C -> S: HandleMomoCallbackAsync(callback)
S -> S: Verify callback signature and partner identity
break Invalid signature / partner
  S --> C: Reject callback
  C --> M: Error response; do not change order
end
S -> R: Begin transaction; lock payment and order\nLoad by transaction reference
R -> DB: BEGIN TRAN; SELECT Payments, Orders with update locks
DB --> R: Payment and order, or not found
R --> S: Current payment context
alt Not found / wrong reference / amount mismatch
  S -> R: RollbackAsync()
  R -> DB: ROLLBACK
  S --> C: Reject callback
else Duplicate notification of an already applied outcome
  S -> R: End transaction without repeating side effects
  R -> DB: COMMIT
  S --> C: Outcome already recorded
else New successful charge for a cancelled / fully paid order
  S -> R: Mark payment as refund-required; log event; commit
  R -> DB: UPDATE Payments; INSERT audit log; COMMIT
  S -> S: Notify admin to handle refund
  S --> C: Recorded for refund handling
else Verified failure / cancellation
  S -> R: Mark payment failed; keep order awaiting payment
  R -> DB: UPDATE Payments; COMMIT
  S --> C: Failure recorded
else Successful payment for an eligible order
  S -> S: Payment = completed; order paymentStatus = paid
  alt Online order
    S -> S: Preserve fulfillment status\nPending order still requires staff acceptance (UC07)
  else POS order
    S -> S: Complete order; award points; mark voucher used
  end
  S -> R: Save payment, order and applicable benefits\nSynchronize invoice; write audit log; commit
  R -> DB: UPDATE / INSERT related records; COMMIT
  S -> S: Invalidate caches; notify OrderStatusChanged
  S --> C: Callback handled
end
C --> M: Response matching callback processing result
== Check payment status ==
loop While payment is pending and payment screen is active
  UI -> C: GET payment-status (authorized order access)
  C -> S: GetPaymentStatusAsync(orderId)
  S -> R: Read current payment status
  R -> DB: SELECT order and payment status
  DB --> R: Current status
  R --> S: Current status
  S --> C: PaymentStatusDTO
  C --> UI: Payment status
end
UI --> U: Show Paid / Failed / Pending as returned by server
note over S,M: A browser redirect never proves payment success.\nOnly a verified server-side payment result changes paid status.
`],
['UC05', 'Claim a Voucher', people('Member', 'Customer App', 'StorefrontController', 'VoucherWalletService', 'VoucherRepository'), String.raw`
U -> UI: Save a public voucher / enter a voucher code
UI -> C: POST /api/storefront/vouchers/claim + token
C -> C: Authenticate member; check code-entry rate limit
break Unauthenticated / temporarily rate-limited
  C --> UI: 401 / 429 + message
  UI --> U: Request sign-in / retry later
end
C -> S: ClaimAsync(customerId, promotionId, code)
S -> R: BeginSerializableTransactionAsync(); lock promotion
R -> DB: BEGIN TRAN; lock voucher issuance record
S -> R: Read customer, promotion and previous claim
R -> DB: SELECT Customers, Promotions, CustomerVouchers
DB --> R: Validation data
R --> S: Customer, promotion, existing claim
S -> S: Validate active customer, code, claim window,\nremaining capacity and no previous claim
alt Invalid / already claimed / capacity exhausted / expired
  S -> R: RollbackAsync(); release locks
  R -> DB: ROLLBACK
  S --> C: 404 / 409 / account error + reason
  C --> UI: Error message
else Valid claim
  S -> R: Add CustomerVoucher; increment ClaimedCount
  R -> DB: INSERT CustomerVouchers;\nUPDATE Promotions SET ClaimedCount = ClaimedCount + 1
  S -> R: SaveChangesAsync(); CommitAsync()
  R -> DB: COMMIT; release locks
  S -> S: Invalidate voucher / promotion caches
  S --> C: VoucherDTO
  C --> UI: 200 + voucher
  UI --> U: Voucher saved to wallet
end
note over R,DB: Unique constraint: (customerId, promotionId).\nCapacity check and claim increment share one transaction.
`],
['UC06', 'POS Checkout', people('Authorized Staff', 'POS Page', 'OrdersController', 'PosCheckoutService', 'PosCheckoutRepository'), String.raw`
U -> UI: Select products, quantities, customer and benefits\nChoose Cash / MoMo; click Pay
UI -> UI: Create and persist requestId + payload\nReuse both for a retry of the same checkout
UI -> C: POST /api/orders/checkout
C -> C: Authenticate staff; authorize checkout
C -> S: CheckoutAsync(request, staffId)
S -> R: BeginSerializableTransactionAsync()\nFind order by checkout key and owner
R -> DB: BEGIN TRAN; SELECT Orders by checkout key
DB --> R: Existing order or null
R --> S: Lookup result
alt Same requestId, owner and payload already processed
  S -> R: End read transaction
  R -> DB: COMMIT
  S --> C: Existing order; do not repeat checkout
else Existing key has different owner / payload
  S -> R: RollbackAsync()
  R -> DB: ROLLBACK
  S --> C: 403 / 409; reject checkout-key reuse
else New request
  S -> R: Read products / benefits; lock member balances if applicable
  R -> DB: SELECT Products, Promotions, Customers, CustomerVouchers
  DB --> R: Current prices, stock, benefits and balances
  R --> S: Checkout data
  S -> S: Validate input; recalculate server total\nValidate points, benefits and staff-approved total
  opt Cash payment
    S -> S: Validate cashReceived >= total
  end
  alt Invalid data / price changed / insufficient points / insufficient cash
    S -> R: RollbackAsync()
    R -> DB: ROLLBACK
    S --> C: Business error + reason / updated total
  else Valid checkout
    S -> R: Create order and details\nReserve voucher; deduct redeemed points
    R -> DB: INSERT Orders, OrderDetails; UPDATE member benefits
    loop Each cart line; stop at first stock failure
      S -> R: Conditionally reduce stock; record inventory adjustment
      R -> DB: UPDATE stock WHERE stock >= qty;\nINSERT InventoryAdjustments on success
      DB --> R: Update result
      R --> S: Success / insufficient stock
    end
    alt Insufficient stock / persistence error
      S -> R: RollbackAsync()
      R -> DB: ROLLBACK all checkout changes
      S --> C: Stock conflict / persistence error
    else All stock reductions succeed
      alt Cash payment
        S -> S: Complete order; mark paid\nAward points; mark voucher used
        S -> R: Record cash payment; create invoice; write audit log
      else MoMo payment
        S -> S: Keep order awaiting payment\nDo not award points or display Paid yet
        S -> R: Write order-created audit log
      end
      S -> R: SaveChangesAsync(); CommitAsync()
      R -> DB: Persist changes; COMMIT
      S -> S: Invalidate relevant caches
      opt MoMo payment
        ref over S,DB: UC04: create payment link after COMMIT\nVerified callback completes POS order exactly once
      end
      S --> C: PosCheckoutResponse
    end
  end
end
C --> UI: Checkout result / error
alt Cash checkout completed
  UI --> U: Invoice and change due; allow printing
else MoMo payment pending
  UI --> U: Payment URL / QR; wait for UC04 result
else Checkout failed
  UI --> U: Show reason; keep cart for review
end
`],
['UC07', 'Process an Online Order', people('Authorized Staff', 'POS / Orders Page', 'OrdersController', 'OrderService', 'OrderRepository'), String.raw`
U -> UI: Open online order; choose Accept / Reject
UI -> C: POST accept / reject action (orderId, reason)
C -> S: Authorize staff; handle order action
S -> R: Begin transaction; lock order; read lifecycle data
R -> DB: BEGIN TRAN; SELECT Orders with update lock
DB --> R: Order, payment and reserved benefits
R --> S: Current order context
alt Order not found / fulfillment status is not pending
  S -> R: RollbackAsync()
  R -> DB: ROLLBACK
  S --> C: 404 / 409; no order changes
else Reject pending order with a reason
  S -> R: Cancel order; restore stock and redeemed points\nRelease voucher; record inventory history and rejection reason
  opt Order was already paid
    S -> R: Record refund-required state
  end
  S -> R: SaveChangesAsync(); CommitAsync()
  R -> DB: Persist cancellation and compensation; COMMIT
  S -> S: Invalidate caches; notify status / stock changes\nNotify admin if refund handling is required
  S --> C: Cancelled order
else Accept pending order
  S -> R: Set processing; assign staff; write audit log
  R -> DB: UPDATE Orders; INSERT audit log; COMMIT
  S -> S: Notify OrderStatusChanged
  S --> C: Processing order
end
C --> UI: Result / error
UI --> U: Refresh order display
== Deliver and complete: separate request, new transaction ==
opt Processing order has been delivered
  U -> UI: Click Delivered / Complete
  UI -> C: POST /api/orders/{id}/deliver
  C -> S: DeliverOnlineOrderAsync(orderId, staffId)
  S -> R: Begin transaction; lock and reload order
  R -> DB: BEGIN TRAN; SELECT Orders, Payments with update lock
  DB --> R: Latest order and payment status
  R --> S: Order context
  alt Order status is not processing
    S -> R: RollbackAsync()
    R -> DB: ROLLBACK
    S --> C: 409; do not repeat completion / points award
  else MoMo / bank transfer is not paid
    S -> R: RollbackAsync()
    R -> DB: ROLLBACK
    S --> C: Payment confirmation is required
  else COD or prepaid order already paid
    opt COD
      S -> R: Record cash collected on delivery
    end
    S -> R: Complete order; award points; mark voucher used\nSynchronize invoice; write audit log; commit
    R -> DB: UPDATE Orders, Customers, CustomerVouchers;\nINSERT applicable payment, invoice and log; COMMIT
    S -> S: Invalidate caches; notify order status
    S --> C: Completed order
  end
  C --> UI: Result / error
  UI --> U: Display returned status
end
note over UI,S: Bank-transfer receipt is a separate authorized action\nafter staff verifies the incoming bank transfer.\nMoMo payment does not replace online-order acceptance.
`],
['UC08', 'Create a Product', people('Authorized Admin / Staff', 'Product Page', 'ProductsController', 'ProductService', 'ProductRepository') + 'participant "Image Storage" as F\n', String.raw`
U -> UI: Enter product, SKU, price, initial stock and image\nClick Save
UI -> C: POST /api/products (productDto, image)
C -> C: Authenticate; authorize product creation
C -> S: CreateProductAsync(product, image, userId)
S -> S: Validate name, price > 0, SKU format, stock >= 0 and image
S -> R: Check SKU, category, unit and supplier references
R -> DB: SELECT references and existing SKU
DB --> R: Validation data
R --> S: Validation result
alt Invalid product data
  S --> C: Field-level validation errors
  C --> UI: 400 + errors
  UI --> U: Show errors below affected inputs
else Valid product data
  opt Image supplied
    S -> F: Store validated image
    F --> S: imagePath / storage error
  end
  alt Image storage fails
    S --> C: Reject creation; return image error
    C --> UI: Image storage error
  else Image stored / no image supplied
    S -> R: CreateAsync(product with imagePath, userId)
    R -> DB: INSERT Products\nEnforce unique SKU constraint
    alt Concurrent duplicate SKU / persistence error
      DB --> R: Insert failed
      R --> S: Persistence error
      opt A new image was stored
        S -> F: Remove unreferenced uploaded image
      end
      S --> C: SKU conflict / persistence error
      C --> UI: 409 / corresponding error
    else Product saved
      DB --> R: Created product
      R --> S: Product
      S -> S: Invalidate product catalog cache
      S --> C: ProductDTO
      C --> UI: 201 Created + ProductDTO
      UI --> U: Show success; reload product list
    end
  end
end
`],
['UC09', 'Receive Goods from a Supplier', people('Authorized Staff / Admin', 'Purchase Order Page', 'PurchaseOrdersController', 'PurchaseOrderService', 'PurchaseOrderRepository'), String.raw`
U -> UI: Select supplier, products, quantities and costs; Save
UI -> C: POST /api/purchase-orders
C -> S: CreateAsync(request)
S -> R: Validate supplier and active products
R -> DB: SELECT Suppliers, Products
DB --> R: Reference data
R --> S: Validation data
S -> S: Validate positive quantities and valid unit costs
alt Invalid purchase-order data
  S --> C: Validation error
  C --> UI: 400 + reason
else Valid data
  S -> R: Create order and details with status = pending
  R -> DB: INSERT PurchaseOrders, PurchaseOrderDetails
  R --> S: Saved purchase order
  S --> C: PurchaseOrderDTO
  C --> UI: 201 + pending order; stock unchanged
end
== Goods arrive, or purchase order is cancelled ==
U -> UI: Open purchase order; choose Complete / Cancel
UI -> C: POST /api/purchase-orders/{id}/complete or cancel
C -> S: CompleteAsync(id) / CancelAsync(id)
S -> R: BeginSerializableTransactionAsync(); lock purchase order
R -> DB: BEGIN TRAN; SELECT order and details with update lock
DB --> R: Purchase order or null
R --> S: Current purchase order
alt Not found / status is not pending
  S -> R: RollbackAsync()
  R -> DB: ROLLBACK
  S --> C: 404 / 409; do not add stock twice
else Cancel pending purchase order
  S -> R: Set cancelled; write audit log; commit
  R -> DB: UPDATE PurchaseOrders; INSERT audit log; COMMIT
  S --> C: Cancelled purchase order; stock unchanged
else Complete pending purchase order
  S -> R: Read and lock all referenced products
  R -> DB: SELECT Products with update locks
  DB --> R: Product records
  R --> S: Current products
  alt A referenced product no longer exists
    S -> R: RollbackAsync()
    R -> DB: ROLLBACK
    S --> C: Missing-product error
  else All products exist
    loop Each purchase-order detail
      S -> R: Increase stock; add inventory adjustment\nReason: goods receipt + purchase-order number
      R -> DB: UPDATE stock = stock + qty;\nINSERT InventoryAdjustments
    end
    S -> S: Set purchaseOrder.Status = completed\nRecord completion time and responsible staff
    S -> R: Save purchase order and audit log; commit
    R -> DB: UPDATE PurchaseOrders; INSERT audit log; COMMIT
    S -> S: Invalidate product / report caches\nNotify StockUpdated
    S --> C: Completed purchase order
  end
end
C --> UI: Result / error
UI --> U: Display corresponding purchase-order status
`],
['UC10', 'View and Export Reports', people('Authorized Admin', 'Report Page', 'ReportsController', 'InvoiceStatisticsService', 'ReportRepository'), String.raw`
U -> UI: Select date range and month / quarter / year; View
UI -> C: GET /api/reports/invoice-statistics (filters)
C -> S: GetAsync(from, to, period)
S -> S: Validate dates and grouping; maximum span: 21 years
break Invalid date range / grouping
  S --> C: Validation error
  C --> UI: 400 + reason
  UI --> U: Request corrected filters
end
S -> S: Check report snapshot cache (TTL: 10 minutes)
alt Cache hit, not expired
  S -> S: Use current snapshot
else Cache miss / expired / invalidated
  S -> R: GetReportDataAsync()
  R -> DB: SELECT paid invoices, completed purchase orders,\nrelated products and employees
  DB --> R: Report source data
  R --> S: ReportData
  S -> S: Create new snapshotId; cache snapshot for 10 minutes
end
S -> S: Filter by Vietnam time; calculate income, expenses and balance\nBuild pivot tables with row / column totals
S --> C: ReportDTO + snapshotId
C --> UI: 200 + report
UI --> U: Display tables, charts and applied filters
opt Export Excel
  U -> UI: Click Export Excel
  UI -> C: GET report as xlsx\nSame filters + displayed snapshotId
  C -> S: ExportAsync(filters, snapshotId)
  S -> S: Verify snapshot is still valid and matches the version
  alt Snapshot expired / underlying data changed
    S --> C: SnapshotConflict
    C --> UI: 409: Data changed; reload the report before exporting
    UI --> U: Request report refresh
  else Snapshot is valid
    S -> S: Build from the same snapshot and filters\nGenerate Excel workbook
    S --> C: .xlsx file
    C --> UI: Excel download response
    UI --> U: Download invoice-statistics.xlsx
  end
end
opt Print / Save PDF
  U -> UI: Click Print / Save PDF
  UI -> UI: Open print view using the displayed report
  UI --> U: Print / save PDF
end
note over S,DB: Sales / goods receipts invalidate relevant report snapshots.\nProduct cache TTL is 15 minutes; report cache TTL is 10 minutes.
`],
['UC11', 'Manage Role Permissions', people('Authorized Admin', 'Role Page', 'RolesController', 'RoleService', 'RoleRepository'), String.raw`
U -> UI: Select a role
UI -> C: GET all permissions and role permissions
C -> S: GetRolePermissionsAsync(roleId)
S -> R: Read role and permissions
R -> DB: SELECT Roles, Permissions, RolePermissions
DB --> R: Role and permission data
R --> S: Role permission data
S --> C: RolePermissionsDTO
C --> UI: Current permissions
UI --> U: Display preselected permission checkboxes
U -> UI: Grant / revoke permissions; click Save
UI -> C: PUT /api/roles/{id} (permission IDs)
C -> C: Authenticate and authorize permission management
C -> S: UpdateAsync(id, request, caller)
S -> R: Begin transaction; lock role; read valid permissions
R -> DB: BEGIN TRAN; SELECT Roles, Permissions with update lock
DB --> R: Current role and valid permission IDs
R --> S: Validation context
S -> S: Validate role and permission IDs\nProtect customer role, system role codes and required admin rights\nApply caller grant / self-edit restrictions where applicable
alt Role missing / rule violated
  S -> R: RollbackAsync()
  R -> DB: ROLLBACK
  S --> C: 404 / 403 / 409 + reason
  C --> UI: Error; original permissions preserved
else Valid change
  S -> R: ReplacePermissionsAsync(role, permissions)
  R -> DB: DELETE old RolePermissions; INSERT new RolePermissions\nWithin the same transaction
  S -> R: SaveChangesAsync(); CommitAsync()
  R -> DB: COMMIT
  S -> S: Update / invalidate related role caches
  S --> C: RoleDTO
  C --> UI: 200 + updated role
  UI --> U: Permissions updated successfully
end
== Next request from an account assigned to the role ==
UI -> C: Send business request with JWT
C -> R: Authorization layer reads current role permissions via DAO
R -> DB: SELECT current RolePermissions
DB --> R: Current permission set
R --> C: Granted permissions
C -> C: Allow / deny operation using updated permissions
note over S,DB: Permission replacement is atomic.\nAuthorization reads current permissions rather than stale JWT grants.
`],
];
for (const [id, title, participants, body] of charts) {
  const text = header + `title ${id} - ${title}\n` + participants + body + '\n@enduml\n';
  if (/[^\x00-\x7f]/.test(text)) throw new Error(`${id}: non-English characters require review`);
  fs.writeFileSync(path.join(out, `${id}.puml`), text, 'utf8');
}
fs.writeFileSync(path.join(out, 'GHI-CHU.txt'), `BỘ SEQUENCE TIẾNG ANH VÀ ĐẶC TẢ TIẾNG VIỆT\n\nSơ đồ: toàn bộ nhãn bằng tiếng Anh. Bảng đặc tả trong bản Word giữ tiếng Việt và đã chỉnh cho khớp luồng.\n\nQuyết định thiết kế đã thống nhất:\n- Online: MoMo thành công cập nhật Đã thanh toán, không tự thay bước nhân viên xác nhận nhận đơn.\n- POS: MoMo thành công hoàn tất đơn, cộng điểm và chuyển voucher sang Đã dùng đúng một lần.\n- Cache sản phẩm: 15 phút; cache báo cáo: 10 phút.\n- Mọi truy cập CSDL qua DAO/Repository.\n- requestId chống tạo đơn trùng; các cập nhật kho, điểm, voucher và đơn phải cùng transaction.\n- Phân biệt callback trùng và khoản thu mới cần hoàn tiền.\n\nBản này là thiết kế sửa từ tài liệu, chưa xác nhận toàn bộ luồng đã được hiện thực trong mã nguồn. Một số thông điệp API được ghi theo nghiệp vụ thay vì tên endpoint cụ thể.\n`, 'utf8');
console.log(`Generated ${charts.length} English sequence diagrams in ${out}`);
