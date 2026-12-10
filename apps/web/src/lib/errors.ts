export type ErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "VALIDATION_ERROR"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "CSRF_FAILED"
  | "BAD_REQUEST"
  | "INTERNAL_ERROR"
  | "GATEWAY_UNAVAILABLE";

export class ApiError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly details?: unknown;

  constructor(status: number, code: ErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export class UnauthenticatedError extends ApiError {
  constructor(message = "Cần đăng nhập") {
    super(401, "UNAUTHENTICATED", message);
  }
}

/** 404 is used for resources outside the caller's scope to avoid leaking existence. */
export class NotFoundError extends ApiError {
  constructor(message = "Không tìm thấy") {
    super(404, "NOT_FOUND", message);
  }
}

export class ForbiddenError extends ApiError {
  constructor(message = "Bạn không có quyền thực hiện thao tác này") {
    super(403, "FORBIDDEN", message);
  }
}

export class ValidationError extends ApiError {
  constructor(message = "Dữ liệu không hợp lệ", details?: unknown) {
    super(422, "VALIDATION_ERROR", message, details);
  }
}

export class ConflictError extends ApiError {
  constructor(message = "Xung đột") {
    super(409, "CONFLICT", message);
  }
}

export class RateLimitError extends ApiError {
  constructor(retryAfterSeconds: number) {
    super(429, "RATE_LIMITED", "Quá nhiều yêu cầu. Vui lòng thử lại sau.", { retryAfterSeconds });
  }
}
