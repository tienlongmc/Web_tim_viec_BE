import { JwtService } from '@nestjs/jwt';
import { MailerService } from '@nestjs-modules/mailer';
import { Types } from 'mongoose';
import { AuthService } from 'src/auth/auth.service';
import { TokenService } from 'src/auth/token.service';
import {
  BaseData,
  bearer,
  closeTestApp,
  cookieHeader,
  createTestApp,
  login,
  PASSWORD,
  request,
  seedBase,
  TestCtx,
} from './helpers';

const REGISTER = {
  name: 'Nguyễn Văn Mới',
  email: 'moi@test.vn',
  password: 'matkhau123',
  age: 22,
  gender: 'MALE',
  address: 'Đà Nẵng',
};

describe('Auth (đăng ký, kích hoạt, đăng nhập, refresh, đăng xuất, quên mật khẩu)', () => {
  let ctx: TestCtx;
  let base: BaseData;
  let sendMail: jest.SpyInstance;
  const users = () => ctx.conn.db.collection('users');
  const lastMailContext = () => sendMail.mock.calls[sendMail.mock.calls.length - 1][0].context;

  /** Lùi thời điểm cấp token của mọi phiên để giả lập "đã qua N giây". */
  const ageSessions = async (userId: Types.ObjectId, seconds: number) => {
    const u = await users().findOne({ _id: userId });
    const sessions = (u.refreshSessions || []).map((s: any) => ({
      ...s,
      rotatedAt: new Date(new Date(s.rotatedAt).getTime() - seconds * 1000),
    }));
    await users().updateOne({ _id: userId }, { $set: { refreshSessions: sessions } });
  };

  beforeAll(async () => {
    ctx = await createTestApp();
    base = await seedBase(ctx);
    sendMail = jest.spyOn(ctx.app.get(MailerService), 'sendMail');
  });
  afterAll(() => closeTestApp(ctx));

  // ---------------------------------------------------------------- register
  describe('POST /api/v1/auth/register', () => {
    it('201: tạo tài khoản chưa kích hoạt, trả _id, gửi mã 6 số qua mail, mật khẩu được hash', async () => {
      const res = await request(ctx.server).post('/api/v1/auth/register').send(REGISTER).expect(201);
      expect(res.body.statusCode).toBe(201);
      expect(res.body.data._id).toMatch(/^[0-9a-f]{24}$/);
      expect(res.body.data.createdAt).toBeDefined();

      const doc = await users().findOne({ email: REGISTER.email });
      expect(doc.isActive).toBe(false);
      expect(doc.password).not.toBe(REGISTER.password);
      expect(doc.password).toMatch(/^\$2[aby]\$10\$/); // bcrypt cost 10
      expect(doc.codeId).toMatch(/^\d{6}$/);
      expect(doc.codeExpiredAt.getTime()).toBeGreaterThan(Date.now());
      expect(sendMail).toHaveBeenCalled();
      expect(lastMailContext().activationCode).toBe(doc.codeId);

      // Thương hiệu JobHive: người gửi, tiêu đề, nội dung đã render (template strict nên thiếu biến là lỗi)
      const call = sendMail.mock.calls[sendMail.mock.calls.length - 1][0];
      expect(call.from).toContain('JobHive');
      expect(call.subject).toContain('JobHive');
      expect(lastMailContext().appName).toBe('JobHive');
      const info = await sendMail.mock.results[sendMail.mock.results.length - 1].value;
      const html: string = JSON.parse(info.message).html;
      expect(html).toContain('JobHive');
      expect(html).toContain(doc.codeId);
      expect(html).toContain('#E11D48');
      expect(html).not.toMatch(/#0070f3|TOP HI/i);
    });

    it('400: email đã tồn tại', async () => {
      const res = await request(ctx.server).post('/api/v1/auth/register').send(REGISTER).expect(400);
      expect(res.body.message).toContain('đã tồn tại');
    });

    it('400: dữ liệu sai (email sai định dạng, mật khẩu ngắn, thiếu trường) — message là mảng', async () => {
      const res = await request(ctx.server)
        .post('/api/v1/auth/register')
        .send({ email: 'khong-phai-email', password: '123', name: '' })
        .expect(400);
      expect(Array.isArray(res.body.message)).toBe(true);
      const all = res.body.message.join(' | ');
      expect(all).toContain('Email không đúng định dạng');
      expect(all).toContain('Password tối thiểu 6 ký tự');
      expect(all).toContain('Name không được để trống');
      expect(all).toContain('Age không được để trống');
    });

    it('400: không cho tự gán role/isActive khi đăng ký (trường lạ bị từ chối)', async () => {
      const res = await request(ctx.server)
        .post('/api/v1/auth/register')
        .send({ ...REGISTER, email: 'hacker@test.vn', role: base.roles.admin.toString(), isActive: true })
        .expect(400);
      expect(res.body.message.join(' ')).toContain('should not exist');
      expect(await users().findOne({ email: 'hacker@test.vn' })).toBeNull();
    });
  });

  // -------------------------------------------------------------- check-code
  describe('POST /api/v1/auth/check-code', () => {
    it('400: chưa kích hoạt thì chưa đăng nhập được', async () => {
      const res = await request(ctx.server)
        .post('/api/v1/auth/login')
        .send({ username: REGISTER.email, password: REGISTER.password })
        .expect(400);
      expect(res.body.message).toMatch(/kích hoạt/);
    });

    it('400: _id không hợp lệ / thiếu mã', async () => {
      await request(ctx.server).post('/api/v1/auth/check-code').send({ _id: 'abc', code: '123456' }).expect(400);
      await request(ctx.server)
        .post('/api/v1/auth/check-code')
        .send({ _id: new Types.ObjectId().toString() })
        .expect(400);
    });

    it('400: mã sai', async () => {
      const doc = await users().findOne({ email: REGISTER.email });
      const wrong = doc.codeId === '000000' ? '111111' : '000000';
      const res = await request(ctx.server)
        .post('/api/v1/auth/check-code')
        .send({ _id: doc._id.toString(), code: wrong })
        .expect(400);
      expect(res.body.message).toBe('Mã code sai');
      expect((await users().findOne({ _id: doc._id })).isActive).toBe(false);
    });

    it('400: user không tồn tại', async () => {
      await request(ctx.server)
        .post('/api/v1/auth/check-code')
        .send({ _id: new Types.ObjectId().toString(), code: '123456' })
        .expect(400);
    });

    it('201: mã đúng => kích hoạt, sau đó đăng nhập được; gọi lại vẫn 201', async () => {
      const doc = await users().findOne({ email: REGISTER.email });
      const body = { _id: doc._id.toString(), code: doc.codeId };
      const res = await request(ctx.server).post('/api/v1/auth/check-code').send(body).expect(201);
      expect(res.body.data._id).toBe(doc._id.toString());
      const after = await users().findOne({ _id: doc._id });
      expect(after.isActive).toBe(true);
      expect(after.codeId).toBeUndefined();
      await login(ctx, REGISTER.email, REGISTER.password);
      await request(ctx.server).post('/api/v1/auth/check-code').send(body).expect(201);
    });

    it('sai 5 lần liên tiếp thì bị khoá 15 phút, kể cả khi nhập đúng', async () => {
      const email = 'khoa@test.vn';
      await request(ctx.server)
        .post('/api/v1/auth/register')
        .send({ ...REGISTER, email })
        .expect(201);
      const doc = await users().findOne({ email });
      const wrong = doc.codeId === '000000' ? '111111' : '000000';
      for (let i = 0; i < 5; i++) {
        await request(ctx.server)
          .post('/api/v1/auth/check-code')
          .send({ _id: doc._id.toString(), code: wrong })
          .expect(400);
      }
      const res = await request(ctx.server)
        .post('/api/v1/auth/check-code')
        .send({ _id: doc._id.toString(), code: doc.codeId })
        .expect(400);
      expect(res.body.message).toContain('quá nhiều lần');
      expect((await users().findOne({ _id: doc._id })).isActive).toBe(false);
    });

    it('mã hết hạn bị từ chối; POST /auth/retry-active gửi mã mới dùng được', async () => {
      const email = 'hethan@test.vn';
      await request(ctx.server)
        .post('/api/v1/auth/register')
        .send({ ...REGISTER, email })
        .expect(201);
      const doc = await users().findOne({ email });
      await users().updateOne({ _id: doc._id }, { $set: { codeExpiredAt: new Date(Date.now() - 1000) } });
      const expired = await request(ctx.server)
        .post('/api/v1/auth/check-code')
        .send({ _id: doc._id.toString(), code: doc.codeId })
        .expect(400);
      expect(expired.body.message).toContain('hết hạn');

      const retry = await request(ctx.server).post('/api/v1/auth/retry-active').send({ email }).expect(200);
      const unknown = await request(ctx.server)
        .post('/api/v1/auth/retry-active')
        .send({ email: 'khongco@test.vn' })
        .expect(200);
      expect(retry.body.data.message).toBe(unknown.body.data.message); // không lộ email có tồn tại hay không
      const fresh = await users().findOne({ _id: doc._id });
      expect(fresh.codeId).toMatch(/^\d{6}$/);
      await request(ctx.server)
        .post('/api/v1/auth/check-code')
        .send({ _id: doc._id.toString(), code: fresh.codeId })
        .expect(201);
      await request(ctx.server).post('/api/v1/auth/retry-active').send({ email: 'sai' }).expect(400);
    });
  });

  // ------------------------------------------------------------------- login
  describe('POST /api/v1/auth/login', () => {
    it('201: trả access_token + user (kèm permissions), đặt cookie refresh_token httpOnly, không lộ refresh token trong body', async () => {
      const res = await request(ctx.server)
        .post('/api/v1/auth/login')
        .send({ username: 'admin@test.vn', password: PASSWORD })
        .expect(201);
      expect(res.body.message).toBe('User login');
      const { data } = res.body;
      expect(typeof data.access_token).toBe('string');
      expect(data.refreshToken).toBeUndefined();
      expect(data.refresh_token).toBeUndefined();
      expect(data.user).toMatchObject({
        _id: base.users.admin.toString(),
        email: 'admin@test.vn',
        role: { _id: base.roles.admin.toString(), name: 'SUPER_ADMIN' },
      });
      expect(data.user.password).toBeUndefined();
      expect(Array.isArray(data.user.permissions)).toBe(true);
      expect(data.user.permissions.length).toBe(base.permissions.length);
      expect(data.user.permissions[0]).toEqual(
        expect.objectContaining({
          _id: expect.any(String),
          apiPath: expect.any(String),
          method: expect.any(String),
          module: expect.any(String),
        }),
      );

      const cookie = (res.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('refresh_token='));
      expect(cookie).toBeDefined();
      expect(cookie).toMatch(/HttpOnly/i);
      expect(cookie).toMatch(/SameSite=Lax/i); // dev/test: chạy được trên http://localhost
      expect(cookie).not.toMatch(/Secure/i);
      expect(cookie).toMatch(/Path=\//);
      expect(cookie).toMatch(/Max-Age=\d+/);
    });

    it('access token chứa role.name và company (FE cũ giải mã token để đọc)', async () => {
      const s = await login(ctx, 'hr@test.vn');
      const payload: any = ctx.app.get(JwtService).decode(s.token);
      expect(payload.role).toEqual({ _id: base.roles.hr.toString(), name: 'HR' });
      expect(payload.company).toEqual({ _id: base.companies.a.toString(), name: 'Công ty A' });
      expect(payload.email).toBe('hr@test.vn');
      expect(payload.password).toBeUndefined();
      expect(payload.exp - payload.iat).toBe(15 * 60); // JWT_ACCESS_EXPIRE=15m => đúng 900 giây
    });

    it('401: sai mật khẩu, email không tồn tại, thiếu thông tin', async () => {
      const wrong = await request(ctx.server)
        .post('/api/v1/auth/login')
        .send({ username: 'admin@test.vn', password: 'sai' })
        .expect(401);
      expect(wrong.body.message).toBe('Invalid Username/Password !');
      expect(wrong.headers['set-cookie']).toBeUndefined();
      await request(ctx.server)
        .post('/api/v1/auth/login')
        .send({ username: 'khongco@test.vn', password: PASSWORD })
        .expect(401);
      await request(ctx.server).post('/api/v1/auth/login').send({}).expect(401);
      await request(ctx.server).post('/api/v1/auth/login').send({ username: 'admin@test.vn' }).expect(401);
    });

    it('401 (không phải 500): cố tình gửi object để NoSQL injection', async () => {
      await request(ctx.server)
        .post('/api/v1/auth/login')
        .send({ username: { $ne: null }, password: { $ne: null } })
        .expect(401);
      await request(ctx.server)
        .post('/api/v1/auth/login')
        .send({ username: { $gt: '' }, password: PASSWORD })
        .expect(401);
    });
  });

  // ----------------------------------------------------------------- account
  describe('GET /api/v1/auth/account', () => {
    it('401: không có token (bản cũ cho qua rồi lỗi 500)', async () => {
      const res = await request(ctx.server).get('/api/v1/auth/account').expect(401);
      expect(res.body.statusCode).toBe(401);
    });

    it('401: token rác hoặc token hết hạn', async () => {
      await request(ctx.server).get('/api/v1/auth/account').set('Authorization', 'Bearer abc.def.ghi').expect(401);
      const expired = ctx.app
        .get(JwtService)
        .sign({ _id: base.users.admin.toString(), email: 'admin@test.vn' }, { expiresIn: -10 });
      await request(ctx.server).get('/api/v1/auth/account').set('Authorization', bearer(expired)).expect(401);
    });

    it('401: token ký bằng secret khác', async () => {
      const forged = new JwtService({ secret: 'secret-khac-hoan-toan-0123456789' }).sign({
        _id: base.users.admin.toString(),
        email: 'admin@test.vn',
        role: { _id: base.roles.admin.toString(), name: 'SUPER_ADMIN' },
      });
      await request(ctx.server).get('/api/v1/auth/account').set('Authorization', bearer(forged)).expect(401);
    });

    it('200: trả { user } kèm role, permissions, connected', async () => {
      const s = await login(ctx, 'user@test.vn');
      const res = await request(ctx.server)
        .get('/api/v1/auth/account')
        .set('Authorization', bearer(s.token))
        .expect(200);
      expect(res.body.data.user).toMatchObject({
        _id: base.users.user.toString(),
        email: 'user@test.vn',
        name: 'user',
        role: { _id: base.roles.user.toString(), name: 'NORMAL_USER' },
        permissions: [],
        connected: [],
      });
      expect(res.body.data.user.password).toBeUndefined();
      expect(res.body.data.user.sid).toBeUndefined();

      const admin = await login(ctx, 'admin@test.vn');
      const res2 = await request(ctx.server)
        .get('/api/v1/auth/account')
        .set('Authorization', bearer(admin.token))
        .expect(200);
      expect(res2.body.data.user.permissions.length).toBe(base.permissions.length);
    });

    it('401: tài khoản đã bị xoá nhưng token còn hạn', async () => {
      const id = new Types.ObjectId();
      await users().insertOne({
        _id: id,
        email: 'tam@test.vn',
        name: 'tam',
        password: 'x',
        role: base.roles.user,
        isActive: true,
      });
      const token = ctx.app.get(JwtService).sign({
        _id: id.toString(),
        email: 'tam@test.vn',
        role: { _id: base.roles.user.toString(), name: 'NORMAL_USER' },
      });
      await request(ctx.server).get('/api/v1/auth/account').set('Authorization', bearer(token)).expect(200);
      await users().deleteOne({ _id: id });
      await request(ctx.server).get('/api/v1/auth/account').set('Authorization', bearer(token)).expect(401);
    });
  });

  // ----------------------------------------------------------------- refresh
  describe('GET /api/v1/auth/refresh', () => {
    it('400 (không phải 401): không có cookie — và không gửi lệnh xoá cookie', async () => {
      const res = await request(ctx.server).get('/api/v1/auth/refresh').expect(400);
      expect(res.body.statusCode).toBe(400);
      expect(res.body.message).toContain('Không có refresh token');
      expect(res.headers['set-cookie']).toBeUndefined();
    });

    it('400: cookie rác => xoá cookie', async () => {
      const res = await request(ctx.server)
        .get('/api/v1/auth/refresh')
        .set('Cookie', 'refresh_token=abc.def.ghi')
        .expect(400);
      const cookie = (res.headers['set-cookie'] as unknown as string[])[0];
      expect(cookie).toMatch(/^refresh_token=;/);
      expect(cookie).toMatch(/Expires=Thu, 01 Jan 1970/);
    });

    it('400: refresh token ký bằng secret của access token', async () => {
      const fake = ctx.app.get(JwtService).sign({ _id: base.users.admin.toString(), sid: 'x', n: 0 });
      await request(ctx.server).get('/api/v1/auth/refresh').set('Cookie', `refresh_token=${fake}`).expect(400);
    });

    it('200: cấp access token mới + user đầy đủ (HR vẫn còn company sau khi refresh)', async () => {
      const s = await login(ctx, 'hr@test.vn');
      const res = await request(ctx.server).get('/api/v1/auth/refresh').set('Cookie', s.cookieHeader).expect(200);
      expect(res.body.message).toBe('Get User by refresh_token');
      expect(typeof res.body.data.access_token).toBe('string');
      expect(res.body.data.user).toMatchObject({
        _id: base.users.hr.toString(),
        email: 'hr@test.vn',
        role: { name: 'HR' },
        company: { _id: base.companies.a.toString(), name: 'Công ty A' },
      });
      expect(res.body.data.user.permissions.length).toBeGreaterThan(0);
      // access token mới dùng được
      await request(ctx.server)
        .get('/api/v1/auth/account')
        .set('Authorization', bearer(res.body.data.access_token))
        .expect(200);
    });

    it('token vừa cấp (< 10 giây) không bị xoay: cookie giữ nguyên', async () => {
      const s = await login(ctx, 'user@test.vn');
      const res = await request(ctx.server).get('/api/v1/auth/refresh').set('Cookie', s.cookieHeader).expect(200);
      expect(cookieHeader(res.headers['set-cookie'] as any)).toBe(s.cookieHeader);
    });

    it('xoay vòng: cookie mới khác cookie cũ; cookie cũ còn dùng được trong 30 giây ân hạn và nhận lại đúng cookie mới', async () => {
      await users().updateOne({ _id: base.users.user2 }, { $unset: { refreshSessions: 1 } });
      const s = await login(ctx, 'user2@test.vn');
      await ageSessions(base.users.user2, 60);

      const rotated = await request(ctx.server).get('/api/v1/auth/refresh').set('Cookie', s.cookieHeader).expect(200);
      const newCookie = cookieHeader(rotated.headers['set-cookie'] as any);
      expect(newCookie).toMatch(/^refresh_token=/);
      expect(newCookie).not.toBe(s.cookieHeader);
      const session = (await users().findOne({ _id: base.users.user2 })).refreshSessions[0];
      expect(session.n).toBe(1);

      // request song song còn mang cookie cũ (tab khác) => vẫn 200 và được trả cookie hiện hành
      const grace = await request(ctx.server).get('/api/v1/auth/refresh').set('Cookie', s.cookieHeader).expect(200);
      expect(cookieHeader(grace.headers['set-cookie'] as any)).toBe(newCookie);
      expect((await users().findOne({ _id: base.users.user2 })).refreshSessions[0].n).toBe(1);

      // cookie mới tiếp tục dùng bình thường
      await request(ctx.server).get('/api/v1/auth/refresh').set('Cookie', newCookie).expect(200);
    });

    it('cookie cũ bị dùng lại sau thời gian ân hạn => 400 và huỷ phiên đó (nghi bị đánh cắp)', async () => {
      await users().updateOne({ _id: base.users.user2 }, { $unset: { refreshSessions: 1 } });
      const s = await login(ctx, 'user2@test.vn');
      await ageSessions(base.users.user2, 60);
      const rotated = await request(ctx.server).get('/api/v1/auth/refresh').set('Cookie', s.cookieHeader).expect(200);
      const newCookie = cookieHeader(rotated.headers['set-cookie'] as any);
      await ageSessions(base.users.user2, 60); // quá 30 giây ân hạn

      const reuse = await request(ctx.server).get('/api/v1/auth/refresh').set('Cookie', s.cookieHeader).expect(400);
      expect(reuse.body.message).toContain('hết hiệu lực');
      expect((await users().findOne({ _id: base.users.user2 })).refreshSessions).toHaveLength(0);
      await request(ctx.server).get('/api/v1/auth/refresh').set('Cookie', newCookie).expect(400);
    });

    it('nhiều thiết bị: mỗi lần đăng nhập là một phiên riêng, đăng xuất máy này không ảnh hưởng máy kia', async () => {
      await users().updateOne({ _id: base.users.user2 }, { $unset: { refreshSessions: 1 } });
      const phone = await login(ctx, 'user2@test.vn');
      const laptop = await login(ctx, 'user2@test.vn');
      expect((await users().findOne({ _id: base.users.user2 })).refreshSessions).toHaveLength(2);

      await request(ctx.server).get('/api/v1/auth/refresh').set('Cookie', phone.cookieHeader).expect(200);
      await request(ctx.server).get('/api/v1/auth/refresh').set('Cookie', laptop.cookieHeader).expect(200);

      await request(ctx.server).post('/api/v1/auth/logout').set('Cookie', phone.cookieHeader).expect(201);
      await request(ctx.server).get('/api/v1/auth/refresh').set('Cookie', phone.cookieHeader).expect(400);
      await request(ctx.server).get('/api/v1/auth/refresh').set('Cookie', laptop.cookieHeader).expect(200);
    });

    it('giữ tối đa 10 phiên cho một tài khoản (phiên cũ nhất bị loại)', async () => {
      await users().updateOne({ _id: base.users.user2 }, { $unset: { refreshSessions: 1 } });
      for (let i = 0; i < 12; i++) await login(ctx, 'user2@test.vn');
      expect((await users().findOne({ _id: base.users.user2 })).refreshSessions).toHaveLength(10);
    });

    it('tương thích bản cũ: cookie dạng cũ (DB lưu nguyên token) được chuyển sang phiên mới', async () => {
      const tokens = ctx.app.get(TokenService);
      // token kiểu cũ: không có sid, ký bằng JWT_REFRESH_TOKEN_SECRET
      const legacy = new JwtService({ secret: process.env.JWT_REFRESH_TOKEN_SECRET }).sign(
        { sub: 'token login', iss: 'from server', _id: base.users.viewer.toString(), email: 'viewer@test.vn' },
        { expiresIn: 3600 },
      );
      expect(tokens.verifyRefresh(legacy).sid).toBeUndefined();
      await users().updateOne({ _id: base.users.viewer }, { $set: { refreshToken: legacy } });

      const res = await request(ctx.server)
        .get('/api/v1/auth/refresh')
        .set('Cookie', `refresh_token=${legacy}`)
        .expect(200);
      expect(res.body.data.user.email).toBe('viewer@test.vn');
      const after = await users().findOne({ _id: base.users.viewer });
      expect(after.refreshToken).toBeUndefined();
      expect(after.refreshSessions).toHaveLength(1);
      // token cũ không dùng lại được nữa, cookie mới thì được
      await request(ctx.server).get('/api/v1/auth/refresh').set('Cookie', `refresh_token=${legacy}`).expect(400);
      await request(ctx.server)
        .get('/api/v1/auth/refresh')
        .set('Cookie', cookieHeader(res.headers['set-cookie'] as any))
        .expect(200);
    });

    it('400: token dạng cũ không khớp DB', async () => {
      const legacy = new JwtService({ secret: process.env.JWT_REFRESH_TOKEN_SECRET }).sign(
        { _id: base.users.viewer.toString() },
        { expiresIn: 3600 },
      );
      await request(ctx.server).get('/api/v1/auth/refresh').set('Cookie', `refresh_token=${legacy}`).expect(400);
    });

    it('400: tài khoản bị khoá (isActive=false) hoặc đã xoá', async () => {
      const id = new Types.ObjectId();
      await users().insertOne({
        _id: id,
        email: 'tam2@test.vn',
        name: 'tam2',
        password: (await users().findOne({ _id: base.users.user })).password,
        role: base.roles.user,
        isActive: true,
      });
      const s = await login(ctx, 'tam2@test.vn');
      await users().updateOne({ _id: id }, { $set: { isActive: false } });
      await request(ctx.server).get('/api/v1/auth/refresh').set('Cookie', s.cookieHeader).expect(400);
      await users().deleteOne({ _id: id });
      await request(ctx.server).get('/api/v1/auth/refresh').set('Cookie', s.cookieHeader).expect(400);
    });

    it('GET /api/v1/auth/token (đường dẫn cũ) hoạt động giống /refresh', async () => {
      const s = await login(ctx, 'user@test.vn');
      const res = await request(ctx.server).get('/api/v1/auth/token').set('Cookie', s.cookieHeader).expect(200);
      expect(typeof res.body.data.access_token).toBe('string');
      await request(ctx.server).get('/api/v1/auth/token').expect(400);
    });
  });

  // ------------------------------------------------------------------ logout
  describe('POST /api/v1/auth/logout', () => {
    it('201 "ok": huỷ phiên, xoá cookie; refresh sau đó trả 400', async () => {
      const s = await login(ctx, 'user@test.vn');
      const res = await request(ctx.server)
        .post('/api/v1/auth/logout')
        .set('Authorization', bearer(s.token))
        .set('Cookie', s.cookieHeader)
        .expect(201);
      expect(res.body.data).toBe('ok');
      expect((res.headers['set-cookie'] as unknown as string[])[0]).toMatch(/^refresh_token=;/);
      await request(ctx.server).get('/api/v1/auth/refresh').set('Cookie', s.cookieHeader).expect(400);
    });

    it('201: chỉ có access token (không có cookie) vẫn huỷ đúng phiên', async () => {
      const s = await login(ctx, 'user@test.vn');
      await request(ctx.server).post('/api/v1/auth/logout').set('Authorization', bearer(s.token)).expect(201);
      await request(ctx.server).get('/api/v1/auth/refresh').set('Cookie', s.cookieHeader).expect(400);
    });

    it('201: không đăng nhập gọi logout vẫn không lỗi (không kẹt vòng lặp 401)', async () => {
      const res = await request(ctx.server).post('/api/v1/auth/logout').expect(201);
      expect(res.body.data).toBe('ok');
    });
  });

  // ------------------------------------------------------ forgot / reset
  describe('POST /api/v1/auth/forgot-password + reset-password', () => {
    it('200 cho cả email có và không tồn tại (không lộ email); chỉ email có thật mới được gửi mã', async () => {
      sendMail.mockClear();
      const unknown = await request(ctx.server)
        .post('/api/v1/auth/forgot-password')
        .send({ email: 'khongco@test.vn' })
        .expect(200);
      expect(sendMail).not.toHaveBeenCalled();
      const known = await request(ctx.server)
        .post('/api/v1/auth/forgot-password')
        .send({ email: 'user2@test.vn' })
        .expect(200);
      expect(known.body.data.message).toBe(unknown.body.data.message);
      expect(sendMail).toHaveBeenCalledTimes(1);
      expect(lastMailContext().activationCode).toMatch(/^\d{6}$/);
      // DB chỉ lưu hash của mã
      const doc = await users().findOne({ _id: base.users.user2 });
      expect(doc.resetCode).not.toBe(lastMailContext().activationCode);
      expect(doc.resetCode).toMatch(/^\$2/);
    });

    it('400: email sai định dạng, mã không đủ 6 số, mật khẩu ngắn', async () => {
      await request(ctx.server).post('/api/v1/auth/forgot-password').send({ email: 'sai' }).expect(400);
      await request(ctx.server)
        .post('/api/v1/auth/reset-password')
        .send({ email: 'user2@test.vn', code: '12', password: 'matkhaumoi' })
        .expect(400);
      await request(ctx.server)
        .post('/api/v1/auth/reset-password')
        .send({ email: 'user2@test.vn', code: '123456', password: '123' })
        .expect(400);
    });

    it('400: mã sai; 200: mã đúng => đổi mật khẩu, đăng xuất mọi thiết bị, mã không dùng lại được', async () => {
      const before = await login(ctx, 'user2@test.vn');
      await request(ctx.server).post('/api/v1/auth/forgot-password').send({ email: 'user2@test.vn' }).expect(200);
      const code = lastMailContext().activationCode;
      const wrong = code === '000000' ? '111111' : '000000';

      await request(ctx.server)
        .post('/api/v1/auth/reset-password')
        .send({ email: 'user2@test.vn', code: wrong, password: 'matkhaumoi' })
        .expect(400);
      await request(ctx.server)
        .post('/api/v1/auth/reset-password')
        .send({ email: 'khongco@test.vn', code, password: 'matkhaumoi' })
        .expect(400);

      const ok = await request(ctx.server)
        .post('/api/v1/auth/reset-password')
        .send({ email: 'user2@test.vn', code, password: 'matkhaumoi' })
        .expect(200);
      expect(ok.body.data.message).toContain('thành công');

      await request(ctx.server)
        .post('/api/v1/auth/login')
        .send({ username: 'user2@test.vn', password: PASSWORD })
        .expect(401);
      await login(ctx, 'user2@test.vn', 'matkhaumoi');
      await request(ctx.server).get('/api/v1/auth/refresh').set('Cookie', before.cookieHeader).expect(400);
      await request(ctx.server)
        .post('/api/v1/auth/reset-password')
        .send({ email: 'user2@test.vn', code, password: 'matkhaukhac' })
        .expect(400);
    });

    it('mã đặt lại hết hạn sau 15 phút', async () => {
      await request(ctx.server).post('/api/v1/auth/forgot-password').send({ email: 'user2@test.vn' }).expect(200);
      const code = lastMailContext().activationCode;
      await users().updateOne({ _id: base.users.user2 }, { $set: { resetCodeExpiredAt: new Date(Date.now() - 1000) } });
      await request(ctx.server)
        .post('/api/v1/auth/reset-password')
        .send({ email: 'user2@test.vn', code, password: 'matkhaumoi2' })
        .expect(400);
    });
  });

  // ------------------------------------------------------------------ google
  describe('Google OAuth khi chưa cấu hình', () => {
    it.each(['/api/v1/auth/google/login', '/api/v1/auth/google', '/api/v1/auth/google/callback?code=x'])(
      '503 thay vì làm sập server: %s',
      async (url) => {
        const res = await request(ctx.server).get(url).expect(503);
        expect(res.body.message).toContain('chưa được cấu hình');
      },
    );
  });

  // ------------------------------------------------------ cookie production
  describe('Cấu hình cookie theo môi trường', () => {
    const make = (env: Record<string, string>) =>
      new AuthService(null, null, { get: (k: string) => env[k] } as any, null, { refreshTtlMs: () => 1000 } as any);

    it('production: HttpOnly + Secure + SameSite=None', () => {
      expect(make({ NODE_ENV: 'production' }).cookieOptions(1000)).toMatchObject({
        httpOnly: true,
        secure: true,
        sameSite: 'none',
        path: '/',
        maxAge: 1000,
      });
    });

    it('production cùng site: COOKIE_SAMESITE=lax vẫn Secure; COOKIE_DOMAIN được áp dụng', () => {
      expect(
        make({ NODE_ENV: 'production', COOKIE_SAMESITE: 'lax', COOKIE_DOMAIN: '.webtimviec.online' }).cookieOptions(),
      ).toMatchObject({ httpOnly: true, secure: true, sameSite: 'lax', domain: '.webtimviec.online' });
    });

    it('dev: SameSite=Lax, không Secure; SameSite=None luôn ép Secure', () => {
      expect(make({ NODE_ENV: 'development' }).cookieOptions()).toMatchObject({
        httpOnly: true,
        secure: false,
        sameSite: 'lax',
      });
      expect(
        make({ NODE_ENV: 'development', COOKIE_SAMESITE: 'none', COOKIE_SECURE: 'false' }).cookieOptions(),
      ).toMatchObject({
        secure: true,
        sameSite: 'none',
      });
    });
  });
});
