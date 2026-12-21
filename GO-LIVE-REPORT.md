# Báo cáo GO LIVE – Backend web tìm việc

Nhánh: `go-live/optimize` → PR vào `main` (chưa merge, chưa deploy).
Công nghệ: NestJS 10 + MongoDB (Mongoose 8). Mọi thử nghiệm chạy trên MongoDB **local** (portable trong `D:/tools`), không chạm DB hay server thật.

## 1. Tóm tắt

- Backend đã chạy được ở máy local bằng một lệnh (`npm run local`), có kiểm tra cấu hình khi khởi động: thiếu biến hay biến sai thì dừng ngay và in tên biến.
- **141/141 test e2e đạt.** Test phủ mọi endpoint, cả đường đúng lẫn đường lỗi.
- **Tốc độ:** danh sách việc làm từ **p95 ≈ 5,2 giây xuống ≈ 12 ms** (có cache) hoặc ≈ 150 ms (tắt cache). Mọi endpoint danh sách và chi tiết đều có p95 dưới 200 ms trên dữ liệu 10.000 việc làm.
- **Khớp FE:** mọi lời gọi API trong FE đều có route tương ứng ở BE. Worker FE đã chạy FE thật với BE này trên Chrome (3 vai trò, 3 cỡ màn hình) và không gặp lỗi chặn. FE vẫn chạy được với BE cũ.
- **Bảo mật:**
  - Chặn mở trang quản trị/API trái phép.
  - Chống spam bằng rate limit, chống NoSQL injection.
  - Bật lại kiểm tra file upload.
  - Không còn trả token qua URL, có chống open redirect.
  - Cookie refresh httpOnly + Secure, refresh token xoay vòng.
- **Việc khẩn của anh:** repo đang **public** và file `.env` từng được commit trong lịch sử git. **Phải đổi toàn bộ key** (mục 7).

## 2. Đã sửa và tối ưu

### Chạy và cấu hình
- Có `env.example` đủ mọi biến, mỗi biến có chú thích.
  - Công cụ của phiên làm việc chặn tạo file tên `.env*` nên file mang tên `env.example`. Anh có thể đổi tên thành `.env.example` nếu muốn.
- `src/config/env.validation.ts` kiểm tra cấu hình khi khởi động:
  - Thiếu `MONGODB_URI` hay JWT secret thì dừng.
  - Ở production, secret phải dài ít nhất 32 ký tự và hai secret phải khác nhau.
  - Thời hạn token phải đúng định dạng.
  - Bắt buộc có `CORS_ORIGINS` và `FRONTEND_URL`.
- `npm run local`:
  - Tự bật MongoDB portable và seed dữ liệu mẫu (admin/hr/user, mật khẩu 123456).
  - Luôn bỏ qua chuỗi kết nối trong `.env` nên không thể chạm DB thật.
- Gỡ code thừa: `app.controller`, view ejs, file test mẫu, `crontest`, ghi chú cũ.

### Đăng nhập
- Access token ngắn hạn (mặc định 15 phút).
- Refresh token nằm trong cookie **httpOnly**. Ở production cookie có thêm **Secure** và **SameSite=None**; có thể đặt `COOKIE_SAMESITE` và `COOKIE_DOMAIN`.
- **Xoay vòng refresh token** theo phiên:
  - Mỗi thiết bị là một phiên, tối đa 10 phiên.
  - Token cũ còn dùng được trong 30 giây để 2 tab gọi refresh cùng lúc không bị đăng xuất.
  - Token cũ bị dùng lại sau thời gian đó thì phiên bị huỷ (nghi bị đánh cắp).
- **Hết vòng lặp và kẹt đăng nhập:**
  - `/auth/refresh` không có cookie hoặc cookie hỏng thì trả **400** (không phải 401), nên FE không gọi refresh lặp vô hạn.
  - Logout luôn thành công và xoá cookie.
