import { RoleEnum } from 'src/roles/role.enums';
import { IUser } from 'src/users/user.interface';

/** Tên role quản trị (dữ liệu mẫu dùng SUPER_ADMIN, DB production có role ADMIN). */
export const ADMIN_ROLE_NAMES = ['SUPER_ADMIN', 'ADMIN'];
export const HR_ROLE_NAMES = ['HR'];

export function roleIdOf(user?: Partial<IUser> | null): string | undefined {
  const r: any = user?.role;
  if (!r) return undefined;
  return typeof r === 'string' ? r : r._id?.toString();
}

export function isAdmin(user?: Partial<IUser> | null): boolean {
  if (!user?.role) return false;
  const name = (user.role as any)?.name;
  return ADMIN_ROLE_NAMES.includes(name) || roleIdOf(user) === RoleEnum.ADMIN;
}

export function isHr(user?: Partial<IUser> | null): boolean {
  if (!user?.role) return false;
  const name = (user.role as any)?.name;
  return HR_ROLE_NAMES.includes(name) || roleIdOf(user) === RoleEnum.HR;
}

/** Công ty mà HR quản lý (nếu có). Admin => undefined (không giới hạn). */
export function hrCompanyScope(user?: Partial<IUser> | null): string | undefined {
  if (!user || isAdmin(user)) return undefined;
  const id = (user.company as any)?._id;
  return id ? id.toString() : undefined;
}
