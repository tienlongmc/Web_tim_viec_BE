<div align="center">

# 🐝 JobHive — Backend

**API cho nền tảng tìm việc JobHive: kết nối ứng viên và nhà tuyển dụng.**

![Node](https://img.shields.io/badge/Node.js-20.19%2B%20%7C%2022-339933?logo=node.js&logoColor=white)
![NestJS](https://img.shields.io/badge/NestJS-E0234E?logo=nestjs&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-Mongoose%209-47A248?logo=mongodb&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)
[![CI](https://github.com/tienlongmc/Web_tim_viec_BE/actions/workflows/ci.yml/badge.svg)](https://github.com/tienlongmc/Web_tim_viec_BE/actions/workflows/ci.yml)

</div>

---

## Mục lục

- [Tính năng](#tính-năng)
- [Công nghệ](#công-nghệ)
- [Chạy nhanh trên máy (1 lệnh)](#chạy-nhanh-trên-máy-1-lệnh)
- [Chạy với MongoDB của bạn](#chạy-với-mongodb-của-bạn)
- [Cấu hình (biến môi trường)](#cấu-hình-biến-môi-trường)
- [Các lệnh npm](#các-lệnh-npm)
- [API](#api)
- [Cấu trúc thư mục](#cấu-trúc-thư-mục)
- [Bảo mật](#bảo-mật)
- [Kiểm thử và CI](#kiểm-thử-và-ci)
- [Triển khai](#triển-khai)
- [Thương hiệu và email](#thương-hiệu-và-email)
- [Xử lý sự cố](#xử-lý-sự-cố)

---

## Tính năng

| Nhóm                   | Nội dung                                                                                                                                                        |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 👤 **Tài khoản**       | Đăng ký + kích hoạt bằng mã 6 số qua email, đăng nhập (mật khẩu hoặc Google), quên/đặt lại mật khẩu, đổi mật khẩu, hồ sơ ứng viên                               |
| 🔐 **Phiên đăng nhập** | Access token ngắn hạn + refresh token trong cookie `httpOnly`, xoay vòng theo thiết bị (tối đa 10 phiên), phát hiện token bị dùng lại                           |
| 💼 **Việc làm**        | Danh sách có phân trang và bộ lọc (từ khoá, kỹ năng, địa điểm, lương, cấp bậc, hình thức, ngành, kinh nghiệm), gợi ý khi gõ, tìm nhanh, việc tương tự, lưu việc |
| 🏢 **Công ty**         | Danh sách, chi tiết, quản lý; HR chỉ thao tác dữ liệu của công ty mình                                                                                          |
| 📄 **Ứng tuyển**       | Nộp CV (chặn nộp trùng, việc đã đóng), theo dõi trạng thái, HR duyệt hồ sơ                                                                                      |
| 📬 **Nhận tin**        | Đăng ký nhận việc theo kỹ năng, email tổng hợp hằng tuần (cron)                                                                                                 |
| 🛡️ **Quản trị**        | Role + permission theo `method + apiPath`, thống kê tổng quan                                                                                                   |
| 💬 **Chat**            | Tích hợp Stream Chat (tuỳ chọn)                                                                                                                                 |
| ⚡ **Hiệu năng**       | Index MongoDB theo truy vấn thực tế, cache RAM có giới hạn dung lượng, nén gzip                                                                                 |

## Công nghệ

- **NestJS** (Express) + **TypeScript**
- **MongoDB** qua **Mongoose 9**
- Passport (JWT, local, Google OAuth 2.0), bcrypt
- `@nestjs-modules/mailer` + Handlebars (template email)
- `@nestjs/throttler` (chống spam), `helmet`, `express-mongo-sanitize`
- `@nestjs/schedule` (cron), Swagger (`@nestjs/swagger`)
- Jest + Supertest + `mongodb-memory-server` (e2e, không cần cài MongoDB)

Yêu cầu: **Node.js ≥ 20.19 và < 23** (khuyên dùng Node 22, giống CI và Render).

## Chạy nhanh trên máy (1 lệnh)

Không cần cài MongoDB: lệnh dưới tự bật một MongoDB portable, tạo dữ liệu mẫu và chạy API.

```bash
npm ci --legacy-peer-deps
npm run local
```

- API: <http://localhost:8000/api/v1>
- Swagger: <http://localhost:8000/api/docs>
- Tài khoản mẫu (mật khẩu `123456`): `admin@gmail.com` · `hr@gmail.com` · `user@gmail.com`
- Tạo lại dữ liệu từ đầu: `npm run local -- --reset`
- Tắt: `Ctrl + C` hoặc `npm run local:stop`

> `npm run local` **không đọc** `MONGODB_URI` trong `.env`, không gửi mail thật và không ghi vào Stream thật, nên không thể chạm dữ liệu production.

## Chạy với MongoDB của bạn

```bash
cp env.example .env        # rồi điền giá trị (xem bảng bên dưới)
npm ci --legacy-peer-deps
npm run dev                # chế độ phát triển, tự reload
# hoặc bản build:
npm run build && npm run start:prod
```

Thiếu biến bắt buộc thì server **dừng ngay khi khởi động** và in tên biến còn thiếu.

## Cấu hình (biến môi trường)

Danh sách đầy đủ, có chú thích: [`env.example`](env.example). Các biến chính:

| Biến                                                         | Bắt buộc  | Mặc định                              | Ý nghĩa                                                                |
| ------------------------------------------------------------ | :-------: | ------------------------------------- | ---------------------------------------------------------------------- |
| `APP_NAME`                                                   |           | `JobHive`                             | Tên thương hiệu trong email, tiêu đề Swagger                           |
| `NODE_ENV`                                                   |           | `development`                         | `production` bật kiểm tra cấu hình chặt, cookie `Secure`               |
| `PORT` / `HOST`                                              |           | `8000` / `0.0.0.0`                    | Cổng và địa chỉ lắng nghe                                              |
| `MONGODB_URI`                                                |    ✅     |                                       | Chuỗi kết nối MongoDB                                                  |
| `MONGO_AUTO_INDEX`                                           |           | `true`                                | Tạo index khi khởi động (nên bật lần đầu deploy)                       |
| `JWT_ACCESS_TOKEN` / `JWT_REFRESH_TOKEN_SECRET`              |    ✅     |                                       | Secret ký token. Production: ≥ 32 ký tự, hai giá trị khác nhau         |
| `JWT_ACCESS_EXPIRE` / `JWT_REFRESH_TOKEN_EXPIRE`             |           | `15m` / `7d`                          | Thời hạn token                                                         |
| `FRONTEND_URL`                                               | ✅ (prod) |                                       | Địa chỉ FE (link trong email, chuyển hướng sau Google)                 |
| `CORS_ORIGINS`                                               | ✅ (prod) |                                       | Origin được gọi API, cách nhau dấu phẩy; hỗ trợ `https://*.vercel.app` |
| `COOKIE_SAMESITE` / `COOKIE_SECURE` / `COOKIE_DOMAIN`        |           | theo môi trường                       | Cookie refresh token                                                   |
| `TRUST_PROXY`                                                |           | `loopback`                            | Số proxy phía trước (Render, nginx, Cloudflare) để lấy IP thật         |
| `THROTTLE_LIMIT` / `THROTTLE_TTL_MS`                         |           | `300` / `60000`                       | Giới hạn request/IP cho toàn API                                       |
| `CACHE_ENABLED` / `CACHE_TTL_SECONDS` / `CACHE_MAX_MB`       |           | `true` / `30` / `64`                  | Cache RAM cho danh sách công khai                                      |
| `EMAIL_HOST`, `EMAIL_PORT`, `MAIL_USERNAME`, `MAIL_PASSWORD` |           |                                       | SMTP. Bỏ trống `EMAIL_HOST` ⇒ không gửi mail thật                      |
| `MAIL_FROM`                                                  |           | `"<APP_NAME>" <no-reply@example.com>` | Người gửi email                                                        |
| `MAIL_CRON_ENABLED` / `MAIL_CRON`                            |           | `false` / `0 0 9 * * 1`               | Email việc làm hằng tuần (9h sáng thứ Hai)                             |
| `GOOGLE_CLIENT_ID` / `GOOGLE_SECRET` / `GOOGLE_CALLBACK_URL` |           |                                       | Đăng nhập Google (thiếu ⇒ `/auth/google` trả 503)                      |
| `STREAM_KEY` / `STREAM_SECRET`                               |           |                                       | Stream Chat (tuỳ chọn)                                                 |
| `SWAGGER_ENABLED`                                            |           | `false` ở production                  | Bật Swagger ở production                                               |

> Sinh secret ngẫu nhiên: `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` > **Không commit file `.env`.**

## Các lệnh npm

| Lệnh                              | Việc làm                                            |
| --------------------------------- | --------------------------------------------------- |
| `npm run local`                   | Build + MongoDB portable + dữ liệu mẫu + chạy API   |
| `npm run dev`                     | Chạy chế độ phát triển (watch)                      |
| `npm run build`                   | Build ra `dist/`                                    |
| `npm run start:prod`              | Chạy bản build (`node dist/main`)                   |
| `npm run lint` / `lint:check`     | Sửa / kiểm tra ESLint                               |
| `npm run format` / `format:check` | Định dạng / kiểm tra Prettier                       |
| `npm run typecheck`               | Kiểm tra kiểu TypeScript                            |
| `npm test` (= `test:e2e`)         | Toàn bộ test e2e với MongoDB tạm                    |
| `npm run seed:bench`              | Seed 1.000 công ty / 10.000 việc làm (chỉ DB local) |
| `npm run bench`                   | Đo p50/p95 từng endpoint (chỉ server local)         |

## API

- Tiền tố: **`/api/v1`** (hỗ trợ cả `/api/v2`), health check: **`/api/health`**
- Thành công: `{ "statusCode": 200, "message": "...", "data": ... }`
- Lỗi: `{ "statusCode": 400, "message": "...", "error": "Bad Request" }`
- Xác thực: header `Authorization: Bearer <access_token>`; refresh token tự gửi qua cookie
- Danh sách: `?current=1&pageSize=10` (tối đa 100), lọc dạng `name=/từ khoá/i`, sắp xếp `sort=-updatedAt`
- Tài liệu đầy đủ, thử trực tiếp: **Swagger** tại `/api/docs`

| Nhóm            | Endpoint chính                                                                                                                                                                                              | Công khai |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------: |
| Auth            | `POST /auth/register`, `/auth/check-code`, `/auth/retry-active`, `/auth/login`, `/auth/logout`, `/auth/forgot-password`, `/auth/reset-password`; `GET /auth/refresh`, `/auth/account`, `/auth/google/login` | phần lớn  |
| Việc làm        | `GET /jobs`, `/jobs/:id`, `/jobs/:id/similar`, `/jobs/suggest?q=`; `POST /jobs/search`; `POST/PATCH/DELETE /jobs`                                                                                           |  xem: ✅  |
| Công ty         | `GET /companies`, `/companies/:id`; `POST/PATCH/DELETE /companies`                                                                                                                                          |  xem: ✅  |
| Người dùng      | `GET/PATCH /users/profile`, `/users/saved-jobs`, `PUT /users/change-password`, CRUD `/users`                                                                                                                |           |
| Hồ sơ ứng tuyển | `POST /resumes`, `GET /resumes/by-user`, CRUD `/resumes`                                                                                                                                                    |           |
| Upload          | `POST /files/upload` (CV pdf/doc/docx ≤ 5 MB, ảnh ≤ 2 MB)                                                                                                                                                   |           |
| Nhận tin        | `PATCH /subscribers`, `POST /subscribers/skills`, CRUD `/subscribers`                                                                                                                                       |           |
| Quản trị        | CRUD `/roles`, `/permissions`; `GET /management`; `GET /mail`                                                                                                                                               |           |

Phân quyền: mọi route không công khai đều kiểm tra quyền của role theo `method + apiPath`. Admin luôn được qua; HR chỉ thao tác job, hồ sơ, công ty của công ty mình.

## Cấu trúc thư mục

```text
src/
├── main.ts                 # điểm vào: tạo app, lắng nghe cổng
├── app.module.ts           # gom module, Mongo, throttler, guard toàn cục
├── config/                 # app.setup (helmet, CORS, body, Swagger), env.validation, brand (APP_NAME, màu)
├── core/                   # cache, lọc query an toàn, filter lỗi, interceptor, soft delete, mật khẩu
├── auth/                   # đăng nhập, JWT, refresh token, Google OAuth, guard
├── users/  companies/  jobs/  resumes/  subscribers/
├── roles/  permissions/    # phân quyền
├── files/                  # upload, kiểm tra nội dung file (magic bytes)
├── mail/                   # gửi mail + templates/*.hbs
├── management/  health/  databases/
test/                       # e2e (Jest + Supertest + MongoDB tạm)
scripts/                    # local.js, seed, bench
```

## Bảo mật

- `helmet` (CSP chặt cho API, HSTS, `nosniff`), ẩn `x-powered-by`, API trả `Cache-Control: no-store`
- Validation chặt (`whitelist` + `forbidNonWhitelisted`), không cho tự gán `role`/`isActive`
- Chống NoSQL injection: xoá khoá `$...` trong body/query/params, chặn `$where`/`$expr`, escape regex (chống ReDoS)
- Rate limit: toàn API 300/phút/IP; đăng nhập 10/phút; đăng ký 5/phút; quên mật khẩu 3/phút; upload 20/phút
- Mật khẩu và mã đặt lại hash bằng bcrypt; mã kích hoạt sai 5 lần khoá 15 phút
- Upload: kiểm tra đuôi **và** nội dung thật của file, tên file ngẫu nhiên, phục vụ file với CSP sandbox
- Lỗi không lộ stack trace; log không ghi query/body/header

## Kiểm thử và CI

```bash
npm test                    # tự bật MongoDB tạm (mongodb-memory-server), không chạm DB thật
E2E_MONGODB_URI=mongodb://127.0.0.1:27017 npm test   # dùng mongod local có sẵn (đỡ RAM)
```

> Chạy Jest trực tiếp phải kèm `node --experimental-vm-modules` như trong script `npm test`, nếu không driver MongoDB không kết nối được.

GitHub Actions ([`ci.yml`](.github/workflows/ci.yml)) chạy cho mỗi PR và mỗi lần push `main`: `lint:check` → `typecheck` → `build` → `test:e2e`.

## Triển khai

### Render (đang dùng)

- Tự deploy mỗi lần gộp vào `main`. Render đặt `NODE_ENV=production` khi chạy và chọn Node theo `engines.node` (≥ 20.19, < 23).
- Lệnh gợi ý — Build: `npm ci --legacy-peer-deps && npm run build` · Start: `npm run start:prod`
- Biến bắt buộc trên Render: `MONGODB_URI`, `JWT_ACCESS_TOKEN`, `JWT_REFRESH_TOKEN_SECRET` (≥ 32 ký tự, khác nhau), `FRONTEND_URL`, `CORS_ORIGINS`. Thiếu một biến ⇒ server thoát ngay ⇒ Render báo _Deploy failed_ (bản cũ vẫn chạy).
- Render đứng sau proxy: đặt `TRUST_PROXY` cho đúng để giới hạn tốc độ tính theo IP thật của từng người dùng.
- Health check path: `/api/health`.

### VPS + pm2 (tuỳ chọn)

```bash
cp env.example .env   # NODE_ENV=production và các giá trị thật
npm run deploy        # npm ci + build + pm2 cluster (ecosystem.config.js)
pm2 startup && pm2 save
```

Chạy sau nginx: đặt `client_max_body_size 6m` để upload CV 5 MB không bị chặn. Cron gửi mail chỉ chạy ở instance 0 để không gửi trùng.

## Thương hiệu và email

- Tên web lấy từ `APP_NAME` (mặc định **JobHive**), dùng ở người gửi, tiêu đề, nội dung email và tiêu đề Swagger.
- Màu chủ đạo khớp frontend: **#E11D48** (đỏ hồng), bản đậm **#BE123C**, chữ trắng trên nút.
- Template: [`src/mail/templates`](src/mail/templates) — `register.hbs` (mã kích hoạt / đặt lại mật khẩu), `new-job.hbs` (việc làm mới hằng tuần). Template chạy chế độ `strict`: thiếu biến là báo lỗi thay vì gửi email trống.

## Xử lý sự cố

| Hiện tượng                               | Cách xử lý                                                                                                          |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Server dừng ngay khi bật, báo thiếu biến | Điền biến đó trong `.env` (xem `env.example`)                                                                       |
| Trình duyệt báo lỗi CORS                 | Thêm origin của FE vào `CORS_ORIGINS`                                                                               |
| Đăng nhập được nhưng F5 bị đăng xuất     | FE và BE khác domain cần `COOKIE_SAMESITE=none` + HTTPS; cùng domain gốc thì đặt `COOKIE_DOMAIN`                    |
| Bị 429 "thao tác quá nhanh"              | Đúng giới hạn chống spam; tăng `THROTTLE_LIMIT` nếu cần, kiểm tra `TRUST_PROXY` để không gộp mọi người chung một IP |
| Không nhận được email                    | Kiểm tra `EMAIL_HOST`, `MAIL_USERNAME`, `MAIL_PASSWORD` (Gmail cần App Password)                                    |
| `npm ci` lỗi peer dependency             | Dùng `npm ci --legacy-peer-deps`                                                                                    |
