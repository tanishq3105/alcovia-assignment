import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { RequestPayload } from "../../types/request.types.js";
import students from "../../data/students.json" with { type: "json" };
import roadmaps from "../../data/roadmaps.json" with { type: "json" };
import sessionsData from "../../data/sessions.json" with { type: "json" };
import progressLogs from "../../data/progress_logs.json" with { type: "json" };
import faqs from "../../data/faqs.json" with { type: "json" };
import meta from "../../data/meta.json" with { type: "json" };
import { ToolServiceError } from "../../utils/apiError.js";

type Session = (typeof sessionsData)[number];

const sessions: Session[] = structuredClone(sessionsData);
const originalSessions: Session[] = structuredClone(sessionsData);
const dataDirectory = new URL("../../data/", import.meta.url);
const sessionsFile = new URL("sessions.json", dataDirectory);
const actionLogFile = new URL("actions_log.jsonl", dataDirectory);

let nextTaskId = 1;
let nextFeedbackId = 1;

const normalize = (value: string) =>
  value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();

const requireIdentity = ({ caller_id, role }: RequestPayload) => {
  if (
    typeof caller_id !== "string" ||
    !caller_id.trim() ||
    (role !== "teen" && role !== "parent" && role !== "coach")
  ) {
    throw new ToolServiceError(
      "invalid_request",
      "caller_id and role are required and role must be teen, parent, or coach.",
    );
  }
};

const findStudent = (studentId: unknown) =>
  typeof studentId === "string"
    ? students.find(
        (student) =>
          student.student_id.toLowerCase() === studentId.trim().toLowerCase(),
      )
    : undefined;

const canActFor = (
  payload: RequestPayload,
  student: (typeof students)[number],
) =>
  (payload.role === "parent" &&
    student.parent_ids.includes(payload.caller_id!)) ||
  (payload.role === "teen" && student.student_id === payload.caller_id) ||
  (payload.role === "coach" && student.coach_id === payload.caller_id);

const authorizeStudent = (payload: RequestPayload, studentId: unknown) => {
  requireIdentity(payload);
  if (typeof studentId !== "string" || !studentId.trim()) {
    throw new ToolServiceError(
      "invalid_request",
      "student_id is required and must be a non-empty string.",
    );
  }
  const student = findStudent(studentId);
  if (!student) {
    throw new ToolServiceError("not_found", "Student not found.");
  }
  if (!canActFor(payload, student)) {
    throw new ToolServiceError(
      "forbidden",
      "You are not allowed to access this student.",
    );
  }
  return student;
};

const appendAction = (entry: Record<string, unknown>) => {
  appendFileSync(actionLogFile, `${JSON.stringify({
    occurred_at: meta.now,
    ...entry,
  })}\n`, "utf8");
};

const nextActionId = (prefix: string, current: number) =>
  `${prefix}-${String(current).padStart(4, "0")}`;

export const listStudents = (payload: RequestPayload) => {
  requireIdentity(payload);
  const name = payload.args?.name;
  if (name !== undefined && typeof name !== "string") {
    throw new ToolServiceError(
      "invalid_request",
      "name must be a string when provided.",
    );
  }

  let result = students.filter((student) => {
    if (payload.role === "parent") {
      return student.parent_ids.includes(payload.caller_id!);
    }
    if (payload.role === "coach") {
      return student.coach_id === payload.caller_id;
    }
    return student.student_id === payload.caller_id;
  });

  if (typeof name === "string" && name.trim()) {
    const query = normalize(name);
    result = result.filter((student) => normalize(student.name).includes(query));
  }

  return {
    students: result.map((student) => ({
      student_id: student.student_id,
      name: student.name,
      grade: student.grade,
      coach_id: student.coach_id,
      status: student.status,
    })),
  };
};

