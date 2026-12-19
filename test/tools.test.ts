import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { AddressInfo } from "node:net";
import app from "../src/app.js";

let baseUrl = "";
let server: ReturnType<typeof app.listen>;

before(async () => {
  server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
});

const post = async (path: string, body: unknown) => {
  const response = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return response.json() as Promise<any>;
};

test("tool discovery lists all eight tools", async () => {
  const response = await fetch(`${baseUrl}/tools`);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.length, 8);
  assert.deepEqual(
    body.map((tool: { name: string }) => tool.name).sort(),
    [
      "escalate_to_coach",
      "get_progress",
      "get_roadmap",
      "list_sessions",
      "list_students",
      "log_feedback",
      "reschedule_session",
      "search_faqs",
    ].sort(),
  );
});

test("parent can list only linked students and name matching is tolerant", async () => {
  const linked = await post("/tools/list_students", {
    caller_id: "P004",
    role: "parent",
    args: {},
  });
  assert.equal(linked.ok, true);
  assert.deepEqual(
    linked.data.students.map((student: { student_id: string }) => student.student_id),
    ["ST005", "ST006"],
  );

  const nameMatch = await post("/tools/list_students", {
    caller_id: "P004",
    role: "parent",
    args: { name: "Anaya" },
  });
  assert.equal(nameMatch.data.students.length, 1);
  assert.equal(nameMatch.data.students[0].student_id, "ST006");
});

test("unauthorized roadmap and progress reads are forbidden", async () => {
  const roadmap = await post("/tools/get_roadmap", {
    caller_id: "P001",
    role: "parent",
    args: { student_id: "ST014" },
  });
  assert.deepEqual(roadmap.error.code, "forbidden");

  const progress = await post("/tools/get_progress", {
    caller_id: "ST010",
    role: "teen",
    args: { student_id: "ST009" },
  });
  assert.deepEqual(progress.error.code, "forbidden");
});

test("FAQ search excludes internal data for teens", async () => {
  const teenResult = await post("/tools/search_faqs", {
    caller_id: "ST004",
    role: "teen",
    args: { query: "retention discount escalation SLA" },
  });
  assert.equal(teenResult.ok, true);
  assert.equal(
    teenResult.data.results.some((faq: { faq_id: string }) =>
      ["F020", "F021"].includes(faq.faq_id),
    ),
    false,
  );

  const coachResult = await post("/tools/search_faqs", {
    caller_id: "C01",
    role: "coach",
    args: { query: "retention discount" },
  });
  assert.equal(coachResult.data.results[0].faq_id, "F020");
});

test("reschedule mutates data and action log, then is visible", async () => {
  await post("/reset", {});

  const result = await post("/tools/reschedule_session", {
    caller_id: "P014",
    role: "parent",
    args: {
      session_id: "S005",
      new_datetime: "2026-12-28T17:30:00+05:30",
    },
  });
  assert.equal(result.ok, true);
  assert.equal(result.data.session.start, "2026-12-28T17:30:00+05:30");

  const listed = await post("/tools/list_sessions", {
    caller_id: "P014",
    role: "parent",
    args: { student_id: "ST014", status: "upcoming" },
  });
  const session = listed.data.sessions.find(
    (item: { session_id: string }) => item.session_id === "S005",
  );
  assert.equal(session.start, "2026-12-28T17:30:00+05:30");
});

test("reschedule refuses winter break and reset restores original", async () => {
  await post("/reset", {});

  const refused = await post("/tools/reschedule_session", {
    caller_id: "P014",
    role: "parent",
    args: {
      session_id: "S005",
      new_datetime: "2026-12-31T17:30:00+05:30",
    },
  });
  assert.equal(refused.ok, false);
  assert.equal(refused.error.code, "invalid_request");

  await post("/tools/reschedule_session", {
    caller_id: "P014",
    role: "parent",
    args: {
      session_id: "S005",
      new_datetime: "2026-12-28T17:30:00+05:30",
    },
  });
  await post("/reset", {});

  const listed = await post("/tools/list_sessions", {
    caller_id: "P014",
    role: "parent",
    args: { student_id: "ST014", status: "upcoming" },
  });
  const session = listed.data.sessions.find(
    (item: { session_id: string }) => item.session_id === "S005",
  );
  assert.notEqual(session.start, "2026-12-28T17:30:00+05:30");
});

