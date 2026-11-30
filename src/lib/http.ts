/** JSON response envelope (plan §7). */

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function ok<T>(data: T) {
  return { success: true as const, data };
}

export function fail(code: string, message: string) {
  return { success: false as const, error: { code, message } };
}

export function badRequest(message: string, code = "VALIDATION_ERROR") {
  return new ApiError(400, code, message);
}

export function unauthorized(message = "Sign in to continue.") {
  return new ApiError(401, "UNAUTHORIZED", message);
}

export function notFound(message = "Not found.") {
  return new ApiError(404, "NOT_FOUND", message);
}
