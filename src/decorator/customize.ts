import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';
/** Route công khai, không cần đăng nhập. Nếu request kèm access token hợp lệ thì vẫn có req.user. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

export const IS_PUBLIC_PERMISSION = 'isPublicPermission';
/** Chỉ cần đăng nhập, bỏ qua kiểm tra permission theo role (thao tác của chính người dùng). */
export const SkipCheckPermission = () => SetMetadata(IS_PUBLIC_PERMISSION, true);

export const IS_VIEWER_AWARE = 'isViewerAware';
/**
 * Dùng kèm @Public() cho route mà dữ liệu trả về KHÁC NHAU theo người xem (ví dụ danh sách job:
 * khách chỉ thấy job đang mở, quản trị thấy tất cả). Khi request gửi access token ĐÃ HẾT HẠN mà
 * cookie refresh còn hợp lệ, route trả 401 để FE làm mới token rồi gọi lại — tránh việc trang quản trị
 * âm thầm nhận dữ liệu của khách. Không có token (hoặc token rác) vẫn được coi là khách như thường.
 */
export const ViewerAware = () => SetMetadata(IS_VIEWER_AWARE, true);

/** Lấy thông tin người dùng đang đăng nhập (req.user). */
export const User = createParamDecorator((data: string, ctx: ExecutionContext) => {
  const request = ctx.switchToHttp().getRequest();
  const user = request.user;
  return data ? user?.[data] : user;
});

export const ResponseMessage = (message: string) => SetMetadata('response_message', message);
