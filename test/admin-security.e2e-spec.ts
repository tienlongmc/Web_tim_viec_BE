import { MailerService } from '@nestjs-modules/mailer';
import { Types } from 'mongoose';
import { appName, mailFrom } from 'src/config/brand';
import {
  BaseData,
  bearer,
  closeTestApp,
  createTestApp,
  insertJob,
  login,
  request,
  seedBase,
  Session,
  TestCtx,
} from './helpers';

describe('Roles, Permissions, Subscribers, Mail, Management', () => {
  let ctx: TestCtx;
  let base: BaseData;
  let admin: Session;
  let hr: Session;
  let user: Session;

  beforeAll(async () => {
    ctx = await createTestApp();
    base = await seedBase(ctx);
    [admin, hr, user] = await Promise.all(['admin@test.vn', 'hr@test.vn', 'user@test.vn'].map((e) => login(ctx, e)));
  });
  afterAll(() => closeTestApp(ctx));

  // ================================================================ permissions
  describe('Permissions', () => {
    let permId: string;

    it('GET /permissions: admin 200 (pageSize tới 500 cho trang phân quyền); ứng viên 403; khách 401', async () => {
      const res = await request(ctx.server)
        .get('/api/v1/permissions?current=1&pageSize=500')
        .set('Authorization', bearer(admin.token))
        .expect(200);
      expect(res.body.data.meta.total).toBe(base.permissions.length);
      expect(res.body.data.result.length).toBe(base.permissions.length);
      await request(ctx.server).get('/api/v1/permissions').set('Authorization', bearer(user.token)).expect(403);
      await request(ctx.server).get('/api/v1/permissions').expect(401);
    });

    it('POST /permissions: 201; 400 trùng apiPath+method; 400 method/apiPath sai', async () => {
      const body = { name: 'Xem báo cáo', apiPath: '/api/v1/reports', method: 'get', module: 'REPORTS' };
      const res = await request(ctx.server)
        .post('/api/v1/permissions')
        .set('Authorization', bearer(admin.token))
        .send(body)
        .expect(201);
      permId = res.body.data._id;
      const doc = await ctx.conn.db.collection('permissions').findOne({ _id: new Types.ObjectId(permId) });
      expect(doc.method).toBe('GET');
      await request(ctx.server)
        .post('/api/v1/permissions')
        .set('Authorization', bearer(admin.token))
        .send(body)
        .expect(400);
      await request(ctx.server)
        .post('/api/v1/permissions')
        .set('Authorization', bearer(admin.token))
        .send({ ...body, method: 'HACK', apiPath: '/x' })
        .expect(400);
      await request(ctx.server)
        .post('/api/v1/permissions')
        .set('Authorization', bearer(admin.token))
        .send({ ...body, apiPath: 'javascript:alert(1)', method: 'POST' })
        .expect(400);
      await request(ctx.server)
        .post('/api/v1/permissions')
        .set('Authorization', bearer(hr.token))
        .send(body)
        .expect(403);
    });

    it('GET/PATCH/DELETE /permissions/:id', async () => {
      const one = await request(ctx.server)
        .get(`/api/v1/permissions/${permId}`)
        .set('Authorization', bearer(admin.token))
        .expect(200);
      expect(one.body.data.apiPath).toBe('/api/v1/reports');
      await request(ctx.server)
        .patch(`/api/v1/permissions/${permId}`)
        .set('Authorization', bearer(admin.token))
        .send({ name: 'Báo cáo' })
        .expect(200);
      const after = await ctx.conn.db.collection('permissions').findOne({ _id: new Types.ObjectId(permId) });
      expect(after.name).toBe('Báo cáo');
      expect(after.apiPath).toBe('/api/v1/reports'); // trường không gửi giữ nguyên
      await request(ctx.server)
        .get(`/api/v1/permissions/${new Types.ObjectId()}`)
        .set('Authorization', bearer(admin.token))
        .expect(404);
      await request(ctx.server)
        .patch(`/api/v1/permissions/${new Types.ObjectId()}`)
        .set('Authorization', bearer(admin.token))
        .send({ name: 'x' })
        .expect(404);
      await request(ctx.server)
        .delete(`/api/v1/permissions/${permId}`)
        .set('Authorization', bearer(admin.token))
        .expect(200);
      await request(ctx.server)
        .get(`/api/v1/permissions/${permId}`)
        .set('Authorization', bearer(admin.token))
        .expect(404);
    });
  });

  // ====================================================================== roles
  describe('Roles', () => {
    let roleId: string;

    it('POST /roles: 201; 400 trùng tên; 400 permissions không phải mongoId; 403 HR', async () => {
      const perm = base.permissions[0]._id.toString();
      const body = { name: 'MODERATOR', description: 'Kiểm duyệt', isActive: true, permissions: [perm] };
      const res = await request(ctx.server)
        .post('/api/v1/roles')
        .set('Authorization', bearer(admin.token))
        .send(body)
        .expect(201);
      roleId = res.body.data._id;
      await request(ctx.server).post('/api/v1/roles').set('Authorization', bearer(admin.token)).send(body).expect(400);
      await request(ctx.server)
        .post('/api/v1/roles')
        .set('Authorization', bearer(admin.token))
        .send({ ...body, name: 'X', permissions: ['abc'] })
        .expect(400);
      await request(ctx.server)
        .post('/api/v1/roles')
        .set('Authorization', bearer(hr.token))
        .send({ ...body, name: 'Y' })
        .expect(403);
      await request(ctx.server)
        .post('/api/v1/roles')
        .send({ ...body, name: 'Z' })
        .expect(401);
    });

    it('GET /roles danh sách + GET /roles/:id kèm permissions đã populate', async () => {
      const list = await request(ctx.server)
        .get('/api/v1/roles?current=1&pageSize=10')
        .set('Authorization', bearer(admin.token))
        .expect(200);
      expect(list.body.data.meta.total).toBe(5);
      const one = await request(ctx.server)
        .get(`/api/v1/roles/${roleId}`)
        .set('Authorization', bearer(admin.token))
        .expect(200);
      expect(one.body.data.permissions[0]).toEqual(
        expect.objectContaining({ apiPath: expect.any(String), method: expect.any(String) }),
      );
      await request(ctx.server)
        .get(`/api/v1/roles/${new Types.ObjectId()}`)
        .set('Authorization', bearer(admin.token))
        .expect(404);
    });

    it('PATCH /roles/:id: cập nhật quyền có hiệu lực ngay (cache quyền được xoá)', async () => {
      // NORMAL_USER chưa có quyền GET /permissions
      await request(ctx.server).get('/api/v1/permissions').set('Authorization', bearer(user.token)).expect(403);
      const getPerm = base.permissions.find((p: any) => p.method === 'GET' && p.apiPath === '/api/v1/permissions');
      await request(ctx.server)
        .patch(`/api/v1/roles/${base.roles.user}`)
        .set('Authorization', bearer(admin.token))
        .send({ permissions: [getPerm._id.toString()] })
        .expect(200);
      await request(ctx.server).get('/api/v1/permissions').set('Authorization', bearer(user.token)).expect(200);
      const role = await ctx.conn.db.collection('roles').findOne({ _id: base.roles.user });
      expect(role.name).toBe('NORMAL_USER'); // trường không gửi giữ nguyên
      await request(ctx.server)
        .patch(`/api/v1/roles/${base.roles.user}`)
        .set('Authorization', bearer(admin.token))
        .send({ permissions: [] })
        .expect(200);
      await request(ctx.server).get('/api/v1/permissions').set('Authorization', bearer(user.token)).expect(403);
      await request(ctx.server)
        .patch(`/api/v1/roles/${roleId}`)
        .set('Authorization', bearer(admin.token))
        .send({ name: 'HR' })
        .expect(400);
    });

    it('DELETE /roles/:id: không xoá được SUPER_ADMIN; xoá role thường', async () => {
      await request(ctx.server)
        .delete(`/api/v1/roles/${base.roles.admin}`)
        .set('Authorization', bearer(admin.token))
        .expect(400);
      await request(ctx.server).delete(`/api/v1/roles/${roleId}`).set('Authorization', bearer(admin.token)).expect(200);
      await request(ctx.server).get(`/api/v1/roles/${roleId}`).set('Authorization', bearer(admin.token)).expect(404);
      await request(ctx.server)
        .delete(`/api/v1/roles/${new Types.ObjectId()}`)
        .set('Authorization', bearer(admin.token))
        .expect(404);
    });
  });

  // ================================================================ subscribers
  describe('Subscribers', () => {
    let subId: string;

    it('PATCH /subscribers: người dùng tự đăng ký nhận tin theo kỹ năng (upsert theo email tài khoản)', async () => {
      const r1 = await request(ctx.server)
        .patch('/api/v1/subscribers')
        .set('Authorization', bearer(user.token))
        .send({ skills: ['REACT.JS'], email: 'someone-else@test.vn' })
        .expect(200);
      expect(r1.body.data.email).toBe('user@test.vn'); // không đăng ký hộ email khác
      await request(ctx.server)
        .patch('/api/v1/subscribers')
        .set('Authorization', bearer(user.token))
        .send({ skills: ['JAVA', 'GO'] })
        .expect(200);
      const skills = await request(ctx.server)
        .post('/api/v1/subscribers/skills')
        .set('Authorization', bearer(user.token))
        .expect(201);
      expect(skills.body.data.skills).toEqual(['JAVA', 'GO']);
      expect(await ctx.conn.db.collection('subscribers').countDocuments({ email: 'user@test.vn' })).toBe(1);
      await request(ctx.server)
        .patch('/api/v1/subscribers')
        .set('Authorization', bearer(user.token))
        .send({ skills: 'JAVA' })
        .expect(400);
      await request(ctx.server).patch('/api/v1/subscribers').send({ skills: [] }).expect(401);
    });

    it('POST /subscribers/skills khi chưa đăng ký: data null, không lỗi', async () => {
      const r = await request(ctx.server)
        .post('/api/v1/subscribers/skills')
        .set('Authorization', bearer(hr.token))
        .expect(201);
      expect(r.body.data ?? null).toBeNull();
    });

    it('POST /subscribers (admin): 201; 400 email trùng / sai định dạng; 403 ứng viên', async () => {
      const body = { email: 'sub@test.vn', name: 'Sub', skills: ['JAVA'] };
      const r = await request(ctx.server)
        .post('/api/v1/subscribers')
        .set('Authorization', bearer(admin.token))
        .send(body)
        .expect(201);
      subId = r.body.data._id;
      await request(ctx.server)
        .post('/api/v1/subscribers')
        .set('Authorization', bearer(admin.token))
        .send(body)
        .expect(400);
      await request(ctx.server)
        .post('/api/v1/subscribers')
        .set('Authorization', bearer(admin.token))
        .send({ ...body, email: 'x' })
        .expect(400);
      await request(ctx.server)
        .post('/api/v1/subscribers')
        .set('Authorization', bearer(user.token))
        .send({ ...body, email: 'a@b.vn' })
        .expect(403);
    });

    it('GET /subscribers, GET/DELETE /subscribers/:id (admin); ứng viên 403', async () => {
      const list = await request(ctx.server)
        .get('/api/v1/subscribers')
        .set('Authorization', bearer(admin.token))
        .expect(200);
      expect(list.body.data.meta.total).toBe(2);
      await request(ctx.server).get('/api/v1/subscribers').set('Authorization', bearer(user.token)).expect(403);
      await request(ctx.server)
        .get(`/api/v1/subscribers/${subId}`)
        .set('Authorization', bearer(admin.token))
        .expect(200);
      await request(ctx.server)
        .get(`/api/v1/subscribers/${new Types.ObjectId()}`)
        .set('Authorization', bearer(admin.token))
        .expect(404);
      await request(ctx.server)
        .delete(`/api/v1/subscribers/${subId}`)
        .set('Authorization', bearer(admin.token))
        .expect(200);
      await request(ctx.server)
        .get(`/api/v1/subscribers/${subId}`)
        .set('Authorization', bearer(admin.token))
        .expect(404);
    });
  });

  // ======================================================================= mail
  describe('Mail', () => {
    it('GET /mail: khách 401, ứng viên 403 (trước đây công khai => ai cũng kích hoạt gửi mail hàng loạt)', async () => {
      await request(ctx.server).get('/api/v1/mail').expect(401);
      await request(ctx.server).get('/api/v1/mail').set('Authorization', bearer(user.token)).expect(403);
    });

    it('GET /mail: admin gửi digest cho người đăng ký có job phù hợp (transport giả, không gửi thật)', async () => {
      await insertJob(ctx, base.companies.a, { name: 'Java Senior', skills: ['JAVA'] });
      const sendMail = jest.spyOn(ctx.app.get(MailerService), 'sendMail');
      try {
        const r = await request(ctx.server).get('/api/v1/mail').set('Authorization', bearer(admin.token)).expect(200);
        expect(r.body.data.sent).toBe(1);
        // Email digest mang thương hiệu JobHive, màu #E11D48, không còn tên/màu cũ
        const call = sendMail.mock.calls[0][0];
        expect(call.from).toContain('JobHive');
        expect(call.subject).toContain('JobHive');
        const html: string = JSON.parse((await sendMail.mock.results[0].value).message).html;
        expect(html).toContain('Java Senior');
        expect(html).toContain('Đội ngũ JobHive');
        expect(html).toContain('#E11D48');
        expect(html).not.toMatch(/TOP HI|Tiến Long|#ea1e30/i);
      } finally {
        sendMail.mockRestore();
      }
    });
  });

  // ================================================================= management
  describe('Management', () => {
    it('GET /management: admin có tổng; HR chỉ số liệu công ty mình; ứng viên 403; khách 401', async () => {
      const a = await request(ctx.server)
        .get('/api/v1/management')
        .set('Authorization', bearer(admin.token))
        .expect(200);
      expect(a.body.data).toEqual(
        expect.objectContaining({
          totalUsers: expect.any(Number),
          totalCompanies: 2,
          totalJobs: expect.any(Number),
          totalResumes: 0,
        }),
      );
      const h = await request(ctx.server).get('/api/v1/management').set('Authorization', bearer(hr.token)).expect(200);
      expect(h.body.data).toEqual({ totalJobs: 1, totalResumes: 0 });
      await request(ctx.server).get('/api/v1/management').set('Authorization', bearer(user.token)).expect(403);
      await request(ctx.server).get('/api/v1/management').expect(401);
    });
  });
});

describe('Bảo mật chung (helmet, CORS, lỗi, body, rate limit)', () => {
  let ctx: TestCtx;

  beforeAll(async () => {
    ctx = await createTestApp();
    await seedBase(ctx);
  });
  afterAll(() => closeTestApp(ctx));

  it('header bảo mật (helmet), không có x-powered-by, API không cache', async () => {
    const r = await request(ctx.server).get('/api/v1/jobs').expect(200);
    expect(r.headers['x-powered-by']).toBeUndefined();
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['strict-transport-security']).toBeDefined();
    expect(r.headers['cache-control']).toBe('no-store');
  });

  it('nén gzip khi response lớn', async () => {
    for (let i = 0; i < 20; i++)
      await insertJob(ctx, new Types.ObjectId(), { name: `Job số ${i} rất dài để có response lớn` });
    ctx.cache.invalidate('');
    const r = await request(ctx.server).get('/api/v1/jobs?pageSize=20').set('Accept-Encoding', 'gzip').expect(200);
    expect(r.headers['content-encoding']).toBe('gzip');
  });

  it('CORS: origin trong CORS_ORIGINS (kể cả wildcard) được phép kèm credentials; origin lạ bị từ chối', async () => {
    const ok = await request(ctx.server)
      .options('/api/v1/auth/login')
      .set('Origin', 'https://webtimviec.test')
      .set('Access-Control-Request-Method', 'POST');
    expect(ok.status).toBe(204);
    expect(ok.headers['access-control-allow-origin']).toBe('https://webtimviec.test');
    expect(ok.headers['access-control-allow-credentials']).toBe('true');
    const wild = await request(ctx.server).get('/api/v1/jobs').set('Origin', 'https://pr-12.preview.test');
    expect(wild.headers['access-control-allow-origin']).toBe('https://pr-12.preview.test');
    const bad = await request(ctx.server).get('/api/v1/jobs').set('Origin', 'https://evil.example');
    expect(bad.headers['access-control-allow-origin']).toBeUndefined();
    const sneaky = await request(ctx.server).get('/api/v1/jobs').set('Origin', 'https://webtimviec.test.evil.example');
    expect(sneaky.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('JSON hỏng => 400 gọn, không lộ stack; body quá lớn => 413', async () => {
    const r = await request(ctx.server)
      .post('/api/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"username":');
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.body)).not.toMatch(/at .*\.js|node_modules|stack/i);
    const big = await request(ctx.server)
      .post('/api/v1/auth/register')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ name: 'x'.repeat(2 * 1024 * 1024) }));
    expect(big.status).toBe(413);
  });

  it('NoSQL injection qua query/body bị vô hiệu ($ bị xoá)', async () => {
    const r = await request(ctx.server).get('/api/v1/jobs?isActive[$ne]=true');
    expect(r.status).toBeLessThan(500);
    const login = await request(ctx.server)
      .post('/api/v1/auth/login')
      .send({ username: { $gt: '' }, password: { $gt: '' } });
    expect(login.status).toBe(401);
  });
});