- **Không trả token qua URL:** đăng nhập Google chuyển về `FRONTEND_URL/auth/callback` không kèm token, FE gọi `/auth/refresh` để lấy token.
  - Tham số `redirect` chỉ nhận đường dẫn nội bộ của FE (**chống open redirect**).
- Kích hoạt tài khoản và quên mật khẩu:
  - Mã 6 số, có hạn dùng.
  - Sai 5 lần thì khoá 15 phút.
  - Quên mật khẩu không tiết lộ email có tồn tại hay không.
  - Đổi hoặc đặt lại mật khẩu thì đăng xuất các thiết bị khác.
- Mật khẩu hash bằng bcrypt (10 vòng). Mã đặt lại mật khẩu cũng được hash.
- Phân quyền theo role (method + apiPath) áp dụng cho mọi route.
  - Trước đây nhiều route quản trị (tạo user, `/mail`…) để công khai.
  - HR chỉ thao tác được job, hồ sơ và công ty của **công ty mình**.

### Khớp FE
- Giữ nguyên dạng response `{ statusCode, message, data }` và lỗi `{ statusCode, message, error }`.
- Giữ các đường dẫn cũ: `/users/post_user`, `/auth/token`, `POST /resumes/by-user`.
- Thêm endpoint cho FE mới:
  - Hồ sơ ứng viên: `GET/PATCH /users/profile`.
  - Việc đã lưu: `/users/saved-jobs`.
  - Gợi ý tìm kiếm: `/jobs/suggest`.
  - Việc tương tự: `/jobs/:id/similar`.
  - Hồ sơ đã nộp có phân trang: `GET /resumes/by-user`.
  - Đăng ký nhận việc theo kỹ năng: `PATCH /subscribers`.
- Bộ lọc việc làm mới:
  - Lọc theo `q` (tên, kỹ năng, công ty), `skills`, `location` (việc đăng "ALL" khớp mọi nơi), `salary>=/<=`, `level`, `workType`, `category`, `experience`.
  - Sắp xếp theo mới nhất hoặc lương.
- Ứng tuyển:
  - Trùng thì trả 409.
  - Việc đã đóng hoặc hết hạn thì trả 400.
  - Công ty luôn lấy theo việc làm, không tin giá trị FE gửi lên.
- Theo góp ý của worker FE:
  - `PATCH /users/profile` gửi `null` thì xoá giá trị (ví dụ tuổi, lương mong muốn).
  - Thông báo "chưa kích hoạt" đổi sang tiếng Việt.
  - Dữ liệu seed không còn ngày ở tương lai.

### Tốc độ
- Index cho việc làm:
  - Trạng thái + ngày cập nhật/ngày tạo.
  - Kỹ năng, địa điểm, lương, công ty, ngành, hạn nộp, tên.
- Index cho công ty, hồ sơ và người dùng theo các truy vấn hay dùng.
- Danh sách:
  - Giới hạn `pageSize` (tối đa 100).
  - Không trả các trường HTML nặng (mô tả, quyền lợi, yêu cầu).
  - Dùng `.lean()`.
  - Đếm và lấy dữ liệu chạy song song.
- Bỏ populate thừa. Chỉ populate các đường dẫn được phép và chỉ lấy trường cần.
- Nén gzip response, tắt etag.
- Cache trong RAM (30 giây) cho danh sách công khai: trang chủ, việc mới, tìm kiếm, gợi ý, chi tiết. Cache tự xoá khi có thay đổi.
- Cache quyền của role 60 giây, tự xoá khi sửa role hoặc permission.

### Bảo mật
- `helmet` với CSP chặt cho API, HSTS, `nosniff`, ẩn `x-powered-by`, API trả `Cache-Control: no-store`.
- `ValidationPipe`:
  - Bật `whitelist` + `forbidNonWhitelisted`.
  - Mọi DTO có giới hạn độ dài, kiểu dữ liệu, mongoId.
  - Không cho tự gán `role` hay `isActive` khi đăng ký.
