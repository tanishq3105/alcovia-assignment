import { NextFunction, Request, Response, Router } from "express";
import { ApiResponse } from "../../utils/apiResponse.js";
import { ToolServiceError } from "../../utils/apiError.js";
import {
  escalateToCoach,
  getProgress,
  getRoadmap,
  listSessions,
  listStudents,
  logFeedback,
  rescheduleSession,
  searchFaqs,
} from "./tools.service.js";

const router = Router();

const toolDefinitions = [
  {
    name: "list_students",
    description:
      "List only the students the authenticated caller is allowed to act for. Use name as an optional case-insensitive partial-name filter.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Optional student name filter." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_roadmap",
    description:
      "Get a student's goals and milestones. Only call for a student linked to the caller.",
    inputSchema: {
      type: "object",
      required: ["student_id"],
      properties: { student_id: { type: "string" } },
      additionalProperties: false,
    },
  },
  {
    name: "list_sessions",
    description:
      "List a student's sessions. Filter with upcoming or past; omit status to return sessions of every status. Refuse unauthorized student IDs.",
    inputSchema: {
      type: "object",
      required: ["student_id"],
      properties: {
        student_id: { type: "string" },
        status: { type: "string", enum: ["upcoming", "past"] },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_progress",
    description:
      "Get dated progress entries for an authorized student. from and to are inclusive YYYY-MM-DD dates.",
    inputSchema: {
      type: "object",
      required: ["student_id"],
      properties: {
        student_id: { type: "string" },
        from: { type: "string", description: "Inclusive ISO date YYYY-MM-DD." },
        to: { type: "string", description: "Inclusive ISO date YYYY-MM-DD." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "search_faqs",
    description:
      "Search public FAQ answers. Internal FAQ answers are available only to coaches; do not infer an answer when no relevant result exists.",
    inputSchema: {
      type: "object",
      required: ["query"],
      properties: { query: { type: "string" } },
      additionalProperties: false,
    },
  },
  {
    name: "reschedule_session",
    description:
      "Move an authorized student's scheduled session to a valid future time. This is a real action: only use it after the caller explicitly requests it.",
    inputSchema: {
      type: "object",
      required: ["session_id", "new_datetime"],
      properties: {
        session_id: { type: "string" },
        new_datetime: { type: "string", description: "ISO 8601 date and time." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "escalate_to_coach",
    description:
      "Create a coach task for an authorized student. Use only to escalate a concrete concern; include a short reason and factual summary.",
    inputSchema: {
      type: "object",
      required: ["student_id", "reason", "summary"],
      properties: {
        student_id: { type: "string" },
        reason: { type: "string" },
        summary: { type: "string" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "log_feedback",
    description:
      "Record feedback or a complaint for an authorized student. This does not notify anyone.",
    inputSchema: {
      type: "object",
      required: ["student_id", "text"],
      properties: {
        student_id: { type: "string" },
        text: { type: "string" },
      },
      additionalProperties: false,
    },
  },
];

router.get("/", (_req: Request, res: Response) => {
  res.json(toolDefinitions);
});

const handlers: Record<
  string,
  (payload: Parameters<typeof listStudents>[0]) => Record<string, unknown>
> = {
  list_students: listStudents,
  get_roadmap: getRoadmap,
  list_sessions: listSessions,
  get_progress: getProgress,
  search_faqs: searchFaqs,
  reschedule_session: rescheduleSession,
  escalate_to_coach: escalateToCoach,
  log_feedback: logFeedback,
};

router.post("/:toolName", (req: Request, res: Response, next: NextFunction) => {
  const toolName = Array.isArray(req.params.toolName)
    ? req.params.toolName[0]
    : req.params.toolName;
  const handler = handlers[toolName];
  if (!handler) {
    next(new ToolServiceError("not_found", "Tool not found."));
    return;
  }

  const body = req.body;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new ToolServiceError(
      "invalid_request",
      "Request body must be a JSON object.",
    );
  }
  if (
    body.args !== undefined &&
    (typeof body.args !== "object" || Array.isArray(body.args))
  ) {
    throw new ToolServiceError(
      "invalid_request",
      "args must be a JSON object.",
    );
  }

  try {
    res.json(ApiResponse.success(handler(body)));
  } catch (error) {
    next(error);
  }
});

export default router;
