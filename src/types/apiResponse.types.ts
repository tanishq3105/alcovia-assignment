export type ResponseErrorCode =
  | "forbidden"
  | "not_found"
  | "invalid_request"
  | "needs_clarification";

export interface SuccessResponse<T extends Record<string, unknown> = Record<string, unknown>> {
  ok: true;
  data: T;
}

export interface ErrorResponse {
  ok: false;
  error: {
    code: ResponseErrorCode;
    message: string;
  };
}

export type ApiResponse<T extends Record<string, unknown> = Record<string, unknown>> =
  | SuccessResponse<T>
  | ErrorResponse;
