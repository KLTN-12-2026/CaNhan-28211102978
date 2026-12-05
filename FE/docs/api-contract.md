# Hợp đồng API TripLoom

> Kiểm kê từ 72 thao tác của API adapter. Django đã có 57/75 tổ hợp HTTP sau nhóm 5. Trong số này, hai thao tác sinh lịch và sinh bản xem trước có luồng xử lý phía BE và đang chờ nhà cung cấp AI thật ở nhóm 7. Còn 18 tổ hợp chưa triển khai. Xem bảng chi tiết bên dưới.

---

## 1. Quy ước chung cần thống nhất với Django

| Hạng mục | Quy chuẩn đề xuất | Ghi chú thống nhất với Backend |
|---|---|---|
| Base URL | `VITE_API_BASE_URL` (mặc định `/api/v1` hoặc `http://localhost:8000/api/v1`) | Cấu hình CORS (`CORS_ALLOW_CREDENTIALS = True`) nếu FE và BE khác origin. |
| Xác thực & Phiên | Django Session Cookie (`credentials: 'include'`) | FE không lưu secret hay token nhạy cảm vào `localStorage`; mọi quyền do máy chủ trả về qua `/auth/session`. |
| Bảo vệ CSRF | Cookie `csrftoken` + Header `X-CSRFToken` | FE tự đọc cookie CSRF và gắn vào mọi request `POST`/`PUT`/`PATCH`/`DELETE`. |
| Định dạng tiền tệ | Số nguyên VND (`number`, ví dụ `300000`) | Không dùng số thập phân hoặc chuỗi đã định dạng; `null` nghĩa là **Chưa có thông tin giá**, `0` nghĩa là **Miễn phí**. |
| Ngày & Giờ | Ngày lịch: `YYYY-MM-DD`; Mốc thời gian: ISO-8601 (`2027-01-16T09:42:00+07:00`) | Múi giờ chuẩn `Asia/Ho_Chi_Minh`. FE hiển thị `dd/MM/yyyy` và giờ 24h. |
| Quy tắc ID | Chuỗi mã nghiệp vụ ổn định (`USR001`, `DN001`, `SV001`, `LT001`, `BK001`, `TAI0001`, `NV001`, `RV001`, `EVT001`) | Nếu Django dùng UUID/integer PK, có thể map qua adapter hoặc trả kèm trường `code`. |
| Phân trang | Request: `?page=1&page_size=10`; Response: `{ items, total, page, pageSize, totalPages }` | Cần thống nhất casing (`camelCase` hay `snake_case`) giữa DRF serializer và FE adapter. |
| Chống tạo trùng | Header `Idempotency-Key` cho `POST /bookings` | Máy chủ trả lại cùng booking nếu cùng `Idempotency-Key` được gửi lặp. |
| Xung đột đồng thời | `expectedVersion` (địa điểm, dịch vụ, lịch trình) hoặc `expectedUpdatedAt` (nhân viên) | Máy chủ trả HTTP `409 Conflict` nếu dữ liệu đã đổi. |

### 1.1. Quy ước chuẩn hóa lỗi từ Backend

```json
{
  "code": "VALIDATION_ERROR",
  "message": "Thông báo tiếng Việt thân thiện cho người dùng cuối.",
  "field_errors": {
    "email": "Email đã tồn tại trên hệ thống."
  },
  "meta": {
    "resendAvailableAt": "2027-01-15T08:01:00+07:00"
  }
}
```

Các mã lỗi (`code`) FE đang xử lý thống nhất trong `src/api/errors.ts`:
`VALIDATION_ERROR`, `UNAUTHORIZED` (401), `FORBIDDEN` (403), `NOT_FOUND` (404), `CONFLICT` (409), `RATE_LIMITED` (429), `EXPIRED` (410), `INSUFFICIENT_CAPACITY`, `PRICE_CHANGED`, `ACCOUNT_LOCKED`, `ACCOUNT_NOT_ACTIVATED`, `OTP_INVALID`, `OTP_EXPIRED`, `OTP_USED`, `OTP_MAX_ATTEMPTS`, `AI_ERROR`, `EMAIL_DELIVERY_FAILED`, `SERVER_ERROR`.

### 1.2. Enum trạng thái nghiệp vụ

- **BookingStatus:** `PENDING_PAYMENT`, `CONFIRMED`, `CANCELLED`, `EXPIRED`
- **PaymentStatus:** `PENDING`, `PAID`, `FAILED`, `NEEDS_REVIEW`
- **PaymentEventStatus:** `RECEIVED`, `MATCHED`, `NEEDS_REVIEW`, `IGNORED`, `RESOLVED`
- **StaffAccountStatus:** `INVITED`, `ACTIVE`, `LOCKED`
- **ReviewStatus:** `PENDING`, `PUBLISHED`, `HIDDEN`
- **ActiveStatus (Catalog):** `ACTIVE`, `HIDDEN`
- **TravelPace:** `SLOW`, `MODERATE`, `FAST`
- **OtpPurpose:** `REGISTER`, `PASSWORD_RESET`, `STAFF_ACTIVATION`
- **StaffPermissionCode:** `STAFF_DESTINATION`, `STAFF_SERVICE`, `STAFF_BOOKING`, `STAFF_REVIEW`, `STAFF_PAYMENT_VIEW`

