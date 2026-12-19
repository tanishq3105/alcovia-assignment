import { ResponseErrorCode } from "../types/apiResponse.types.js";

export class ToolServiceError extends Error {
  constructor(public code: ResponseErrorCode, message: string) {
    super(message);
  }
}