- Bộ lọc lỗi chung:
  - Không lộ stack trace.
  - Lỗi Mongo (id sai, trùng khoá), JSON hỏng và body quá lớn đều trả mã 4xx gọn gàng.
- Chống NoSQL injection:
  - `express-mongo-sanitize`.
  - Query string của danh sách đi qua lớp lọc an toàn: chặn `$where`/`$expr`, escape regex (chống ReDoS, tìm "C++" không lỗi 500), không cho lọc theo trường bí mật.
- **Chống DDoS và spam** (`@nestjs/throttler`):
  - Toàn API: 300 request/phút/IP (chỉnh qua `THROTTLE_LIMIT`).
  - Đăng nhập: 10/phút.
  - Đăng ký: 5/phút.
  - Quên mật khẩu và gửi lại mã: 3/phút.
  - Upload: 20/phút.
  - Gửi mail hàng loạt: 2/phút.
- **Lấy IP thật khi chạy sau proxy:**
  - `TRUST_PROXY` cấu hình được.
  - `TRUST_CF_CONNECTING_IP=true` để dùng IP thật từ Cloudflare, chỉ bật khi server chỉ nhận traffic qua Cloudflare.
- **CORS** lấy danh sách origin từ `CORS_ORIGINS` (hỗ trợ dạng `https://*.vercel.app`), cho phép gửi kèm cookie (credentials).
  - Ở dev tự cho mọi `http://localhost:<cổng>`.
- **Upload file** (bật lại phần kiểm tra mà commit "Disable file validation" đã tắt):
  - Chỉ nhận folder `resume|company|user|avatar`.
  - CV: pdf/doc/docx, tối đa 5 MB.
  - Ảnh: jpg/png/webp/gif, tối đa 2 MB.
  - Kiểm tra **nội dung thật của file (magic bytes)**: đổi đuôi `.exe` thành `.pdf` vẫn bị chặn.
  - Tên file sinh ngẫu nhiên nên không có path traversal.
  - Khi phục vụ file: `nosniff`, file lạ buộc tải về, ảnh và PDF có CSP sandbox, chặn dotfile.
- Swagger ở `/api/docs`: luôn bật ở dev, mặc định tắt ở production (`SWAGGER_ENABLED`).

### Vận hành
- Health check: `GET /api/health` (kèm trạng thái DB).
- Tắt server êm: `enableShutdownHooks`, pm2 có `kill_timeout`.
- `keepAliveTimeout` dài hơn timeout của proxy để tránh lỗi 502 ngẫu nhiên.
- Log:
  - Chỉ ghi method và path của request chậm, không ghi query/body/header, nên log không chứa token hay mật khẩu.
  - Chuỗi kết nối DB khi in ra đều được che.
- `ecosystem.config.js`: pm2 **cluster**, `wait_ready`, tự khởi động lại khi tràn RAM, không chứa bí mật.
  - Cron gửi mail chỉ chạy ở instance 0 để không gửi trùng.
- CI (GitHub Actions) chạy typecheck, build và e2e cho mỗi PR.
- Thư viện:
  - Đã nâng các bản vá không phá vỡ (Nest 10.4.x, mongoose 8.24.x, multer 2, nodemailer, helmet…).
  - Còn lại sau `npm audit --omit=dev`: 3 critical + 51 moderate. Đều chỉ sửa được bằng bản **nâng cấp lớn** (Nest 12, mongoose 9, mailer 1.x mới), xem mục 7.
  - Đã thử ép driver `mongodb` 7.10 chạy với mongoose 8: không tương thích (test treo) nên đã hoàn tác.

## 3. Kết quả test API

`npm run test:e2e` dùng MongoDB tạm (mongodb-memory-server hoặc `E2E_MONGODB_URI` trỏ tới mongod local). Gửi mail dùng transport giả.