---

## 2. Các trường bắt buộc do Backend quyết định (FE tuyệt đối không tự tính làm nguồn tin cậy)

1. **Xác thực & phân quyền:** `role`, `staffStatus`, `permissions`, `authVersion`, và kiểm tra quyền sở hữu tài nguyên.
2. **OTP & giới hạn gửi:** `expiresAt` (2 phút), `resendAvailableAt` (60 giây), `burstLockedUntil` (5 phút sau lần 5), `sendsUsedInBurst`, `remainingAttempts`, vô hiệu mã cũ/hết lượt.
3. **Booking & thanh toán SePay:** `unitPriceSnapshotVnd`, `totalAmountVnd`, `paymentCode`, `expiresAt` (`createdAt + 15 phút`), `status`, `paymentStatus`, `canCustomerCancel`, `canStaffCancel`, kiểm tra sức chứa theo ngày, khớp webhook SePay.
4. **Lịch trình & AI:** `draftExpiresAt` (24 giờ), `version`, kết quả gợi ý AI, đánh dấu liên kết hội thoại khi xóa lịch trình.
5. **Nhật ký kiểm toán (Audit Log):** `timestamp`, `actorId`, `beforeSummary`, `afterSummary` (đã loại bỏ toàn bộ mật khẩu, OTP, token).

---

## 3. Hành vi theo service

### 3.1. `authService` & `profileService`

| Thao tác FE | Endpoint | Quyền | Mô tả ngắn |
|---|---|---|---|
| `getSession()` | `GET /auth/session` | Public | Trả `{ authenticated, user }` theo cookie phiên hiện tại. |
| `login(req)` | `POST /auth/login` | Public | Xác thực email + mật khẩu; từ chối `INVITED` / `LOCKED`. |
| `logout()` | `POST /auth/logout` | Auth | Hủy phiên hiện tại trên Django. |
| `register(req)` | `POST /auth/register` | Public | Kiểm tra dữ liệu, gửi OTP `REGISTER`; chưa tạo user chính thức. |
| `verifyRegister(req)` | `POST /auth/register/verify` | Public | Xác thực mã 6 số, tạo tài khoản `MEMBER`. |
| `requestPasswordReset(req)` | `POST /auth/password-reset/request` | Public | Luôn trả thông báo chung không tiết lộ email tồn tại. |
| `resetPassword(req)` | `POST /auth/password-reset/confirm` | Public | Đổi mật khẩu, thu hồi mọi phiên cũ; không tự đăng nhập/mở khóa nhân viên. |
| `changePassword(req)` | `POST /auth/change-password` | Auth | Đổi mật khẩu trực tiếp cho tài khoản đang đăng nhập sau khi xác minh mật khẩu hiện tại. |
| `activateStaff(req)` | `POST /auth/staff/activate` | Public | (Nhóm 2) Kích hoạt nhân viên `INVITED` → `ACTIVE` bằng mã `STAFF_ACTIVATION`. |
| `resendOtp(req)` | `POST /auth/otp/resend` | Public | Gửi lại OTP theo hạn mức chung 60s / 5 lần / 5 phút. |
| `getOtpState(email, purpose)` | `GET /auth/otp/state` | Public | Đọc mốc thời hạn còn lại từ máy chủ (refresh không reset đồng hồ). |
| `getProfile()` / `updateProfile(req)` | `GET/PUT /profile` | Auth | Đọc và cập nhật hồ sơ + sở thích (email chỉ đọc). |

### 3.2. `destinationsService`, `servicesService`, `adminCatalogService`

| Thao tác FE | Endpoint | Quyền | Mô tả ngắn |
|---|---|---|---|
| `listCategories(params)` | `GET /categories` | Public / Admin | Danh mục công khai (`include_hidden=true` cho quản trị). |
| `upsertCategory(id, req)` | `POST /admin/categories` · `PUT /admin/categories/{id}` | Admin | Thêm/sửa/ẩn danh mục (tên duy nhất, không xóa cứng). |
| `listDestinations(params)` | `GET /destinations` | Public / Staff | Tìm kiếm, lọc khu vực/danh mục, phân trang. |
| `getDestinationDetail(id)` | `GET /destinations/{id}` | Public / Staff | Chi tiết địa điểm, dịch vụ liên quan, đánh giá đã công khai, thống kê và trạng thái yêu thích của phiên hiện tại. |
| `upsertDestination` / `toggleDestinationStatus` | `POST/PUT /admin/destinations...` · `PATCH .../status` | Admin / `STAFF_DESTINATION` | Tạo/sửa có kiểm tra `expectedVersion`, ẩn/kích hoạt. |
| `listServices` / `getServiceDetail` | `GET /services` · `GET /services/{id}` | Public / Staff | Thông tin dịch vụ và trạng thái còn nhận đặt. |
| `checkServiceAvailability` | `GET /services/{id}/availability?service_date=` | Public | Trả sức chứa tối đa/ngày, số khách đã giữ, chỗ còn lại tham khảo. |
| `upsertService` / `toggleServiceStatus` | `POST/PUT /admin/services...` · `PATCH .../status` | Admin / `STAFF_SERVICE` | Cập nhật giá VND và sức chứa/ngày. Đơn hàng thuộc nhóm 6. |
| `getDashboard()` | `GET /admin/dashboard` *(ĐỀ XUẤT)* | Admin / Staff | Số liệu và hàng đợi việc cần làm lọc theo đúng quyền tài khoản. |

