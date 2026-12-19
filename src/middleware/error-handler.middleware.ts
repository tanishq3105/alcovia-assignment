// middleware/errorHandler.ts
import { Request, Response, NextFunction } from "express";
import { ApiResponse } from "../utils/apiResponse.js";
import { ToolServiceError } from "../utils/apiError.js";

export const errorHandler = (
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
) => {
  if (err instanceof ToolServiceError) {
    return res.json(ApiResponse.error(err.code, err.message));
  }

  console.error(err);
  return res.json(ApiResponse.error("invalid_request", "Something went wrong."));
};