| File test | Nội dung | Kết quả |
|---|---|---|
| auth.e2e-spec.ts | đăng ký, kích hoạt, đăng nhập, refresh xoay vòng, đăng xuất, quên/đặt lại mật khẩu, Google chưa cấu hình, cookie theo môi trường | đạt |
| users.e2e-spec.ts | CRUD user, phân quyền, hồ sơ ứng viên, việc đã lưu, đổi mật khẩu, chat, chống injection | đạt |
| companies-jobs.e2e-spec.ts | công ty, việc làm, bộ lọc, gợi ý, việc tương tự, tìm kiếm, phạm vi công ty của HR | đạt |
| resumes-files.e2e-spec.ts | upload (loại, dung lượng, giả mạo, path traversal), nộp CV, trạng thái, phạm vi HR | đạt |
| admin-security.e2e-spec.ts | roles, permissions, subscribers, mail, management, helmet, CORS, gzip, lỗi, body limit, rate limit 429 | đạt |
| health.e2e-spec.ts | health check, 404 dạng JSON | đạt |
| **Tổng** | **6 bộ test** | **141/141 đạt** |

## 4. Thời gian phản hồi trước/sau

Dữ liệu seed: 1.000 công ty, 10.000 việc làm, 3.003 người dùng, 5.000 hồ sơ.

Cách đo:
- autocannon, 10 kết nối đồng thời, 6 giây mỗi endpoint, trên cùng một máy và cùng MongoDB local.
- "Trước" là code nhánh `main`, "Sau" là nhánh này chạy ở chế độ production.
- Lệnh: `npm run seed:bench` rồi `npm run bench`.

| Endpoint | Trước p50 / p95 | Sau p50 / p95 (cache bật, mặc định) | Sau p50 / p95 (tắt cache) |
|---|---|---|---|
| GET /jobs (trang chủ, 10 việc mới) | 4549 / 5235 ms | 6 / 12 ms | 82 / 147 ms |
| GET /jobs trang 50 | > 6000 ms (không request nào xong trong 6 giây) | 5 / 9 ms | 83 / 150 ms |
| GET /jobs lọc tên | 44 / 97 ms | 3 / 10 ms | 100 / 138 ms |
| GET /jobs lọc địa điểm + lương | 1151 / 1235 ms | 5 / 10 ms | 26 / 32 ms |
| GET /jobs/:id | 8 / 14 ms | 4 / 10 ms | 11 / 15 ms |
| POST /jobs/search | 381 / 452 ms | 14 / 20 ms | 33 / 45 ms |
| GET /companies | 239 / 350 ms | 6 / 9 ms | 20 / 27 ms |
| GET /companies/:id | 7 / 11 ms | 4 / 11 ms | 9 / 12 ms |
| GET /jobs (admin, không cache) | 5493 / 5498 ms | 42 / 61 ms | 40 / 58 ms |
| GET /users (admin) | 2996 / 3000 ms | 26 / 36 ms | 26 / 34 ms |
| GET /resumes (admin) | 1389 / 2754 ms | 38 / 53 ms | 30 / 38 ms |
| GET /auth/account | 51 / 89 ms | 33 / 51 ms | 31 / 42 ms |

Mục tiêu p95 < 200 ms cho danh sách và chi tiết: **đạt ở mọi dòng**, kể cả khi tắt cache.

## 5. Bảng khớp FE và BE

Đối chiếu mọi URL trong `Web_tim_viec_FE/src/config/api.ts` (bản đang làm và bản `main`).