Chi tiết quyền đọc, quy tắc liên kết, phân trang, giá và công thức sức chứa nằm trong [bàn giao nhóm 3](../../BE/docs/nhom-3.md). Các thay đổi địa điểm và dịch vụ từ FE gửi phiên bản đã đọc. Trong danh sách, `galleryUrls` là trường tùy chọn. GET chi tiết trả bộ ảnh đầy đủ.

### 3.3. `tripPlanningService`, `itinerariesService`, `chatService`

| Thao tác FE | Endpoint | Quyền | Mô tả ngắn |
|---|---|---|---|
| `createTripRequest(input)` | `POST /trip-requests` | Auth | Kiểm tra ngày/số ngày/số khách/ngân sách, trả `TripDraftRequest`. |
| `getRecommendations(id)` | `GET /trip-requests/{id}/recommendations` | Auth | Xếp hạng địa điểm nội bộ kèm lý do phù hợp. |
| `generateDraftItinerary(id, picks)` | `POST /trip-requests/{id}/generate-draft` | Auth | BE xác thực đầu ra và tạo nháp 24 giờ khi có provider. Hiện trả 503 AI_ERROR nếu yêu cầu hợp lệ cần gọi AI. |
| `getItinerary(id)` / `listMyItineraries` | `GET /itineraries/{id}` · `GET /itineraries` | Auth (Owner) | Xem bản nháp/đã lưu và lịch sử các lịch trình đã lưu. |
| `upsertActivity` / `reorderOrDeleteActivity` | `POST/PATCH /itineraries/{id}/activities...` | Auth (Owner) | Sửa thủ công U06, kiểm tra chồng giờ & `expectedVersion`. |
| `previewRegenerateDay` / `applyRegeneratedDay` | `POST /itineraries/{id}/days/{day}/regenerate-preview` & `apply-preview` | Auth (Owner) | Preview cần provider. Apply dùng bản xem trước do BE lưu theo ngày và phiên bản. |
| `saveItinerary` / `cloneItinerary` / `deleteItinerary` | `POST .../save`, `POST .../clone`, `DELETE /itineraries/{id}` | Auth (Owner) | Lưu chính thức, sao chép dịch ngày, xóa không xóa booking/chat. |
| `listConversations` / `createConversation` / `sendMessage` / `retryMessage` | `GET/POST /chat/conversations...` *(đề xuất nhóm 7)* | Auth (Owner) | Quản lý hội thoại theo ngữ cảnh chuyến đi; retry không nhân đôi tin nhắn. |

### 3.4. `favoritesService`, `reviewsService`

| Thao tác FE | Endpoint | Quyền | Mô tả ngắn |
|---|---|---|---|
| `listFavorites` / `addFavorite` / `removeFavorite` | `GET /favorites` · `PUT/DELETE /favorites/{destId}` | Auth | Thao tác thêm/xóa tường minh (idempotent, không dùng toggle). |
| `upsertMyReview` / `listMyReviews` | `PUT/GET /reviews/mine` | Auth | 1 đánh giá/người/địa điểm; tạo mới hoặc sửa đều chuyển `PENDING`. |
| `listAdminReviews` / `moderateReview` | `GET /admin/reviews` · `POST /admin/reviews/{id}/moderate` | Admin / `STAFF_REVIEW` | Gửi `expectedUpdatedAt` của nội dung vừa đọc và lý do 5–500 ký tự, chọn `PUBLISHED`/`HIDDEN`; không sửa nội dung/sao người dùng. |

Chi tiết về phạm vi ngân sách, điểm công khai, thời hạn bản chỉnh sửa, phiên bản, provider và test thủ công nằm trong [bàn giao nhóm 4–5](../../BE/docs/nhom-4-5.md). Xóa lịch trình trả 204. `discard-draft` trên một bản đã lưu có chỉnh sửa yêu cầu phiên bản vừa đọc, trả lại bản chính thức. Bản chưa lưu giữ nháp hiện có như contract FE.

### 3.5. `bookingsService`, `paymentsService`

| Thao tác FE | Endpoint | Quyền | Mô tả ngắn |
|---|---|---|---|
| `createBooking(req)` | `POST /bookings` | Auth | Kèm `Idempotency-Key`; kiểm tra sức chứa & giá hiện hành (`PRICE_CHANGED`); đơn có phí giữ 15 phút, đơn giá 0 xác nhận ngay với payment NOT_REQUIRED. |
| `listMyBookings` / `getMyBookingDetail` / `cancelMyBooking` | `GET /bookings...` · `POST /bookings/{id}/cancel` | Auth (Owner) | Chỉ hủy được đơn `PENDING_PAYMENT` chưa có giao dịch cần đối soát. |
| `checkPaymentStatus(bookingId)` | `GET /payments/booking/{bookingId}/status` | Auth (Owner) | Đọc trạng thái mới nhất từ máy chủ (tự đồng bộ hết hạn 15 phút). |
| `listAdminBookings` / `getAdminBookingDetail` / `addAdminBookingNote` / `adminCancelBooking` | `GET/POST /admin/bookings...` | Admin / `STAFF_BOOKING` | Hỗ trợ vận hành booking, ghi chú và hủy đơn đủ điều kiện kèm lý do. |
| `listAdminPayments` / `listAdminPaymentEvents` / `getAdminPaymentEventDetail` | `GET /admin/payments` · `GET /admin/payment-events...` *(ĐỀ XUẤT)* | Admin / `STAFF_PAYMENT_VIEW` | Tra cứu payment & từng sự kiện SePay tách biệt (nhân viên chỉ đọc). |
| `reconcilePaymentEvent(eventId, req)` | `POST /admin/payment-events/{id}/reconcile` *(ĐỀ XUẤT)* | **Admin only** | Quyết định đối soát kèm lý do & nhật ký; chặn `STAFF_PAYMENT_VIEW` bằng `403`. |

