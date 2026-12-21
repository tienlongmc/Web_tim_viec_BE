import { Test, TestingModuleBuilder } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { getConnectionToken } from '@nestjs/mongoose';
import { Connection, Types } from 'mongoose';
import request from 'supertest';
import * as fs from 'fs';
import { hashSync } from 'bcryptjs';
import { AppModule } from 'src/app.module';
import { configureApp } from 'src/config/app.setup';
import { CacheService } from 'src/core/cache.service';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { buildPermissions } = require('../scripts/lib/seed');

export const PASSWORD = 'Passw0rd!';
const PASSWORD_HASH = hashSync(PASSWORD, 4); // cost thấp cho test chạy nhanh

export interface TestCtx {
  app: NestExpressApplication;
  server: any;
  conn: Connection;
  cache: CacheService;
}

export interface BaseData {
  permissions: any[];
  roles: { admin: Types.ObjectId; hr: Types.ObjectId; user: Types.ObjectId; viewer: Types.ObjectId };
  users: {
    admin: Types.ObjectId;
    hr: Types.ObjectId;
    hrOther: Types.ObjectId;
    user: Types.ObjectId;
    user2: Types.ObjectId;
    viewer: Types.ObjectId;
  };
  companies: { a: Types.ObjectId; b: Types.ObjectId };
}

export async function createTestApp(
  customize?: (builder: TestingModuleBuilder) => TestingModuleBuilder,
): Promise<TestCtx> {
  let builder = Test.createTestingModule({ imports: [AppModule] });
  if (customize) builder = customize(builder);
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>();
  configureApp(app);
  await app.init();
  const conn = app.get<Connection>(getConnectionToken());
  // chờ tạo index xong để không lỗi khi xoá database cuối file test
  await Promise.all(Object.values(conn.models).map((m) => m.init().catch(() => undefined)));
  return { app, server: app.getHttpServer(), conn, cache: app.get(CacheService) };
}

export async function closeTestApp(ctx: TestCtx) {
  if (!ctx) return;
  try {
    await ctx.conn.dropDatabase();
  } catch {
    /* bỏ qua */
  }
  await ctx.app.close();
  const dir = process.env.UPLOAD_ROOT;
  if (dir && dir.includes('e2e-uploads-')) fs.rmSync(dir, { recursive: true, force: true });
}

export const DAY = 24 * 3600 * 1000;

/**
 * Dữ liệu nền cho mọi file test:
 *  - role: SUPER_ADMIN (toàn quyền), HR (job/hồ sơ/công ty), NORMAL_USER (không quyền), VIEWER (chỉ GET users)
 *  - user: admin, hr (công ty A), hrOther (công ty B), user, user2, viewer — mật khẩu PASSWORD
 */