| Nhóm | Method + đường dẫn FE gọi | BE |
|---|---|---|
| Auth | POST login, register, logout, check-code, retry-active, forgot-password, reset-password; GET account, refresh (và `/auth/token` cũ); GET google/login?redirect= | ✅ có đủ. Refresh thiếu cookie → 400, không gây vòng lặp |
| Users | GET/POST `/users` (và `/users/post_user` cũ), GET/PATCH/DELETE `/users/:id`, PUT `/users/change-password` | ✅ |
| Hồ sơ ứng viên | GET/PATCH `/users/profile` | ✅ mới |
| Việc đã lưu | GET `/users/saved-jobs`, GET `/users/saved-jobs/ids`, POST/DELETE `/users/saved-jobs/:jobId` | ✅ mới |
| Chat | GET `/users/chat/token`, GET `/users/listChat/connect` | ✅. Chưa cấu hình Stream thì trả 400 có thông báo (bản cũ làm sập server) |
| Companies | GET (công khai), POST, GET/PATCH/DELETE `/:id` | ✅ |
| Jobs | GET (công khai, bộ lọc), POST, GET/PATCH/DELETE `/:id`, GET `/suggest`, GET `/:id/similar`, POST `/search` | ✅ |
| Resumes | POST, GET, GET/PATCH/DELETE `/:id`, POST `/by-user` (cũ), GET `/by-user` (phân trang) | ✅ |
| Files | POST `/files/upload` (field `fileUpload`, header `folder_type`) → `{ fileName, path }`; ảnh/CV ở `/images/<folder>/<file>` | ✅ có kiểm tra. `/images/company/*` vẫn đọc được file cũ nằm nhầm trong thư mục resume |
| Roles / Permissions | CRUD đầy đủ, `pageSize` tối đa 500 cho trang phân quyền | ✅ |
| Subscribers | POST, GET, GET/DELETE `/:id`, PATCH `/subscribers` (của tôi), POST `/subscribers/skills` | ✅ |
| Management | GET `/management/` | ✅ admin xem tổng, HR xem số liệu công ty mình, ứng viên 403 |

Kiểm thử thật: worker FE chạy FE với BE này trên Chrome và đạt 101/102 điểm. Điểm còn lại là do cách so cookie trong script; BE đúng thiết kế.

## 6. FE cần sửa

Các mục dưới đây không sửa được ở BE. Phần lớn worker FE đã xử lý trên nhánh FE; anh kiểm tra lại khi merge FE.

1. **/admin kẹt loading:** FE phải xử lý khi `/auth/account` trả 401 hoặc 403 (chuyển về trang đăng nhập hoặc báo "không có quyền") thay vì chờ mãi.
   - BE đã trả mã lỗi rõ ràng và không còn vòng lặp 401.
2. **Token qua URL:** FE dùng trang `/auth/callback`, gọi `GET /auth/refresh` (kèm cookie) để lấy access token, không đọc token từ query.
   - Khi FE mới lên, đặt `GOOGLE_SUCCESS_PATH=/auth/callback` ở BE.
3. **Open redirect:** FE chỉ cho `redirect`/`callback` là đường dẫn nội bộ (bắt đầu bằng `/` và không phải `//`).
   - BE đã chặn ở luồng Google.
4. **Lưu token:** giữ access token trong bộ nhớ (Redux), không lưu localStorage. Mọi request gửi `withCredentials: true`.
5. **Refresh:** khi `/auth/refresh` trả 400 thì đăng xuất phía FE, không thử lại.
6. **Bộ lọc tìm việc:** dùng các tham số mới của `GET /jobs` (`q`, `skills`, `location`, `salary>=`, `level`, `workType`, `category`, `experience>=`, `sort`).
7. **Hồ sơ ứng viên và việc đã lưu:** dùng `/users/profile` và `/users/saved-jobs`. Muốn xoá tuổi hoặc lương thì gửi `null`.
8. **Thông báo lỗi:** hiển thị `res.message`. Khi validate lỗi, `message` có thể là mảng.
9. Khi gặp **429** (gọi quá nhanh), hiện thông báo thân thiện và không tự gửi lại liên tục.

## 7. Việc anh phải tự làm để go live