Đơn mới trả 201, gửi lặp cùng nội dung trả 200 với cùng mã và hạn ban đầu, khác nội dung cùng khóa trả 409. Header và body phải có cùng khóa. Đơn miễn phí có `expiresAt=null`, payment `NOT_REQUIRED`. Khi chưa cấu hình nhận tiền, `transferInstructions=null`. Dữ liệu ghi chú và timeline nội bộ chỉ trả cho phiên hỗ trợ có quyền. Các quy tắc giữ chỗ và hướng dẫn kiểm thử nằm trong [bàn giao nhóm 6](../../BE/docs/nhom-6.md).

### 3.6. `staffService`

| Thao tác FE | Endpoint | Quyền | Mô tả ngắn |
|---|---|---|---|
| `listStaff` / `getStaffDetail` / `createStaff` / `updateStaff` | `GET/POST/PUT /admin/staff...` | **Admin only** | Mã nhân viên & email chỉ đọc sau khi tạo; gửi email tách biệt kết quả tạo tài khoản. |
| `updateStaffPermissions` | `PUT /admin/staff/{id}/permissions` | **Admin only** | Chỉ gán 5 nhóm quyền cho phép; tăng `auth_version` để thu hồi phiên cũ. |
| `lockOrUnlockStaff` | `POST /admin/staff/{id}/lock-state` | **Admin only** | Khóa (`LOCKED`) hoặc mở khóa (`ACTIVE` nếu đã kích hoạt, `INVITED` nếu chưa kích hoạt). |
| `resendStaffActivation` | `POST /admin/staff/{id}/resend-activation` | **Admin only** | Gửi lại mã kích hoạt cho nhân viên `INVITED` không tạo trùng tài khoản. |
| `listAuditLogs` | `GET /admin/audit-logs` | **Admin only** | Nhật ký chỉ đọc đã lọc bỏ mật khẩu/OTP/token. |

---

## 4. Hợp đồng nhóm 1

Mọi đường dẫn dùng tiền tố `/api/v1` và kết thúc ở tên tài nguyên, không có dấu gạch chéo cuối. JSON dùng camelCase. Router gọi GET auth/session cả với khách để lấy cookie CSRF. Request thay đổi dữ liệu gửi cookie phiên và header CSRF. Login xoay CSRF. Hồ sơ chỉ lấy từ phiên. ID tài khoản là chuỗi UUID. Các API nhóm 1 trả một đối tượng hoặc 204, chưa có danh sách phân trang hay bộ lọc.

Đăng nhập cổng quản trị bổ sung thuộc tính tùy chọn `backoffice: true`. Server kiểm tra vai trò trước khi cấp phiên. `otp/state` đọc query `email` và `purpose`; resend gửi hai trường này trong JSON. Ba mục đích khả dụng là REGISTER, PASSWORD_RESET và STAFF_ACTIVATION. Mục đích kích hoạt yêu cầu một lời mời INVITED hợp lệ.

GET/PUT hồ sơ, login, session, yêu cầu/gửi lại OTP, đổi/đặt lại mật khẩu thành công trả 200. Xác thực đăng ký trả 201; logout trả 204. Lỗi gồm 400 dữ liệu/mã sai/đã dùng/hết lượt, 401 sai thông tin đăng nhập hoặc thiếu phiên, 403 CSRF/quyền/trạng thái tài khoản, 409 email trùng hoặc chưa có yêu cầu đăng ký, 410 OTP hết hạn, 429 chờ gửi và 503 dịch vụ thư chưa sẵn sàng. 429 trả mốc BE trong meta. Hạn gửi dùng chung theo email cho cả ba mục đích. Đặt lại mật khẩu trả thông báo chung. Nếu điền lại biểu mẫu cho một đăng ký dở dang, trình duyệt đã gửi biểu mẫu mới phải xác thực để tránh áp dụng nhầm mật khẩu (409 khi có xung đột).

### 4.1. Nhân viên và nhật ký

Tám thao tác quản trị yêu cầu phiên Admin đang hoạt động. Kích hoạt công khai vẫn yêu cầu CSRF. Mã nhân viên do Admin nhập (3–30 chữ cái ASCII, số, dấu gạch ngang hoặc gạch dưới), BE chuẩn hóa thành chữ hoa. ID nhân viên là UUID của tài khoản. Tra cứu chi tiết nhận ID hoặc mã. Email và mã trùng trả 409.