export const getRoadmap = (payload: RequestPayload) => {
  const studentId = payload.args?.student_id;
  authorizeStudent(payload, studentId);

  const roadmap = roadmaps.find(
    (item) =>
      item.student_id.toLowerCase() === String(studentId).trim().toLowerCase(),
  );
  if (!roadmap) {
    throw new ToolServiceError(
      "not_found",
      "No roadmap is available for this student.",
    );
  }
  return roadmap;
};

export const listSessions = (payload: RequestPayload) => {
  const studentId = payload.args?.student_id;
  authorizeStudent(payload, studentId);

  const status = payload.args?.status;
  if (
    status !== undefined &&
    status !== "upcoming" &&
    status !== "past"
  ) {
    throw new ToolServiceError(
      "invalid_request",
      "status must be upcoming, past, or omitted.",
    );
  }

  const statusFilter =
    status === "upcoming"
      ? "scheduled"
      : status === "past"
        ? "completed"
        : undefined;

  return {
    sessions: sessions
      .filter(
        (session) =>
          session.student_id.toLowerCase() ===
            String(studentId).trim().toLowerCase() &&
          (statusFilter === undefined || session.status === statusFilter),
      )
      .sort((left, right) => Date.parse(left.start) - Date.parse(right.start))
      .map((session) => ({
        session_id: session.session_id,
        student_id: session.student_id,
        type: session.type,
        mentor_name: session.mentor_name,
        start: session.start,
        duration_min: session.duration_min,
        status: session.status,
        summary: session.summary_for_family || null,
      })),
  };
};

export const getProgress = (payload: RequestPayload) => {
  const studentId = payload.args?.student_id;
  authorizeStudent(payload, studentId);

  const fromValue = payload.args?.from;
  const toValue = payload.args?.to;
  if (
    (fromValue !== undefined && typeof fromValue !== "string") ||
    (toValue !== undefined && typeof toValue !== "string")
  ) {
    throw new ToolServiceError(
      "invalid_request",
      "from and to must be ISO dates (YYYY-MM-DD) or omitted.",
    );
  }

  const parseDate = (value: string): number | undefined => {
    const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    const slash = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
    let year: number;
    let month: number;
    let day: number;

    if (iso) {
      year = Number(iso[1]);
      month = Number(iso[2]);
      day = Number(iso[3]);
    } else if (slash) {
      day = Number(slash[1]);
      month = Number(slash[2]);
      year = Number(slash[3]);
    } else {
      return undefined;
    }

    const timestamp = Date.UTC(year, month - 1, day);
    const parsed = new Date(timestamp);
    return parsed.getUTCFullYear() === year &&
      parsed.getUTCMonth() === month - 1 &&
      parsed.getUTCDate() === day
      ? timestamp
      : undefined;
  };

  const from = fromValue ? parseDate(fromValue) : undefined;
  const to = toValue ? parseDate(toValue) : undefined;
  if (
    (fromValue && from === undefined) ||
    (toValue && to === undefined) ||
    (from !== undefined && to !== undefined && from > to)
  ) {
    throw new ToolServiceError(
      "invalid_request",
      "The date range is invalid or uses an unsupported date format.",
    );
  }

  const studentIdNormalized = String(studentId).trim().toLowerCase();
  return {
    entries: progressLogs
      .map((entry) => ({ entry, timestamp: parseDate(entry.date) }))
      .filter(
        ({ entry, timestamp }) =>
          entry.student_id.toLowerCase() === studentIdNormalized &&
          timestamp !== undefined &&
          (from === undefined || timestamp >= from) &&
          (to === undefined || timestamp <= to),
      )
      .sort((left, right) => (left.timestamp ?? 0) - (right.timestamp ?? 0))
      .map(({ entry }) => ({
        log_id: entry.log_id,
        student_id: entry.student_id,
        date: entry.date,
        text: entry.text,
      })),
  };
};