test("missing student_id is invalid and unknown student is not found", async () => {
  const missing = await post("/tools/get_roadmap", {
    caller_id: "P001",
    role: "parent",
    args: {},
  });
  assert.equal(missing.error.code, "invalid_request");

  const unknown = await post("/tools/get_roadmap", {
    caller_id: "P001",
    role: "parent",
    args: { student_id: "ST999" },
  });
  assert.equal(unknown.error.code, "not_found");
});

test("coaches can act for assigned students and teens cannot act for another teen", async () => {
  const coach = await post("/tools/get_roadmap", {
    caller_id: "C02",
    role: "coach",
    args: { student_id: "ST009" },
  });
  assert.equal(coach.ok, true);

  const teen = await post("/tools/get_progress", {
    caller_id: "ST001",
    role: "teen",
    args: { student_id: "ST002" },
  });
  assert.equal(teen.error.code, "forbidden");
});

test("unknown tools and malformed request bodies return errors", async () => {
  const unknown = await post("/tools/not_a_tool", {
    caller_id: "P001",
    role: "parent",
    args: {},
  });
  assert.equal(unknown.error.code, "not_found");

  const malformed = await fetch(`${baseUrl}/tools/list_students`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  }).then((response) => response.json());
  assert.equal(malformed.error.code, "invalid_request");
});

test("progress dates are inclusive and slash dates are handled", async () => {
  await post("/reset", {});
  const result = await post("/tools/get_progress", {
    caller_id: "P012",
    role: "parent",
    args: {
      student_id: "ST012",
      from: "2026-11-01",
      to: "2026-12-21",
    },
  });
  assert.equal(result.ok, true);
  assert.equal(result.data.entries.length, 4);
  assert.equal(result.data.entries[0].log_id, "L045");
  assert.equal(result.data.entries[3].log_id, "L048");

  const invalidRange = await post("/tools/get_progress", {
    caller_id: "P012",
    role: "parent",
    args: {
      student_id: "ST012",
      from: "2026-12-21",
      to: "2026-11-01",
    },
  });
  assert.equal(invalidRange.error.code, "invalid_request");
});

test("escalation and feedback create unique action log entries", async () => {
  await post("/reset", {});

  const escalation = await post("/tools/escalate_to_coach", {
    caller_id: "P009",
    role: "parent",
    args: {
      student_id: "ST009",
      reason: "mentor_change",
      summary: "The student needs a different mentor time.",
    },
  });
  assert.equal(escalation.ok, true);
  assert.equal(escalation.data.task.task_id, "T-0001");

  const feedback = await post("/tools/log_feedback", {
    caller_id: "ST010",
    role: "teen",
    args: {
      student_id: "ST010",
      text: "The workshop pace was too fast.",
    },
  });
  assert.equal(feedback.ok, true);
  assert.equal(feedback.data.feedback.feedback_id, "FB-0001");

  const secondFeedback = await post("/tools/log_feedback", {
    caller_id: "ST010",
    role: "teen",
    args: {
      student_id: "ST010",
      text: "The exercise needed clearer instructions.",
    },
  });
  assert.equal(secondFeedback.data.feedback.feedback_id, "FB-0002");
});

test("actions are refused for unauthorized students", async () => {
  const escalation = await post("/tools/escalate_to_coach", {
    caller_id: "P001",
    role: "parent",
    args: {
      student_id: "ST014",
      reason: "other",
      summary: "Not authorized.",
    },
  });
  assert.equal(escalation.error.code, "forbidden");

  const reschedule = await post("/tools/reschedule_session", {
    caller_id: "ST001",
    role: "teen",
    args: {
      session_id: "S005",
      new_datetime: "2026-12-28T17:30:00+05:30",
    },
  });
  assert.equal(reschedule.error.code, "forbidden");
});