POST /admin/staff trả 201 với `{staff, otpState}`. Khi tạo thành công nhưng thư chưa gửi được, hồ sơ giữ INVITED, `emailDeliveryStatus=FAILED` và `otpState=null`. Admin dùng POST resend-activation trên chính hồ sơ đó. Gửi lại thành công trả 200 với `{staff, otpState}`; lỗi SMTP trả 503, chờ hạn mức trả 429. Trang kích hoạt công khai dùng /auth/otp/state và /auth/otp/resend với STAFF_ACTIVATION. Xác minh qua /auth/staff/activate nhận email, code, password, confirmPassword và trả message. Nhân viên tự đăng nhập sau khi kích hoạt.

PUT hồ sơ nhận fullName, phone, notes. PUT permissions nhận permissions, reason. POST lock-state nhận action (LOCK hoặc UNLOCK), reason. Cả ba nhận thêm expectedUpdatedAt từ lần GET mới nhất và trả đối tượng StaffMember đã cập nhật. Thời điểm cũ trả 409. Lý do dài 5–500 ký tự sau khi bỏ khoảng trắng đầu/cuối. API trả 400 cho trường dư hoặc mã quyền ngoài danh sách. Email, staffCode, trạng thái xác thực và vai trò do BE bảo vệ.

Danh sách nhân viên nhận query, status, permission, page, page_size (mặc định 10). Nhật ký nhận query, target_id, target_type, from_date, to_date, page, page_size (mặc định 12). Các enum lọc nhận ALL. Khoảng ngày gồm hai đầu theo Asia/Ho_Chi_Minh. Kết quả từ mới đến cũ với items, total, page, pageSize, totalPages; kích thước trang 1–100. Hiện nhật ký có sự kiện STAFF, CATALOG và REVIEW, các loại tài nguyên khác sẽ có dữ liệu khi đến nhóm nghiệp vụ tương ứng.

Danh mục trả thêm `code` (mã ngắn để hiển thị) và `city` (tên thành phố). POST/PUT danh mục bắt buộc gửi `city`. GET /categories nhận bộ lọc `city`; khóa `id` trong các yêu cầu và liên kết cũ vẫn dùng được. Admin nhập tên thành phố ngay trong form danh mục. POST/PUT dùng lại tên đã có (không phân biệt hoa thường) hoặc tạo thành phố trong cùng giao dịch lưu danh mục. BE kiểm tra `region` của địa điểm khớp thành phố của danh mục. URL các màn hình quản trị bắt đầu bằng `/admin`.

## 5. Kiểm kê theo mã FE

FE mặc định dùng Django. Chỉ cấu hình `VITE_DATA_SOURCE=mock` mới chọn dữ liệu mô phỏng. Trang tổng quan thành viên (`/ca-nhan`) tải lịch trình và đơn dịch vụ độc lập. Khi API đơn dịch vụ chưa có, thành viên vẫn mở được lịch trình đã lưu và có thể thử tải lại riêng phần đơn.

Router đọc `GET /auth/session` trước khi xét quyền. Khi request lỗi mạng hoặc lỗi máy chủ, FE giữ URL và hiện nút Thử lại. Khi backend xác nhận là khách, trang cần đăng nhập mới điều hướng đến màn hình đăng nhập.

Mỗi dòng tương ứng một tổ hợp phương thức và đường dẫn trong `src/api/adapters/api-adapter.ts`. Cột dữ liệu dùng tên trường và kiểu trong `contracts/` và `DataSourceAdapter`. Nhóm 5 cung cấp nghiệp vụ lịch trình; phần gọi AI thật thuộc nhóm 7. SePay webhook thuộc nhóm 8 và đi từ SePay đến BE nên không xuất hiện trong adapter của FE.

