import {
  ErrorResponse,
  ResponseErrorCode,
  SuccessResponse,
} from "../types/apiResponse.types.js";

class ApiResponse {
  static success(data: any): SuccessResponse {
    return {
      ok: true,
      data: data,
    };
  }

  static error(code: ResponseErrorCode, message: string): ErrorResponse {
    return {
      ok: false,
      error: {
        code: code,
        message: message,
      },
    };
  }
}



export { ApiResponse };