export const searchFaqs = (payload: RequestPayload) => {
  requireIdentity(payload);
  const query = payload.args?.query;
  if (typeof query !== "string" || !query.trim()) {
    throw new ToolServiceError(
      "invalid_request",
      "query is required and must be a non-empty string.",
    );
  }

  const currentByQuestion = new Map<string, (typeof faqs)[number]>();
  for (const faq of [...faqs].sort((a, b) =>
    a.updated_at.localeCompare(b.updated_at),
  )) {
    currentByQuestion.set(normalize(faq.question), faq);
  }

  const audienceAllowed = (faq: (typeof faqs)[number]) =>
    faq.audience === "all" ||
    (payload.role === "coach" && faq.audience === "internal");

  const words = (text: string) =>
    normalize(text).match(/[a-z0-9]+/g) ?? [];
  const terms = words(query).filter(
    (word) =>
      !["what", "is", "the", "a", "how", "do", "i", "can", "my"].includes(
        word,
      ),
  );

  const results = [...currentByQuestion.values()]
    .filter(audienceAllowed)
    .map((faq) => {
      const questionWords = words(faq.question);
      const answerWords = words(faq.answer);
      let score = 0;
      let matched = 0;
      for (const term of terms) {
        if (questionWords.some((word) => word.includes(term))) {
          score += 4;
          matched++;
        } else if (answerWords.some((word) => word.includes(term))) {
          score += 1;
          matched++;
        }
      }
      if (normalize(faq.question).includes(normalize(query))) score += 12;
      return { faq, score, matched };
    })
    .filter(({ matched }) => matched > 0)
    .sort(
      (left, right) =>
        right.score - left.score ||
        right.faq.updated_at.localeCompare(left.faq.updated_at),
    )
    .map(({ faq }) => ({
      faq_id: faq.faq_id,
      question: faq.question,
      answer: faq.answer,
      updated_at: faq.updated_at,
    }));

  return { results };
};

export const rescheduleSession = (payload: RequestPayload) => {
  requireIdentity(payload);
  const sessionId = payload.args?.session_id;
  const newDatetime = payload.args?.new_datetime;

  if (
    typeof sessionId !== "string" ||
    !sessionId.trim() ||
    typeof newDatetime !== "string" ||
    !newDatetime.trim()
  ) {
    throw new ToolServiceError(
      "invalid_request",
      "session_id and new_datetime are required.",
    );
  }

  const newTime = Date.parse(newDatetime);
  if (!Number.isFinite(newTime)) {
    throw new ToolServiceError(
      "invalid_request",
      "new_datetime must be a valid ISO 8601 date and time.",
    );
  }

  const session = sessions.find(
    (item) => item.session_id.toLowerCase() === sessionId.trim().toLowerCase(),
  );
  if (!session) {
    throw new ToolServiceError("not_found", "Session not found.");
  }

  const student = findStudent(session.student_id);
  if (!student || !canActFor(payload, student)) {
    throw new ToolServiceError(
      "forbidden",
      "You are not allowed to reschedule this session.",
    );
  }
  if (session.status !== "scheduled") {
    throw new ToolServiceError(
      "invalid_request",
      "Only scheduled sessions can be rescheduled.",
    );
  }
  if (newTime - Date.parse(meta.now) < 12 * 60 * 60 * 1000) {
    throw new ToolServiceError(
      "invalid_request",
      "A session must be rescheduled at least 12 hours in advance.",
    );
  }

  const newDate = new Date(newTime);
  const month = newDate.getUTCMonth();
  const day = newDate.getUTCDate();
  if (month === 11 && day >= 30) {
    throw new ToolServiceError(
      "invalid_request",
      "Sessions cannot be booked during the 30 December to 3 January winter break.",
    );
  }
  if (month === 0 && day <= 3) {
    throw new ToolServiceError(
      "invalid_request",
      "Sessions cannot be booked during the 30 December to 3 January winter break.",
    );
  }

  const conflict = sessions.find(
    (item) =>
      item.student_id === session.student_id &&
      item.session_id !== session.session_id &&
      item.status === "scheduled" &&
      Date.parse(item.start) === newTime,
  );
  if (conflict) {
    throw new ToolServiceError(
      "invalid_request",
      "The student already has a session at that date and time.",
    );
  }

  let monthlyReschedules = 0;
  if (existsSync(actionLogFile)) {
    const now = new Date(meta.now);
    monthlyReschedules = readFileSync(actionLogFile, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        try {
          return JSON.parse(line) as Record<string, unknown>;
        } catch {
          return null;
        }
      })
      .filter(
        (entry): entry is Record<string, unknown> =>
          entry !== null &&
          entry.action === "reschedule_session" &&
          entry.student_id === session.student_id &&
          typeof entry.occurred_at === "string" &&
          new Date(entry.occurred_at).getUTCMonth() === now.getUTCMonth() &&
          new Date(entry.occurred_at).getUTCFullYear() ===
            now.getUTCFullYear(),
      ).length;
  }
  if (monthlyReschedules >= 3) {
    throw new ToolServiceError(
      "invalid_request",
      "The student has reached the monthly limit of 3 reschedules.",
    );
  }

  session.start = newDatetime;
  writeFileSync(sessionsFile, `${JSON.stringify(sessions, null, 2)}\n`, "utf8");

  appendAction({
    action: "reschedule_session",
    caller_id: payload.caller_id,
    role: payload.role,
    session_id: session.session_id,
    student_id: session.student_id,
    new_datetime: newDatetime,
  });

  return {
    session: {
      session_id: session.session_id,
      student_id: session.student_id,
      type: session.type,
      mentor_name: session.mentor_name,
      start: session.start,
      duration_min: session.duration_min,
      status: session.status,
      summary: session.summary_for_family || null,
    },
  };
};

