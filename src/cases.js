import { analyze, SCENARIO } from "./analyze.js";

function json(data, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store" }
  });
}

function failure(error, status) {
  return json({ error }, status);
}

const previousStatus = new Map([
  ["INVESTIGATING", "OPEN"],
  ["RESOLVED", "INVESTIGATING"]
]);

async function createCase(request, env) {
  const result = await analyze(request, env);

  if (!result.ok) return result;

  const data = await result.json();
  const assessment = data.assessment;
  const id = crypto.randomUUID();
  const timestamp = new Date().toISOString();

  await env.DB.batch([
    env.DB.prepare(`
      INSERT INTO cases (
        case_id, scenario_id, scenario_text, model,
        assessment_json, priority, status,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'OPEN', ?, ?)
    `).bind(
      id,
      data.scenarioId,
      SCENARIO,
      data.model,
      JSON.stringify(assessment),
      assessment.priority,
      timestamp,
      timestamp
    ),

    env.DB.prepare(`
      INSERT INTO case_events (
        event_id, case_id, event_type,
        previous_status, new_status, created_at
      ) VALUES (?, ?, 'CREATED', NULL, 'OPEN', ?)
    `).bind(crypto.randomUUID(), id, timestamp)
  ]);

  return json({
    case_id: id,
    status: "OPEN",
    revision: 1,
    assessment,
    human_review_required: true
  }, 201);
}

async function listCases(db) {
  const result = await db.prepare(`
    SELECT case_id, scenario_id, priority,
           status, revision, created_at, updated_at
    FROM cases
    ORDER BY created_at DESC, case_id DESC
    LIMIT 50
  `).all();

  return json({ cases: result.results });
}

async function getCase(db, id) {
  const row = await db.prepare(`
    SELECT * FROM cases WHERE case_id = ?
  `).bind(id).first();

  if (!row) return failure("Case not found", 404);

  const history = await db.prepare(`
    SELECT event_id, event_type, previous_status,
           new_status, created_at
    FROM case_events
    WHERE case_id = ?
    ORDER BY rowid
  `).bind(id).all();

  const { assessment_json, ...record } = row;

  return json({
    case: {
      ...record,
      synthetic: true,
      human_review_required: true,
      assessment: JSON.parse(assessment_json)
    },
    events: history.results
  });
}

async function updateCase(request, db, id) {
  if (request.headers.get("content-type")
      ?.split(";")[0].trim().toLowerCase()
      !== "application/json") {
    return failure("JSON required", 415);
  }

  let input;

  try {
    const text = await request.text();

    if (text.length > 2048) {
      return failure("Request too large", 413);
    }

    input = JSON.parse(text);
  } catch {
    return failure("Invalid JSON", 400);
  }

  if (!input ||
      typeof input !== "object" ||
      Array.isArray(input) ||
      Object.keys(input).length !== 2 ||
      !previousStatus.has(input.status) ||
      !Number.isSafeInteger(input.revision) ||
      input.revision < 1) {
    return failure("Invalid status or revision", 400);
  }

  const previous = previousStatus.get(input.status);
  const timestamp = new Date().toISOString();

  const results = await db.batch([
    db.prepare(`
      INSERT INTO case_events (
        event_id, case_id, event_type,
        previous_status, new_status, created_at
      )
      SELECT ?, case_id, 'STATUS_CHANGED',
             status, ?, ?
      FROM cases
      WHERE case_id = ?
        AND revision = ?
        AND status = ?
    `).bind(
      crypto.randomUUID(), input.status,
      timestamp, id, input.revision, previous
    ),

    db.prepare(`
      UPDATE cases
      SET status = ?,
          revision = revision + 1,
          updated_at = ?
      WHERE case_id = ?
        AND revision = ?
        AND status = ?
    `).bind(
      input.status, timestamp, id,
      input.revision, previous
    )
  ]);

  if (results[1].meta.changes !== 1) {
    const existing = await db.prepare(`
      SELECT case_id FROM cases WHERE case_id = ?
    `).bind(id).first();

    return existing
      ? failure("Status or revision conflict", 409)
      : failure("Case not found", 404);
  }

  return json({
    case_id: id,
    status: input.status,
    revision: input.revision + 1
  });
}

export async function handleCases(request, env) {
  const path = new URL(request.url).pathname;
  const db = env?.DB;

  if (!db || typeof db.prepare !== "function") {
    return failure("Database binding unavailable", 503);
  }

  try {
    if (path === "/api/cases") {
      if (request.method === "POST") {
        return await createCase(request, env);
      }

      if (request.method === "GET") {
        return await listCases(db);
      }

      return failure("Method not allowed", 405);
    }

    const match = path.match(
      /^\/api\/cases\/([a-f0-9-]{36})$/i
    );

    if (!match) return failure("Invalid case ID", 400);

    if (request.method === "GET") {
      return await getCase(db, match[1]);
    }

    if (request.method === "PATCH") {
      return await updateCase(request, db, match[1]);
    }

    return failure("Method not allowed", 405);
  } catch {
    console.error("[D1_DIAGNOSTIC] Case operation failed");
    return failure("Database operation failed", 500);
  }
}