describe('Rate limit (THROTTLE_ENABLED=true)', () => {
  let ctx: TestCtx;
  const prev = process.env.THROTTLE_ENABLED;

  beforeAll(async () => {
    process.env.THROTTLE_ENABLED = 'true';
    ctx = await createTestApp();
    await seedBase(ctx);
  });
  afterAll(async () => {
    process.env.THROTTLE_ENABLED = prev;
    await closeTestApp(ctx);
  });

  it('đăng nhập sai liên tục: quá 10 lần/phút/IP => 429 với thông báo tiếng Việt', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) {
      const r = await request(ctx.server)
        .post('/api/v1/auth/login')
        .send({ username: 'user@test.vn', password: 'sai' });
      statuses.push(r.status);
      if (r.status === 429) expect(r.body.message).toMatch(/quá nhanh/);
    }
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(statuses.slice(10)).toEqual([429, 429]);
  });

  it('quên mật khẩu: quá 3 lần/phút => 429', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) {
      const r = await request(ctx.server).post('/api/v1/auth/forgot-password').send({ email: 'user@test.vn' });
      statuses.push(r.status);
    }
    expect(statuses[3]).toBe(429);
  });

  it('giới hạn riêng từng route: bị chặn ở login không ảnh hưởng xem danh sách job', async () => {
    await request(ctx.server).get('/api/v1/jobs').expect(200);
  });
});

describe('Thương hiệu (APP_NAME)', () => {
  const old = process.env.APP_NAME;
  afterEach(() => {
    if (old === undefined) delete process.env.APP_NAME;
    else process.env.APP_NAME = old;
  });

  it('mặc định JobHive; APP_NAME ghi đè được; ký tự nguy hiểm cho header email bị bỏ', () => {
    delete process.env.APP_NAME;
    expect(appName()).toBe('JobHive');
    expect(mailFrom()).toBe('"JobHive" <no-reply@example.com>');
    expect(mailFrom('  ')).toBe('"JobHive" <no-reply@example.com>');
    expect(mailFrom('"Tuyển dụng" <hr@jobhive.vn>')).toBe('"Tuyển dụng" <hr@jobhive.vn>');
    process.env.APP_NAME = 'JobHive Beta';
    expect(appName()).toBe('JobHive Beta');
    process.env.APP_NAME = 'Evil"\r\nBcc: x@y.z <a>';
    expect(appName()).toBe('EvilBcc: x@y.z a');
    expect(mailFrom()).not.toMatch(/[\r\n]/);
  });
});