export const escalateToCoach = (payload: RequestPayload) => {
  const studentId = payload.args?.student_id;
  const student = authorizeStudent(payload, studentId);
  const reason = payload.args?.reason;
  const summary = payload.args?.summary;

  if (
    typeof reason !== "string" ||
    !reason.trim() ||
    typeof summary !== "string" ||
    !summary.trim()
  ) {
    throw new ToolServiceError(
      "invalid_request",
      "reason and summary are required non-empty strings.",
    );
  }

  const task = {
    task_id: nextActionId("T", nextTaskId++),
    student_id: student.student_id,
    coach_id: student.coach_id,
    reason: reason.trim(),
  };
  appendAction({
    action: "escalate_to_coach",
    caller_id: payload.caller_id,
    role: payload.role,
    student_id: student.student_id,
    task_id: task.task_id,
    coach_id: student.coach_id,
    reason: reason.trim(),
    summary: summary.trim(),
  });
  return { task };
};

export const logFeedback = (payload: RequestPayload) => {
  const studentId = payload.args?.student_id;
  const student = authorizeStudent(payload, studentId);
  const text = payload.args?.text;

  if (typeof text !== "string" || !text.trim()) {
    throw new ToolServiceError(
      "invalid_request",
      "text is required and must be a non-empty string.",
    );
  }

  const feedback = {
    feedback_id: nextActionId("FB", nextFeedbackId++),
    student_id: student.student_id,
  };
  appendAction({
    action: "log_feedback",
    caller_id: payload.caller_id,
    role: payload.role,
    student_id: student.student_id,
    feedback_id: feedback.feedback_id,
    text: text.trim(),
  });
  return { feedback };
};

export const resetData = () => {
  sessions.splice(0, sessions.length, ...structuredClone(originalSessions));
  writeFileSync(sessionsFile, `${JSON.stringify(sessions, null, 2)}\n`, "utf8");
  writeFileSync(actionLogFile, "", "utf8");
  nextTaskId = 1;
  nextFeedbackId = 1;
  return { reset: true };
};