| Chức năng | Thao tác FE | HTTP + đường dẫn | Quyền | Đầu vào → đầu ra | Triển khai / kiểm thử |
|---|---|---|---|---|---|
| Tài khoản | `getSession` | `GET /auth/session` | Công khai | `— → AuthSession` | N1 · đã test PostgreSQL |
| Tài khoản | `login` | `POST /auth/login` | Công khai · cổng quản trị kiểm tra vai trò | `req: LoginRequest → AuthSession` | N1 · đã test PostgreSQL |
| Tài khoản | `logout` | `POST /auth/logout` | Chủ sở hữu | `— → void` | N1 · đã test PostgreSQL |
| Tài khoản | `register` | `POST /auth/register` | Công khai | `req: RegisterRequest → OtpChallengeState` | N1 · đã test PostgreSQL |
| Tài khoản | `verifyRegister` | `POST /auth/register/verify` | Công khai | `req: VerifyRegisterRequest → { message: string; email: string }` | N1 · đã test PostgreSQL |
| Tài khoản | `requestPasswordReset` | `POST /auth/password-reset/request` | Công khai | `req: ForgotPasswordRequest → OtpChallengeState` | N1 · đã test PostgreSQL |
| Tài khoản | `resetPassword` | `POST /auth/password-reset/confirm` | Công khai | `req: ResetPasswordRequest → { message: string }` | N1 · đã test PostgreSQL |
| Tài khoản | `changePassword` | `POST /auth/change-password` | Chủ sở hữu | `req: ChangePasswordRequest → { message: string }` | N1 · đã test PostgreSQL |
| Tài khoản | `activateStaff` | `POST /auth/staff/activate` | Công khai | `req: ActivateStaffRequest → { message: string }` | N2 · đã test PostgreSQL |
| Tài khoản | `resendOtp` | `POST /auth/otp/resend` | Công khai | `req: ResendOtpRequest → OtpChallengeState` | N1 · đã test PostgreSQL |
| Tài khoản | `getOtpState` | `GET /auth/otp/state` | Công khai | `email: string, purpose: OtpPurpose → OtpChallengeState` | N1 · đã test PostgreSQL |
| Hồ sơ | `getProfile` | `GET /profile` | Chủ sở hữu | `— → UserProfile` | N1 · đã test PostgreSQL |
| Hồ sơ | `updateProfile` | `PUT /profile` | Chủ sở hữu | `req: UpdateProfileRequest → UserProfile` | N1 · đã test PostgreSQL |
| Thành phố | `listCities` | `GET /admin/cities` | Admin | Danh sách tên thành phố | PostgreSQL |
| Thành phố | `createCity` | `POST /admin/cities` | Admin | `{name} → {name}` | PostgreSQL |
| Danh mục / địa điểm / dịch vụ | `listCategories` | `GET /categories` | Công khai · dữ liệu ẩn theo quyền | `params?: { city?: string; query?: string; includeHidden?: boolean; page?: number; pageSize?: number } → PaginatedCategories` | N3 · PostgreSQL/API |
| Danh mục / địa điểm / dịch vụ | `upsertCategory` | `PUT /admin/categories/{id}` | Admin | `id: string \| null, req: UpsertCategoryRequest → Category` | N3 · PostgreSQL/API |
| Danh mục / địa điểm / dịch vụ | `upsertCategory` | `POST /admin/categories` | Admin | `id: string \| null, req: UpsertCategoryRequest → Category` | N3 · PostgreSQL/API |
| Danh mục / địa điểm / dịch vụ | `listDestinations` | `GET /destinations` | Công khai · dữ liệu ẩn theo quyền | `params?: DestinationFilterParams → PaginatedDestinations` | N3 · PostgreSQL/API |
| Danh mục / địa điểm / dịch vụ | `getDestinationDetail` | `GET /destinations/{id}` | Công khai · dữ liệu ẩn theo quyền | `id: string, options?: { includeHiddenForAdmin?: boolean } → DestinationDetailResponse` | N3 · PostgreSQL/API |
| Danh mục / địa điểm / dịch vụ | `upsertDestination` | `PUT /admin/destinations/{id}` | Admin / STAFF_DESTINATION | `id: string \| null, req: UpsertDestinationRequest → Destination` | N3 · PostgreSQL/API |
| Danh mục / địa điểm / dịch vụ | `upsertDestination` | `POST /admin/destinations` | Admin / STAFF_DESTINATION | `id: string \| null, req: UpsertDestinationRequest → Destination` | N3 · PostgreSQL/API |
| Danh mục / địa điểm / dịch vụ | `toggleDestinationStatus` | `PATCH /admin/destinations/{id}/status` | Admin / STAFF_DESTINATION | `id: string, status: ActiveStatus, expectedVersion?: number → Destination` | N3 · PostgreSQL/API |
| Danh mục / địa điểm / dịch vụ | `listServices` | `GET /services` | Công khai · dữ liệu ẩn theo quyền | `params?: ServiceFilterParams → PaginatedServices` | N3 · PostgreSQL/API |
| Danh mục / địa điểm / dịch vụ | `getServiceDetail` | `GET /services/{id}` | Công khai · dữ liệu ẩn theo quyền | `id: string, options?: { includeHiddenForAdmin?: boolean } → TravelService` | N3 · PostgreSQL/API |
| Danh mục / địa điểm / dịch vụ | `checkServiceAvailability` | `GET /services/{serviceId}/availability` | Chỉ dịch vụ công khai | `serviceId: string, serviceDate: string → ServiceAvailability` | N3 · PostgreSQL/API |
| Danh mục / địa điểm / dịch vụ | `upsertService` | `PUT /admin/services/{id}` | Admin / STAFF_SERVICE | `id: string \| null, req: UpsertServiceRequest → TravelService` | N3 · PostgreSQL/API |
| Danh mục / địa điểm / dịch vụ | `upsertService` | `POST /admin/services` | Admin / STAFF_SERVICE | `id: string \| null, req: UpsertServiceRequest → TravelService` | N3 · PostgreSQL/API |
| Danh mục / địa điểm / dịch vụ | `toggleServiceStatus` | `PATCH /admin/services/{id}/status` | Admin / STAFF_SERVICE | `id: string, status: ActiveStatus, expectedVersion?: number → TravelService` | N3 · PostgreSQL/API |
| Yêu thích / đánh giá | `listFavorites` | `GET /favorites` | Chủ sở hữu | `— → Destination[]` | N4 · PostgreSQL/API |
| Yêu thích / đánh giá | `addFavorite` | `PUT /favorites/{destinationId}` | Chủ sở hữu | `destinationId: string → { isFavorite: true }` | N4 · PostgreSQL/API |
| Yêu thích / đánh giá | `removeFavorite` | `DELETE /favorites/{destinationId}` | Chủ sở hữu | `destinationId: string → { isFavorite: false }` | N4 · PostgreSQL/API |
| Yêu thích / đánh giá | `upsertMyReview` | `PUT /reviews/mine` | Chủ sở hữu | `req: UpsertReviewRequest → Review` | N4 · PostgreSQL/API |
| Yêu thích / đánh giá | `listMyReviews` | `GET /reviews/mine` | Chủ sở hữu | `— → Review[]` | N4 · PostgreSQL/API |
| Yêu thích / đánh giá | `listAdminReviews` | `GET /admin/reviews` | Admin / STAFF_REVIEW | `params?: ReviewFilterParams → PaginatedReviews` | N4 · PostgreSQL/API |
| Yêu thích / đánh giá | `moderateReview` | `POST /admin/reviews/{reviewId}/moderate` | Admin / STAFF_REVIEW | `reviewId: string, req: ModerateReviewRequest → Review` | N4 · PostgreSQL/API |
| Lịch trình / nhu cầu | `createTripRequest` | `POST /trip-requests` | Chủ sở hữu | `input: TripRequestInput → TripDraftRequest` | N5 · PostgreSQL/API |
| Lịch trình / nhu cầu | `getRecommendations` | `GET /trip-requests/{draftRequestId}/recommendations` | Chủ sở hữu | `draftRequestId: string → RecommendationsResponse` | N5 · PostgreSQL/API |
| Lịch trình / nhu cầu | `generateDraftItinerary` | `POST /trip-requests/{draftRequestId}/generate-draft` | Chủ sở hữu | `draftRequestId: string, selectedDestinationIds?: string[] → Itinerary` | N5 · BE + test provider; AI thật chờ N7 |
| Lịch trình / nhu cầu | `getItinerary` | `GET /itineraries/{id}` | Chủ sở hữu | `id: string → Itinerary` | N5 · PostgreSQL/API |
| Lịch trình / nhu cầu | `listMyItineraries` | `GET /itineraries` | Chủ sở hữu | `params?: ItineraryListParams → PaginatedItineraries` | N5 · PostgreSQL/API |
| Lịch trình / nhu cầu | `upsertItineraryActivity` | `POST /itineraries/{itineraryId}/activities` | Chủ sở hữu | `itineraryId: string, input: UpsertActivityInput, expectedVersion: number → Itinerary` | N5 · PostgreSQL/API |
| Lịch trình / nhu cầu | `reorderOrDeleteActivity` | `PATCH /itineraries/{itineraryId}/activities/{activityId}` | Chủ sở hữu | `itineraryId: string, dayNumber: number, activityId: string, action: 'MOVE_UP' \| 'MOVE_DOWN' \| 'DELETE', expectedVersion: number → Itinerary` | N5 · PostgreSQL/API |
| Lịch trình / nhu cầu | `previewRegenerateDay` | `POST /itineraries/{itineraryId}/days/{dayNumber}/regenerate-preview` | Chủ sở hữu | `itineraryId: string, dayNumber: number, prompt: string, expectedVersion?: number → RegenerateDayPreview` | N5 · BE + test provider; AI thật chờ N7 |
| Lịch trình / nhu cầu | `applyRegeneratedDay` | `POST /itineraries/{itineraryId}/days/{dayNumber}/apply-preview` | Chủ sở hữu | `itineraryId: string, dayNumber: number, activities: ItineraryActivity[], expectedVersion: number → Itinerary` | N5 · PostgreSQL/API |
| Lịch trình / nhu cầu | `saveItinerary` | `POST /itineraries/{itineraryId}/save` | Chủ sở hữu | `itineraryId: string, expectedVersion: number, title?: string → Itinerary` | N5 · PostgreSQL/API |
| Lịch trình / nhu cầu | `discardItineraryChanges` | `POST /itineraries/{itineraryId}/discard-draft` | Chủ sở hữu | `itineraryId: string, expectedVersion: number → Itinerary` | N5 · PostgreSQL/API |
| Lịch trình / nhu cầu | `cloneItinerary` | `POST /itineraries/{itineraryId}/clone` | Chủ sở hữu | `itineraryId: string, req: CloneItineraryRequest → Itinerary` | N5 · PostgreSQL/API |
| Lịch trình / nhu cầu | `deleteItinerary` | `DELETE /itineraries/{itineraryId}` | Chủ sở hữu | `itineraryId: string, expectedVersion: number → void` | N5 · PostgreSQL/API |
| Chat | `listConversations` | `GET /chat/conversations` | Chủ sở hữu | `— → ChatConversation[]` | N7 · chờ BE/test |
| Chat | `createConversation` | `POST /chat/conversations` | Chủ sở hữu | `itineraryId?: string \| null → ChatConversation` | N7 · chờ BE/test |
| Chat | `sendChatMessage` | `POST /chat/conversations/{conversationId}/messages` | Chủ sở hữu | `conversationId: string, content: string → ChatConversation` | N7 · chờ BE/test |
| Chat | `retryChatMessage` | `POST /chat/conversations/{conversationId}/messages/{failedUserMessageId}/retry` | Chủ sở hữu | `conversationId: string, failedUserMessageId: string → ChatConversation` | N7 · chờ BE/test |
| Đặt dịch vụ / thanh toán | `createBooking` | `POST /bookings` | Chủ sở hữu | `req: CreateBookingRequest → { booking: Booking; payment: PaymentRecord }` | N6 · PostgreSQL/API |
| Đặt dịch vụ / thanh toán | `listMyBookings` | `GET /bookings` | Chủ sở hữu | `params?: BookingFilterParams → PaginatedBookings` | N6 · PostgreSQL/API |
| Đặt dịch vụ / thanh toán | `getMyBookingDetail` | `GET /bookings/{bookingId}` | Chủ sở hữu | `bookingId: string → { booking: Booking; payment: PaymentRecord }` | N6 · PostgreSQL/API |
| Đặt dịch vụ / thanh toán | `cancelMyBooking` | `POST /bookings/{bookingId}/cancel` | Chủ sở hữu | `bookingId: string, req: CancelBookingRequest → Booking` | N6 · PostgreSQL/API |
| Đặt dịch vụ / thanh toán | `checkPaymentStatus` | `GET /payments/booking/{bookingId}/status` | Chủ sở hữu | `bookingId: string → { booking: Booking; payment: PaymentRecord }` | N6 · PostgreSQL/API |
| Đặt dịch vụ / thanh toán | `listAdminBookings` | `GET /admin/bookings` | Admin / STAFF_BOOKING | `params?: BookingFilterParams → PaginatedBookings` | N6 · PostgreSQL/API |
| Đặt dịch vụ / thanh toán | `getAdminBookingDetail` | `GET /admin/bookings/{bookingId}` | Admin / STAFF_BOOKING | `bookingId: string → { booking: Booking; payment: PaymentRecord \| null }` | N6 · PostgreSQL/API |
| Đặt dịch vụ / thanh toán | `addAdminBookingNote` | `POST /admin/bookings/{bookingId}/notes` | Admin / STAFF_BOOKING | `bookingId: string, req: AddBookingNoteRequest → Booking` | N6 · PostgreSQL/API |
| Đặt dịch vụ / thanh toán | `adminCancelBooking` | `POST /admin/bookings/{bookingId}/cancel` | Admin / STAFF_BOOKING | `bookingId: string, req: CancelBookingRequest → Booking` | N6 · PostgreSQL/API |
| Thanh toán / đối soát | `listAdminPayments` | `GET /admin/payments` | Admin / STAFF_PAYMENT_VIEW | `params?: PaymentFilterParams → PaginatedPayments` | N8 · chờ BE/test |
| Thanh toán / đối soát | `listAdminPaymentEvents` | `GET /admin/payment-events` | Admin / STAFF_PAYMENT_VIEW | `params?: PaymentEventFilterParams → PaginatedPaymentEvents` | N8 · chờ BE/test |
| Thanh toán / đối soát | `getAdminPaymentEventDetail` | `GET /admin/payment-events/{eventId}` | Admin / STAFF_PAYMENT_VIEW | `eventId: string → { event: SePayEvent; payment: PaymentRecord \| null; booking: Booking \| null; canReconcile: boolean }` | N8 · chờ BE/test |
| Thanh toán / đối soát | `reconcilePaymentEvent` | `POST /admin/payment-events/{eventId}/reconcile` | Admin | `eventId: string, req: ReconcileEventRequest → SePayEvent` | N8 · chờ BE/test |
| Dashboard / nhật ký | `getBackofficeDashboard` | `GET /admin/dashboard` | Admin / nhân viên theo quyền | `— → BackofficeDashboardStats` | N9 · chờ BE/test |
| Nhân viên | `listStaff` | `GET /admin/staff` | Admin | `params?: StaffFilterParams → PaginatedStaff` | N2 · đã test PostgreSQL |
| Nhân viên | `getStaffDetail` | `GET /admin/staff/{id}` | Admin | `id: string → StaffMember` | N2 · đã test PostgreSQL |
| Nhân viên | `createStaff` | `POST /admin/staff` | Admin | `req: CreateStaffRequest → { staff: StaffMember; otpState: OtpChallengeState \| null }` | N2 · đã test PostgreSQL |
| Nhân viên | `updateStaff` | `PUT /admin/staff/{id}` | Admin | `id: string, req: UpdateStaffRequest → StaffMember` | N2 · đã test PostgreSQL |
| Nhân viên | `updateStaffPermissions` | `PUT /admin/staff/{id}/permissions` | Admin | `id: string, req: UpdateStaffPermissionsRequest → StaffMember` | N2 · đã test PostgreSQL |
| Nhân viên | `lockOrUnlockStaff` | `POST /admin/staff/{id}/lock-state` | Admin | `id: string, req: LockUnlockStaffRequest → StaffMember` | N2 · đã test PostgreSQL |
| Nhân viên | `resendStaffActivation` | `POST /admin/staff/{staffId}/resend-activation` | Admin | `staffId: string → { staff: StaffMember; otpState: OtpChallengeState }` | N2 · đã test PostgreSQL |
| Dashboard / nhật ký | `listAuditLogs` | `GET /admin/audit-logs` | Admin | `params?: AuditLogFilterParams → PaginatedAuditLogs` | N2 · nhật ký nhân sự đã test PostgreSQL |
