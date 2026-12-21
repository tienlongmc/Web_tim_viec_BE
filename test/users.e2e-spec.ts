import { Types } from 'mongoose';
import {
  BaseData,
  bearer,
  closeTestApp,
  createTestApp,
  insertJob,
  login,
  PASSWORD,
  request,
  seedBase,
  Session,
  TestCtx,
} from './helpers';

const SECRET_FIELDS = [
  'password',
  'refreshSessions',
  'refreshToken',
  'codeId',
  'resetCode',
  'savedJobs',
  'codeAttempts',
];
const expectNoSecrets = (obj: any) => SECRET_FIELDS.forEach((f) => expect(obj).not.toHaveProperty(f));

describe('Users', () => {
  let ctx: TestCtx;
  let base: BaseData;
  let admin: Session;
  let hr: Session;
  let user: Session;
  let user2: Session;
  let viewer: Session;
  const users = () => ctx.conn.db.collection('users');

  const newUser = (over: Record<string, any> = {}) => ({
    name: 'Người Dùng Mới',
    email: `nd${Date.now()}${Math.floor(Math.random() * 1e6)}@test.vn`,
    password: 'matkhau123',
    age: 30,
    gender: 'FEMALE',
    address: 'Hà Nội',
    role: base.roles.user.toString(),
    ...over,
  });

  beforeAll(async () => {
    ctx = await createTestApp();
    base = await seedBase(ctx);
    [admin, hr, user, user2, viewer] = await Promise.all(
      ['admin@test.vn', 'hr@test.vn', 'user@test.vn', 'user2@test.vn', 'viewer@test.vn'].map((e) => login(ctx, e)),
    );
  });
  afterAll(() => closeTestApp(ctx));

  // ------------------------------------------------------------------ create
  describe('POST /api/v1/users (và đường dẫn cũ /users/post_user)', () => {
    it('201: admin tạo user; mật khẩu được hash; user mới đăng nhập được ngay', async () => {
      const body = newUser({
        company: { _id: base.companies.a.toString(), name: 'Công ty A' },
        role: base.roles.hr.toString(),
      });
      const res = await request(ctx.server)
        .post('/api/v1/users')
        .set('Authorization', bearer(admin.token))
        .send(body)
        .expect(201);
      expect(res.body.message).toBe('create a new User');
      expect(res.body.data._id).toMatch(/^[0-9a-f]{24}$/);
      expect(res.body.data.createdAt).toBeDefined();
      expect(res.body.data.password).toBeUndefined();

      const doc = await users().findOne({ email: body.email });
      expect(doc.password).toMatch(/^\$2/);
      expect(doc.isActive).toBe(true);
      expect(doc.company).toEqual({ _id: base.companies.a.toString(), name: 'Công ty A' });
      expect(doc.createdBy.email).toBe('admin@test.vn');
      const s = await login(ctx, body.email, body.password);
      expect(s.user.role.name).toBe('HR');
    });

    it('201: không bắt buộc company; đường dẫn cũ post_user vẫn dùng được', async () => {
      await request(ctx.server)
        .post('/api/v1/users')
        .set('Authorization', bearer(admin.token))
        .send(newUser())
        .expect(201);
      const res = await request(ctx.server)
        .post('/api/v1/users/post_user')
        .set('Authorization', bearer(admin.token))
        .send(newUser())
        .expect(201);
      expect(res.body.data._id).toBeDefined();
    });

    it('401: chưa đăng nhập (bản cũ cho qua)', async () => {
      await request(ctx.server).post('/api/v1/users').send(newUser()).expect(401);
      await request(ctx.server).post('/api/v1/users/post_user').send(newUser()).expect(401);
    });

    it('403: ứng viên và HR không có quyền tạo user', async () => {
      const res = await request(ctx.server)
        .post('/api/v1/users')
        .set('Authorization', bearer(user.token))
        .send(newUser())
        .expect(403);
      expect(res.body.statusCode).toBe(403);
      await request(ctx.server)
        .post('/api/v1/users')
        .set('Authorization', bearer(hr.token))
        .send(newUser())
        .expect(403);
    });

    it('400: email trùng', async () => {
      const res = await request(ctx.server)
        .post('/api/v1/users')
        .set('Authorization', bearer(admin.token))
        .send(newUser({ email: 'user@test.vn' }))
        .expect(400);
      expect(res.body.message).toContain('đã tồn tại');
    });

    it('400: dữ liệu sai (role không phải id, mật khẩu ngắn, thiếu tên, company thiếu _id, có trường lạ)', async () => {
      const send = (body: any) =>
        request(ctx.server).post('/api/v1/users').set('Authorization', bearer(admin.token)).send(body).expect(400);
      expect((await send(newUser({ role: 'admin' }))).body.message.join(' ')).toContain('Role phải là kiểu mongoId');
      expect((await send(newUser({ password: '123' }))).body.message.join(' ')).toContain('Password tối thiểu 6 ký tự');
      expect((await send(newUser({ name: undefined }))).body.message.join(' ')).toContain('Name không được để trống');
      await send(newUser({ company: { name: 'Thiếu id' } }));
      expect((await send(newUser({ isAdmin: true }))).body.message.join(' ')).toContain('should not exist');
    });
  });

  // -------------------------------------------------------------------- list
  describe('GET /api/v1/users', () => {
    it('200: admin lấy danh sách có meta phân trang; không bao giờ lộ mật khẩu hay trường bí mật', async () => {
      const res = await request(ctx.server)
        .get('/api/v1/users?current=1&pageSize=5')
        .set('Authorization', bearer(admin.token))
        .expect(200);
      expect(res.body.message).toBe('Fetch user with pagination');
      const { meta, result } = res.body.data;
      expect(meta).toEqual({ current: 1, pageSize: 5, pages: Math.ceil(meta.total / 5), total: expect.any(Number) });
      expect(meta.total).toBeGreaterThanOrEqual(6);
      expect(result).toHaveLength(5);
      result.forEach(expectNoSecrets);
    });

    it('phân trang: trang 2 khác trang 1; pageSize bị giới hạn 100; mặc định 10; tham số rác dùng mặc định', async () => {
      const get = (q: string) =>
        request(ctx.server).get(`/api/v1/users?${q}`).set('Authorization', bearer(admin.token)).expect(200);
      const p1 = (await get('current=1&pageSize=2&sort=email')).body.data;
      const p2 = (await get('current=2&pageSize=2&sort=email')).body.data;
      expect(p1.result.map((u: any) => u.email)).not.toEqual(p2.result.map((u: any) => u.email));
      expect(p2.meta.current).toBe(2);
      expect((await get('pageSize=100000')).body.data.meta.pageSize).toBe(100);
      expect((await get('')).body.data.meta).toMatchObject({ current: 1, pageSize: 10 });
      expect((await get('current=abc&pageSize=-5')).body.data.meta).toMatchObject({ current: 1, pageSize: 1 });
    });

    it('lọc và sắp xếp như FE gửi: email=/admin/i, sort=-email, populate=role&fields=role._id, role.name', async () => {
      const res = await request(ctx.server)
        .get(
          '/api/v1/users?current=1&pageSize=10&email=/ADMIN/i&sort=-updatedAt&populate=role&fields=role._id, role.name',
        )
        .set('Authorization', bearer(admin.token))
        .expect(200);
      const { result } = res.body.data;
      expect(result).toHaveLength(1);
      expect(result[0].email).toBe('admin@test.vn');
      expect(result[0].role).toEqual({ _id: base.roles.admin.toString(), name: 'SUPER_ADMIN' });
      expectNoSecrets(result[0]);

      const sorted = await request(ctx.server)
        .get('/api/v1/users?sort=-email&pageSize=100')
        .set('Authorization', bearer(admin.token))
        .expect(200);
      const emails = sorted.body.data.result.map((u: any) => u.email);
      expect(emails).toEqual([...emails].sort().reverse());
    });

    it('chống dò dữ liệu / NoSQL injection qua query string', async () => {
      const get = (q: string) =>
        request(ctx.server).get(`/api/v1/users?${q}`).set('Authorization', bearer(admin.token)).expect(200);
      const total = (await get('pageSize=1')).body.data.meta.total;
      // lọc theo trường bí mật bị bỏ qua (không dùng được để dò hash mật khẩu)
      expect((await get('pageSize=1&password=/^\\$2/i')).body.data.meta.total).toBe(total);
      expect((await get('pageSize=1&password=khong-khop')).body.data.meta.total).toBe(total);
      // tham số filter JSON tuỳ ý và toán tử $where bị loại
      expect(
        (await get(`pageSize=1&filter=${encodeURIComponent('{"$where":"sleep(5000)"}')}`)).body.data.meta.total,
      ).toBe(total);
      expect((await get('pageSize=1&$where=sleep(5000)')).body.data.meta.total).toBe(total);
      expect((await get('pageSize=1&email[$ne]=x')).body.data.meta.total).toBeLessThanOrEqual(total);
      // xin thẳng trường bí mật cũng không được trả
      const picked = (await get(`pageSize=3&fields=${encodeURIComponent('email,password,refreshSessions')}`)).body.data
        .result;
      picked.forEach((u: any) => {
        expect(u.email).toBeDefined();
        expectNoSecrets(u);
      });
      const json = (await get(`pageSize=3&fields=${encodeURIComponent('{"password":1,"email":1}')}`)).body.data.result;
      json.forEach(expectNoSecrets);
      // chỉ populate đường dẫn cho phép
      const pop = (await get('pageSize=3&populate=connected,role')).body.data.result;
      pop.forEach((u: any) => expect(typeof u.role === 'object').toBe(true));
    });

    it('ký tự đặc biệt trong ô tìm kiếm (C++, dấu ngoặc) không gây lỗi 500', async () => {
      const res = await request(ctx.server)
        .get(`/api/v1/users?name=${encodeURIComponent('/C++ (dev) [x]/i')}`)
        .set('Authorization', bearer(admin.token))
        .expect(200);
      expect(res.body.data.result).toEqual([]);
    });

    it('role có permission GET /api/v1/users thì xem được; ứng viên 403; khách 401', async () => {
      await request(ctx.server).get('/api/v1/users').set('Authorization', bearer(viewer.token)).expect(200);
      await request(ctx.server).get('/api/v1/users').set('Authorization', bearer(user.token)).expect(403);
      await request(ctx.server).get('/api/v1/users').expect(401);
    });
  });

  // ----------------------------------------------------------------- get one
  describe('GET /api/v1/users/:id', () => {
    it('200: xem chính mình => đầy đủ (kèm role), không có trường bí mật', async () => {
      const res = await request(ctx.server)
        .get(`/api/v1/users/${base.users.user}`)
        .set('Authorization', bearer(user.token))
        .expect(200);
      expect(res.body.message).toBe('Fetch user by id');
      expect(res.body.data).toMatchObject({
        _id: base.users.user.toString(),
        email: 'user@test.vn',
        name: 'user',
        age: 25,
        address: 'Hà Nội',
        role: { _id: base.roles.user.toString(), name: 'NORMAL_USER' },
      });
      expectNoSecrets(res.body.data);
    });

    it('200: xem người khác => chỉ _id, name, avatar, company (không lộ email)', async () => {
      const res = await request(ctx.server)
        .get(`/api/v1/users/${base.users.hr}`)
        .set('Authorization', bearer(user.token))
        .expect(200);
      expect(res.body.data).toEqual({
        _id: base.users.hr.toString(),
        name: 'hr',
        company: { _id: base.companies.a.toString(), name: 'Công ty A' },
      });
    });

    it('200: admin và role có quyền GET /api/v1/users xem đầy đủ người khác', async () => {
      const a = await request(ctx.server)
        .get(`/api/v1/users/${base.users.user}`)
        .set('Authorization', bearer(admin.token))
        .expect(200);
      expect(a.body.data.email).toBe('user@test.vn');
      const v = await request(ctx.server)
        .get(`/api/v1/users/${base.users.user}`)
        .set('Authorization', bearer(viewer.token))
        .expect(200);
      expect(v.body.data.email).toBe('user@test.vn');
      expectNoSecrets(a.body.data);
    });

    it('404: không tồn tại hoặc id sai định dạng; 401: chưa đăng nhập', async () => {
      await request(ctx.server)
        .get(`/api/v1/users/${new Types.ObjectId()}`)
        .set('Authorization', bearer(admin.token))
        .expect(404);
      await request(ctx.server).get('/api/v1/users/abc').set('Authorization', bearer(admin.token)).expect(404);
      await request(ctx.server).get(`/api/v1/users/${base.users.user}`).expect(401);
    });
  });

  // ------------------------------------------------------------------ update
  describe('PATCH /api/v1/users/:id', () => {
    it('200: người dùng tự sửa hồ sơ bằng đúng payload FE cũ gửi ({...user, ...values})', async () => {
      const payload = {
        ...user.user, // _id, name, email, role {_id,name}, permissions [], company, connected, avatar...
        name: 'Tên Mới',
        age: 31,
        address: 'Cần Thơ',
      };
      const res = await request(ctx.server)
        .patch(`/api/v1/users/${base.users.user}`)
        .set('Authorization', bearer(user.token))
        .send(payload)
        .expect(200);
      expect(res.body.message).toBe('Update a User');
      expect(res.body.data).toMatchObject({ name: 'Tên Mới', age: 31, address: 'Cần Thơ', email: 'user@test.vn' });
      expectNoSecrets(res.body.data);
      const doc = await users().findOne({ _id: base.users.user });
      expect(doc.role.toString()).toBe(base.roles.user.toString());
    });

    it('người dùng KHÔNG tự nâng quyền / đổi email / đổi mật khẩu / gán công ty được', async () => {
      await request(ctx.server)
        .patch(`/api/v1/users/${base.users.user}`)
        .set('Authorization', bearer(user.token))
        .send({
          role: base.roles.admin.toString(),
          email: 'doi@test.vn',
          password: 'matkhaumoi99',
          company: { _id: base.companies.a.toString(), name: 'Công ty A' },
          isActive: false,
        })
        .expect(200);
      const doc = await users().findOne({ _id: base.users.user });
      expect(doc.role.toString()).toBe(base.roles.user.toString());
      expect(doc.email).toBe('user@test.vn');
      expect(doc.company).toBeUndefined();
      expect(doc.isActive).toBe(true);
      await login(ctx, 'user@test.vn', PASSWORD); // mật khẩu cũ vẫn đúng
    });

    it('state mặc định của FE (role/company rỗng, chuỗi rỗng) không gây lỗi 400', async () => {
      await request(ctx.server)
        .patch(`/api/v1/users/${base.users.user}`)
        .set('Authorization', bearer(user.token))
        .send({
          name: 'Tên Mới',
          role: { _id: '', name: '' },
          company: { _id: '', name: '' },
          email: '',
          password: '',
          avatar: null,
        })
        .expect(200);
    });

    it('403: sửa người khác khi không có quyền; 401: chưa đăng nhập', async () => {
      await request(ctx.server)
        .patch(`/api/v1/users/${base.users.user2}`)
        .set('Authorization', bearer(user.token))
        .send({ name: 'Hack' })
        .expect(403);
      await request(ctx.server)
        .patch(`/api/v1/users/${base.users.user}`)
        .set('Authorization', bearer(hr.token))
        .send({ name: 'Hack' })
        .expect(403);
      await request(ctx.server).patch(`/api/v1/users/${base.users.user}`).send({ name: 'Hack' }).expect(401);
      expect((await users().findOne({ _id: base.users.user2 })).name).toBe('user2');
    });

    it('200: admin sửa user khác với payload của trang quản trị (name, email, age, gender, address, role, company)', async () => {
      const created = await request(ctx.server)
        .post('/api/v1/users')
        .set('Authorization', bearer(admin.token))
        .send(newUser())
        .expect(201);
      const id = created.body.data._id;
      const res = await request(ctx.server)
        .patch(`/api/v1/users/${id}`)
        .set('Authorization', bearer(admin.token))
        .send({
          name: 'Đã Sửa',
          email: 'dasua@test.vn',
          age: 40,
          gender: 'MALE',
          address: 'Huế',
          role: base.roles.hr.toString(),
          company: { _id: base.companies.b.toString(), name: 'Công ty B' },
        })
        .expect(200);
      expect(res.body.data).toMatchObject({
        name: 'Đã Sửa',
        email: 'dasua@test.vn',
        age: 40,
        gender: 'MALE',
        address: 'Huế',
        role: { _id: base.roles.hr.toString(), name: 'HR' },
        company: { _id: base.companies.b.toString(), name: 'Công ty B' },
      });
      // gỡ công ty
      const cleared = await request(ctx.server)
        .patch(`/api/v1/users/${id}`)
        .set('Authorization', bearer(admin.token))
        .send({ company: null })
        .expect(200);
      expect(cleared.body.data.company).toBeUndefined();
    });

    it('admin đặt lại mật khẩu: mật khẩu mới dùng được, mọi phiên cũ của user đó bị huỷ', async () => {
      const body = newUser();
      const created = await request(ctx.server)
        .post('/api/v1/users')
        .set('Authorization', bearer(admin.token))
        .send(body)
        .expect(201);
      const old = await login(ctx, body.email, body.password);
      await request(ctx.server)
        .patch(`/api/v1/users/${created.body.data._id}`)
        .set('Authorization', bearer(admin.token))
        .send({ password: 'matkhaudatlai' })
        .expect(200);
      await request(ctx.server)
        .post('/api/v1/auth/login')
        .send({ username: body.email, password: body.password })
        .expect(401);
      await login(ctx, body.email, 'matkhaudatlai');
      await request(ctx.server).get('/api/v1/auth/refresh').set('Cookie', old.cookieHeader).expect(400);
      expect((await users().findOne({ email: body.email })).password).toMatch(/^\$2/);
    });

    it('400: email trùng user khác, tuổi không phải số, tên rỗng, role sai', async () => {
      const patch = (body: any) =>
        request(ctx.server)
          .patch(`/api/v1/users/${base.users.user2}`)
          .set('Authorization', bearer(admin.token))
          .send(body);
      expect((await patch({ email: 'admin@test.vn' }).expect(400)).body.message).toContain('đã tồn tại');
      await patch({ age: 'abc' }).expect(400);
      await patch({ name: '' }).expect(400);
      await patch({ role: 'khong-phai-id' }).expect(400);
      await patch({ password: '123' }).expect(400);
    });

    it('404: user không tồn tại / id sai', async () => {
      await request(ctx.server)
        .patch(`/api/v1/users/${new Types.ObjectId()}`)
        .set('Authorization', bearer(admin.token))
        .send({ name: 'X' })
        .expect(404);
      await request(ctx.server)
        .patch('/api/v1/users/abc')
        .set('Authorization', bearer(admin.token))
        .send({ name: 'X' })
        .expect(404);
    });

    it('connected: HR thêm ứng viên vào danh sách chat (hai chiều); ứng viên gửi connected thì bị bỏ qua', async () => {
      const res = await request(ctx.server)
        .patch(`/api/v1/users/${base.users.hr}`)
        .set('Authorization', bearer(hr.token))
        .send({ connected: [base.users.user.toString(), new Types.ObjectId().toString(), base.users.hr.toString()] })
        .expect(200);
      expect(res.body.data.connected).toEqual([base.users.user.toString()]); // id không tồn tại và chính mình bị loại
      const candidate = await users().findOne({ _id: base.users.user });
      expect(candidate.connected.map(String)).toEqual([base.users.hr.toString()]);

      await request(ctx.server)
        .patch(`/api/v1/users/${base.users.user2}`)
        .set('Authorization', bearer(user2.token))
        .send({ connected: [base.users.admin.toString()] })
        .expect(200);
      expect((await users().findOne({ _id: base.users.user2 })).connected).toEqual([]);
      expect((await users().findOne({ _id: base.users.admin })).connected).toEqual([]);

      await request(ctx.server)
        .patch(`/api/v1/users/${base.users.hr}`)
        .set('Authorization', bearer(hr.token))
        .send({ connected: ['abc'] })
        .expect(400);
    });
  });

  // -------------------------------------------------------------------- chat
  describe('Chat', () => {
    it('GET /users/listChat/connect: danh sách người đã kết nối (tên, avatar, email, công ty)', async () => {
      const res = await request(ctx.server)
        .get('/api/v1/users/listChat/connect')
        .set('Authorization', bearer(user.token))
        .expect(200);
      expect(res.body.data).toEqual([
        {
          _id: base.users.hr.toString(),
          name: 'hr',
          email: 'hr@test.vn',
          company: { _id: base.companies.a.toString(), name: 'Công ty A' },
        },
      ]);
      await request(ctx.server).get('/api/v1/users/listChat/connect').expect(401);
    });

    it('GET /users/chat/token: chưa cấu hình Stream => 400 có thông báo (bản cũ làm sập server)', async () => {
      const res = await request(ctx.server)
        .get('/api/v1/users/chat/token')
        .set('Authorization', bearer(user.token))
        .expect(400);
      expect(res.body.message).toContain('chưa được cấu hình');
      await request(ctx.server).get('/api/v1/users/chat/token').expect(401);
      await request(ctx.server).get('/api/health').expect(200); // server vẫn sống
    });
  });

  // --------------------------------------------------------- change password
  describe('PUT /api/v1/users/change-password', () => {
    it('400: mật khẩu cũ sai / mật khẩu mới quá ngắn / có trường lạ; 401: chưa đăng nhập', async () => {
      const put = (body: any) =>
        request(ctx.server).put('/api/v1/users/change-password').set('Authorization', bearer(user2.token)).send(body);
      expect((await put({ old_password: 'sai', new_password: 'matkhaumoi' }).expect(400)).body.message).toBe(
        'Mật khẩu cũ không đúng',
      );
      await put({ old_password: PASSWORD, new_password: '123' }).expect(400);
      await put({ old_password: PASSWORD }).expect(400);
      await put({ old_password: PASSWORD, new_password: 'matkhaumoi', role: 'x' }).expect(400);
      await request(ctx.server)
        .put('/api/v1/users/change-password')
        .send({ old_password: PASSWORD, new_password: 'matkhaumoi' })
        .expect(401);
    });

    it('200: đổi được; thiết bị đang dùng giữ phiên, thiết bị khác bị đăng xuất', async () => {
      const other = await login(ctx, 'user2@test.vn');
      const current = await login(ctx, 'user2@test.vn');
      const res = await request(ctx.server)
        .put('/api/v1/users/change-password')
        .set('Authorization', bearer(current.token))
        .send({ old_password: PASSWORD, new_password: 'matkhaumoi' })
        .expect(200);
      expect(res.body.data.message).toBe('Đổi mật khẩu thành công');
      await request(ctx.server)
        .post('/api/v1/auth/login')
        .send({ username: 'user2@test.vn', password: PASSWORD })
        .expect(401);
      await login(ctx, 'user2@test.vn', 'matkhaumoi');
      await request(ctx.server).get('/api/v1/auth/refresh').set('Cookie', current.cookieHeader).expect(200);
      await request(ctx.server).get('/api/v1/auth/refresh').set('Cookie', other.cookieHeader).expect(400);
    });
  });

  // ----------------------------------------------------------------- profile
  describe('GET/PATCH /api/v1/users/profile (hồ sơ ứng viên)', () => {
    it('GET: hồ sơ của tôi, không có trường bí mật; 401 khi chưa đăng nhập', async () => {
      const res = await request(ctx.server)
        .get('/api/v1/users/profile')
        .set('Authorization', bearer(user.token))
        .expect(200);
      expect(res.body.data).toMatchObject({
        _id: base.users.user.toString(),
        email: 'user@test.vn',
        role: { name: 'NORMAL_USER' },
      });
      expectNoSecrets(res.body.data);
      await request(ctx.server).get('/api/v1/users/profile').expect(401);
    });

    it('PATCH: gửi null thì xoá giá trị cũ (tuổi, lương mong muốn); tên không bị xoá', async () => {
      await request(ctx.server)
        .patch('/api/v1/users/profile')
        .set('Authorization', bearer(user2.token))
        .send({ age: 26, expectedSalary: 20000000 })
        .expect(200);
      const res = await request(ctx.server)
        .patch('/api/v1/users/profile')
        .set('Authorization', bearer(user2.token))
        .send({ age: null, expectedSalary: null, name: null })
        .expect(200);
      expect(res.body.data.age).toBeUndefined();
      expect(res.body.data.expectedSalary).toBeUndefined();
      expect(res.body.data.name).toBe('user2');
    });

    it('PATCH: cập nhật đủ các trường hồ sơ; trường lạ (_id, email, role) bị bỏ qua không báo lỗi', async () => {
      const body = {
        _id: base.users.admin.toString(),
        email: 'khac@test.vn',
        role: base.roles.admin.toString(),
        name: 'Ứng Viên A',
        age: 26,
        gender: 'FEMALE',
        address: 'Hải Phòng',
        phone: '0912345678',
        avatar: 'avatar-abc.png',
        skills: ['REACT.JS', 'NEST.JS'],
        experience: '3 năm frontend',
        education: 'ĐH Bách Khoa',
        expectedSalary: 25000000,
        cvs: [{ name: 'CV tiếng Việt', url: '1700000000-abc.pdf' }],
      };
      const res = await request(ctx.server)
        .patch('/api/v1/users/profile')
        .set('Authorization', bearer(user.token))
        .send(body)
        .expect(200);
      expect(res.body.message).toBe('Update my profile');
      expect(res.body.data).toMatchObject({
        _id: base.users.user.toString(),
        email: 'user@test.vn',
        name: 'Ứng Viên A',
        age: 26,
        gender: 'FEMALE',
        address: 'Hải Phòng',
        phone: '0912345678',
        avatar: 'avatar-abc.png',
        skills: ['REACT.JS', 'NEST.JS'],
        experience: '3 năm frontend',
        education: 'ĐH Bách Khoa',
        expectedSalary: 25000000,
        role: { name: 'NORMAL_USER' },
      });
      expect(res.body.data.cvs[0]).toMatchObject({ name: 'CV tiếng Việt', url: '1700000000-abc.pdf' });
      const again = await request(ctx.server)
        .get('/api/v1/users/profile')
        .set('Authorization', bearer(user.token))
        .expect(200);
      expect(again.body.data.skills).toEqual(['REACT.JS', 'NEST.JS']);
    });

    it('PATCH: 400 khi dữ liệu sai (skills không phải mảng, quá 10 CV, lương âm, CV thiếu url); 401 khi chưa đăng nhập', async () => {
      const patch = (body: any) =>
        request(ctx.server)
          .patch('/api/v1/users/profile')
          .set('Authorization', bearer(user.token))
          .send(body)
          .expect(400);
      await patch({ skills: 'REACT' });
      await patch({ cvs: Array.from({ length: 11 }, (_, i) => ({ name: `cv${i}`, url: `f${i}.pdf` })) });
      await patch({ expectedSalary: -1 });
      await patch({ cvs: [{ name: 'thiếu url' }] });
      await request(ctx.server).patch('/api/v1/users/profile').send({ name: 'X' }).expect(401);
    });
  });

  // -------------------------------------------------------------- saved jobs
  describe('Việc đã lưu: /api/v1/users/saved-jobs', () => {
    let j1: any, j2: any, j3: any;
    beforeAll(async () => {
      j1 = await insertJob(ctx, base.companies.a, { name: 'Job 1' });
      j2 = await insertJob(ctx, base.companies.a, { name: 'Job 2' });
      j3 = await insertJob(ctx, base.companies.b, { name: 'Job 3' });
    });

    it('POST: lưu việc (201), gọi lại vẫn thành công và không lưu trùng', async () => {
      const res = await request(ctx.server)
        .post(`/api/v1/users/saved-jobs/${j1._id}`)
        .set('Authorization', bearer(user.token))
        .expect(201);
      expect(res.body.data).toEqual({ jobId: j1._id.toString(), saved: true });
      await request(ctx.server)
        .post(`/api/v1/users/saved-jobs/${j1._id}`)
        .set('Authorization', bearer(user.token))
        .expect(201);
      await request(ctx.server)
        .post(`/api/v1/users/saved-jobs/${j2._id}`)
        .set('Authorization', bearer(user.token))
        .expect(201);
      await request(ctx.server)
        .post(`/api/v1/users/saved-jobs/${j3._id}`)
        .set('Authorization', bearer(user.token))
        .expect(201);
      expect((await users().findOne({ _id: base.users.user })).savedJobs).toHaveLength(3);
    });

    it('POST: 404 khi job không tồn tại hoặc id sai; 401 khi chưa đăng nhập', async () => {
      await request(ctx.server)
        .post(`/api/v1/users/saved-jobs/${new Types.ObjectId()}`)
        .set('Authorization', bearer(user.token))
        .expect(404);
      await request(ctx.server)
        .post('/api/v1/users/saved-jobs/abc')
        .set('Authorization', bearer(user.token))
        .expect(404);
      await request(ctx.server).post(`/api/v1/users/saved-jobs/${j1._id}`).expect(401);
    });

    it('GET: danh sách có phân trang, mới lưu đứng trước, không kèm description', async () => {
      const res = await request(ctx.server)
        .get('/api/v1/users/saved-jobs?current=1&pageSize=2')
        .set('Authorization', bearer(user.token))
        .expect(200);
      expect(res.body.data.meta).toEqual({ current: 1, pageSize: 2, pages: 2, total: 3 });
      expect(res.body.data.result.map((j: any) => j.name)).toEqual(['Job 3', 'Job 2']);
      expect(res.body.data.result[0].description).toBeUndefined();
      expect(res.body.data.result[0].company.name).toBeDefined();
      const p2 = await request(ctx.server)
        .get('/api/v1/users/saved-jobs?current=2&pageSize=2')
        .set('Authorization', bearer(user.token))
        .expect(200);
      expect(p2.body.data.result.map((j: any) => j.name)).toEqual(['Job 1']);
      await request(ctx.server).get('/api/v1/users/saved-jobs').expect(401);
    });

    it('GET /saved-jobs/ids: mảng id để tô nút lưu; mỗi người một danh sách riêng', async () => {
      const res = await request(ctx.server)
        .get('/api/v1/users/saved-jobs/ids')
        .set('Authorization', bearer(user.token))
        .expect(200);
      expect(res.body.data).toEqual([j3._id.toString(), j2._id.toString(), j1._id.toString()]);
      const other = await request(ctx.server)
        .get('/api/v1/users/saved-jobs/ids')
        .set('Authorization', bearer(hr.token))
        .expect(200);
      expect(other.body.data).toEqual([]);
      await request(ctx.server).get('/api/v1/users/saved-jobs/ids').expect(401);
    });

    it('DELETE: bỏ lưu (gọi lại không lỗi); job bị xoá tự biến mất khỏi danh sách', async () => {
      const res = await request(ctx.server)
        .delete(`/api/v1/users/saved-jobs/${j2._id}`)
        .set('Authorization', bearer(user.token))
        .expect(200);
      expect(res.body.data).toEqual({ jobId: j2._id.toString(), saved: false });
      await request(ctx.server)
        .delete(`/api/v1/users/saved-jobs/${j2._id}`)
        .set('Authorization', bearer(user.token))
        .expect(200);
      await request(ctx.server)
        .delete('/api/v1/users/saved-jobs/abc')
        .set('Authorization', bearer(user.token))
        .expect(404);
      await request(ctx.server).delete(`/api/v1/users/saved-jobs/${j1._id}`).expect(401);

      await request(ctx.server).delete(`/api/v1/jobs/${j3._id}`).set('Authorization', bearer(admin.token)).expect(200);
      const list = await request(ctx.server)
        .get('/api/v1/users/saved-jobs')
        .set('Authorization', bearer(user.token))
        .expect(200);
      expect(list.body.data.meta.total).toBe(1);
      expect(list.body.data.result.map((j: any) => j.name)).toEqual(['Job 1']);
    });
  });

  // ------------------------------------------------------------------ delete
  describe('DELETE /api/v1/users/:id', () => {
    it('403: không có quyền; 401: chưa đăng nhập; 404: không tồn tại', async () => {
      await request(ctx.server)
        .delete(`/api/v1/users/${base.users.user2}`)
        .set('Authorization', bearer(user.token))
        .expect(403);
      await request(ctx.server).delete(`/api/v1/users/${base.users.user2}`).expect(401);
      await request(ctx.server)
        .delete(`/api/v1/users/${new Types.ObjectId()}`)
        .set('Authorization', bearer(admin.token))
        .expect(404);
      await request(ctx.server).delete('/api/v1/users/abc').set('Authorization', bearer(admin.token)).expect(404);
    });

    it('400: không tự xoá mình, không xoá tài khoản admin@gmail.com', async () => {
      await request(ctx.server)
        .delete(`/api/v1/users/${base.users.admin}`)
        .set('Authorization', bearer(admin.token))
        .expect(400);
      const id = new Types.ObjectId();
      await users().insertOne({
        _id: id,
        email: 'admin@gmail.com',
        name: 'root',
        password: 'x',
        role: base.roles.admin,
      });
      const res = await request(ctx.server)
        .delete(`/api/v1/users/${id}`)
        .set('Authorization', bearer(admin.token))
        .expect(400);
      expect(res.body.message).toContain('admin');
    });

    it('200: admin xoá user; user đó biến mất khỏi danh sách chat của người khác', async () => {
      expect((await users().findOne({ _id: base.users.hr })).connected.map(String)).toContain(
        base.users.user.toString(),
      );
      const res = await request(ctx.server)
        .delete(`/api/v1/users/${base.users.user}`)
        .set('Authorization', bearer(admin.token))
        .expect(200);
      expect(res.body.data.deletedCount).toBe(1);
      expect(await users().findOne({ _id: base.users.user })).toBeNull();
      expect((await users().findOne({ _id: base.users.hr })).connected).toEqual([]);
      await request(ctx.server)
        .post('/api/v1/auth/login')
        .send({ username: 'user@test.vn', password: PASSWORD })
        .expect(401);
    });
  });
});