1. **Đổi toàn bộ key ngay (khẩn).** Repo đang **public**. File `.env` từng được commit (các commit cũ trước "Stop tracking .env file") nên các giá trị sau coi như đã lộ:
   - `MONGODB_URI` (mật khẩu DB)
   - `JWT_ACCESS_TOKEN`, `JWT_REFRESH_TOKEN_SECRET`
   - `GOOGLE_CLIENT_ID` / `GOOGLE_SECRET`
   - `MAIL_USERNAME` / `MAIL_PASSWORD`
   - `STREAM_KEY` / `STREAM_SECRET`
   - `INIT_PASSWORD`

   Cách làm:
   - Đổi mật khẩu user MongoDB (Atlas), tạo lại Google OAuth secret, tạo App Password Gmail mới, tạo lại Stream secret.
   - Sinh 2 JWT secret mới: `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`.
   - Nếu muốn xoá hẳn khỏi lịch sử git thì dùng `git filter-repo` (hoặc BFG) rồi force push. Việc đổi key vẫn bắt buộc vì bản sao cũ có thể đã bị người khác tải về.
2. **Tên miền và SSL:** ví dụ `api.tenmien.vn` cho BE và `tenmien.vn` cho FE.
   - SSL qua Cloudflare (chế độ Full strict) hoặc Let's Encrypt trên nginx.
   - Đặt `FRONTEND_URL`, `CORS_ORIGINS`, `GOOGLE_CALLBACK_URL` theo tên miền thật.
   - Nếu FE và BE chung tên miền gốc, có thể đặt `COOKIE_SAMESITE=lax` và `COOKIE_DOMAIN=.tenmien.vn`.
3. **DB production:** MongoDB Atlas (hoặc server riêng).
   - Tạo user chỉ có quyền trên database của app.
   - IP allowlist chỉ cho IP server.
   - Lần đầu deploy để `MONGO_AUTO_INDEX=true` để tạo index.
4. **Cloudflare:** bật proxy (đám mây cam), WAF và rate limiting cơ bản, "Always Use HTTPS".
   - Trên server đặt `TRUST_PROXY` đúng số proxy (ví dụ `2` nếu đi qua Cloudflare rồi nginx).
   - Chỉ bật `TRUST_CF_CONNECTING_IP=true` khi firewall server chỉ nhận IP của Cloudflare.
5. **Triển khai:** trên server tạo `.env` từ `env.example` (đặt `NODE_ENV=production`), rồi chạy `npm run deploy` (pm2 cluster).
   - Đặt `pm2 startup` để tự chạy khi server khởi động lại.
   - Đặt nginx `client_max_body_size 6m` để upload CV 5 MB không bị nginx chặn.
6. **Backup:** bật backup tự động của Atlas, hoặc `mongodump` hằng ngày ra nơi khác.
   - Backup cả thư mục upload `public/images`, hoặc chuyển sang S3/R2.
   - Thử khôi phục ít nhất 1 lần.
7. **Giám sát:**
   - UptimeRobot hoặc BetterStack gọi `GET /api/health` mỗi phút.
   - `pm2 logs` hoặc `pm2-logrotate` để log không đầy đĩa.
   - Có thể thêm Sentry để bắt lỗi.
8. **Thư viện:** lên kế hoạch nâng cấp lớn trong một PR riêng có test đầy đủ:
   - NestJS 10 → 11/12.
   - Mongoose 8 → 9 (để có driver mongodb 7.9+, sửa lỗ hổng critical về SRV/OIDC; lỗi SRV liên quan khi dùng chuỗi `mongodb+srv://` của Atlas).
   - `@nestjs-modules/mailer` (các lỗ hổng moderate nằm trong phần mjml/css không dùng tới).
9. **Mail:** cấu hình SMTP thật (`EMAIL_HOST`, …) và thử gửi mã kích hoạt.
   - Bật `MAIL_CRON_ENABLED=true` nếu muốn gửi việc làm hằng tuần.

## 8. Lệnh hữu ích

```bash
npm run local            # chạy BE local + MongoDB portable + dữ liệu mẫu (http://localhost:8000, Swagger /api/docs)
npm run local:stop       # tắt
npm run test:e2e         # 141 test e2e (MongoDB tạm)
MONGODB_URI=mongodb://127.0.0.1:27018/bench npm run seed:bench   # seed 10.000 việc làm (chỉ DB local)
BENCH_URL=http://127.0.0.1:8000 npm run bench                    # đo p50/p95
```