export async function seedBase(ctx: TestCtx): Promise<BaseData> {
  const db = ctx.conn.db;
  const now = new Date();
  const permissions = buildPermissions();
  await db.collection('permissions').insertMany(permissions);
  const idOf = (method: string, apiPath: string) =>
    permissions.find((p: any) => p.method === method && p.apiPath === apiPath)._id;

  const roles = {
    admin: new Types.ObjectId(),
    hr: new Types.ObjectId(),
    user: new Types.ObjectId(),
    viewer: new Types.ObjectId(),
  };
  const roleDoc = (_id: Types.ObjectId, name: string, perms: any[]) => ({
    _id,
    name,
    description: name,
    isActive: true,
    permissions: perms,
    isDeleted: false,
    createdAt: now,
    updatedAt: now,
  });
  await db.collection('roles').insertMany([
    roleDoc(roles.admin, 'SUPER_ADMIN', permissions.map((p: any) => p._id)),
    roleDoc(roles.hr, 'HR', [
      idOf('GET', '/api/v1/jobs'),
      idOf('POST', '/api/v1/jobs'),
      idOf('PATCH', '/api/v1/jobs/:id'),
      idOf('DELETE', '/api/v1/jobs/:id'),
      idOf('GET', '/api/v1/resumes'),
      idOf('GET', '/api/v1/resumes/:id'),
      idOf('PATCH', '/api/v1/resumes/:id'),
      idOf('DELETE', '/api/v1/resumes/:id'),
      idOf('PATCH', '/api/v1/companies/:id'),
      idOf('DELETE', '/api/v1/companies/:id'),
    ]),
    roleDoc(roles.user, 'NORMAL_USER', []),
    roleDoc(roles.viewer, 'VIEWER', [idOf('GET', '/api/v1/users')]),
  ]);

  const companies = { a: new Types.ObjectId(), b: new Types.ObjectId() };
  const companyDoc = (_id: Types.ObjectId, name: string) => ({
    _id,
    name,
    address: 'Hà Nội',
    description: `<p>Giới thiệu ${name}</p>`,
    logo: 'logo.png',
    isDeleted: false,
    createdAt: now,
    updatedAt: now,
  });
  await db.collection('companies').insertMany([companyDoc(companies.a, 'Công ty A'), companyDoc(companies.b, 'Công ty B')]);

  const users = {
    admin: new Types.ObjectId(),
    hr: new Types.ObjectId(),
    hrOther: new Types.ObjectId(),
    user: new Types.ObjectId(),
    user2: new Types.ObjectId(),
    viewer: new Types.ObjectId(),
  };
  const userDoc = (_id: Types.ObjectId, email: string, role: Types.ObjectId, extra: any = {}) => ({
    _id,
    name: email.split('@')[0],
    email,
    password: PASSWORD_HASH,
    role,
    isActive: true,
    age: 25,
    gender: 'MALE',
    address: 'Hà Nội',
    connected: [],
    isDeleted: false,
    createdAt: now,
    updatedAt: now,
    ...extra,
  });
  await db.collection('users').insertMany([
    userDoc(users.admin, 'admin@test.vn', roles.admin),
    userDoc(users.hr, 'hr@test.vn', roles.hr, { company: { _id: companies.a.toString(), name: 'Công ty A' } }),
    userDoc(users.hrOther, 'hr2@test.vn', roles.hr, { company: { _id: companies.b.toString(), name: 'Công ty B' } }),
    userDoc(users.user, 'user@test.vn', roles.user),
    userDoc(users.user2, 'user2@test.vn', roles.user),
    userDoc(users.viewer, 'viewer@test.vn', roles.viewer),
  ]);
  return { permissions, roles, users, companies };
}

/** Thêm job trực tiếp vào DB (nhanh hơn gọi API khi chỉ cần dữ liệu nền). */
export async function insertJob(ctx: TestCtx, companyId: Types.ObjectId, over: Record<string, any> = {}) {
  const now = new Date();
  const doc = {
    _id: new Types.ObjectId(),
    name: 'Lập trình viên NodeJS',
    slug: 'lap-trinh-vien-nodejs',
    skills: ['NEST.JS', 'TYPESCRIPT'],
    company: { _id: companyId.toString(), name: 'Công ty A', logo: 'logo.png' },
    location: 'HANOI',
    salary: 20000000,
    salaryMin: 20000000,
    salaryMax: 30000000,
    quantity: 2,
    level: 'MIDDLE',
    category: 'IT phần mềm',
    workType: 'FULL_TIME',
    experience: 2,
    description: '<p>Mô tả công việc</p>',
    requirements: '<p>Yêu cầu</p>',
    benefits: '<p>Quyền lợi</p>',
    startDate: new Date(now.getTime() - DAY),
    endDate: new Date(now.getTime() + 30 * DAY),
    isActive: true,
    isDeleted: false,
    createdAt: now,
    updatedAt: now,
    ...over,
  };
  await ctx.conn.db.collection('jobs').insertOne(doc);
  return doc;
}

export interface Session {
  token: string;
  cookies: string[];
  cookieHeader: string;
  user: any;
  body: any;
}

export const cookieHeader = (setCookie: string[] | undefined) =>
  (setCookie || []).map((c) => c.split(';')[0]).join('; ');

export async function login(ctx: TestCtx, email: string, password = PASSWORD): Promise<Session> {
  const res = await request(ctx.server).post('/api/v1/auth/login').send({ username: email, password });
  if (res.status !== 201) throw new Error(`login ${email} thất bại: ${res.status} ${JSON.stringify(res.body)}`);
  const cookies = res.headers['set-cookie'] as unknown as string[];
  return {
    token: res.body.data.access_token,
    cookies,
    cookieHeader: cookieHeader(cookies),
    user: res.body.data.user,
    body: res.body,
  };
}

export const bearer = (token: string) => `Bearer ${token}`;

/** Buffer PDF tối thiểu hợp lệ (đủ chữ ký %PDF-). */
export const pdfBuffer = (sizeBytes = 200) =>
  Buffer.concat([Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n'), Buffer.alloc(Math.max(0, sizeBytes - 40), 0x20), Buffer.from('\n%%EOF')]);

/** PNG 1x1 hợp lệ. */
export const pngBuffer = () =>
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64',
  );

export { request };
