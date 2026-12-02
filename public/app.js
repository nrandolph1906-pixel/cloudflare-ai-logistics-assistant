"use strict";

const $ = id => document.getElementById(id);
let selected = null;
let busy = false;

function message(text) {
  const p = document.createElement("p");
  p.className = "message";
  p.textContent = text;
  $("conversation").append(p);
  $("conversation").scrollTop = $("conversation").scrollHeight;
}

function controls() {
  document.querySelectorAll("button, input").forEach(el => {
    el.disabled = busy;
  });

  $("investigate").disabled =
    busy || selected?.status !== "OPEN";

  $("resolve").disabled =
    busy || selected?.status !== "INVESTIGATING";
}

async function execute(task) {
  if (busy) return;
  busy = true;
  controls();
  $("notice").textContent = "Processing request...";

  try {
    await task();
    $("notice").textContent = "Ready.";
  } catch (error) {
    $("notice").textContent =
      "Request failed: " + error.message +
      ". Refresh case history before retrying.";
  } finally {
    busy = false;
    controls();
  }
}

async function api(path, method = "GET", body) {
  const options = { method, cache: "no-store" };

  if (body !== undefined) {
    options.headers = { "Content-Type": "application/json" };
    options.body = JSON.stringify(body);
  }

  const response = await fetch(path, options);
  const data = await response.json();

  if (!response.ok) {
    throw new Error(
      data.error || "HTTP " + response.status
    );
  }

  return data;
}

async function loadCases() {
  const data = await api("/api/cases");
  const cases = data.cases;
  $("caseList").replaceChildren();

  for (const [status, id] of [
    ["OPEN", "openCount"],
    ["INVESTIGATING", "investigatingCount"],
    ["RESOLVED", "resolvedCount"]
  ]) {
    $(id).textContent =
      cases.filter(c => c.status === status).length;
  }

  if (!cases.length) {
    $("caseList").textContent = "No saved cases.";
  }

  for (const record of cases) {
    const button = document.createElement("button");
    button.className = "secondary case-button";
    button.textContent =
      record.scenario_id + " | " + record.priority +
      "\n" + record.status +
      "\n" + record.case_id.slice(0, 8);

    button.addEventListener("click", () =>
      execute(() => openCase(record.case_id))
    );

    $("caseList").append(button);
  }
}

function field(label, value) {
  const title = document.createElement("h3");
  title.textContent = label;
  $("assessment").append(title);

  if (Array.isArray(value)) {
    const list = document.createElement("ul");

    for (const item of value) {
      const li = document.createElement("li");
      li.textContent = item;
      list.append(li);
    }

    if (!value.length) {
      const li = document.createElement("li");
      li.textContent = "None identified.";
      list.append(li);
    }

    $("assessment").append(list);
  } else {
    const p = document.createElement("p");
    p.textContent = String(value ?? "");
    $("assessment").append(p);
  }
}

async function openCase(id) {
  const data = await api(
    "/api/cases/" + encodeURIComponent(id)
  );

  selected = data.case;
  $("caseStatus").textContent = selected.status;
  $("assessment").replaceChildren();

  field("Case ID", selected.case_id);
  field("Classification", selected.assessment.classification);
  field("Priority", selected.priority);
  field("Confirmed facts", selected.assessment.confirmed_facts);
  field("Unknown information", selected.assessment.unknowns);
  field("Assumptions", selected.assessment.assumptions);
  field("Operational impact", selected.assessment.operational_impact);
  field("Immediate actions", selected.assessment.immediate_actions);
  field("Escalation", selected.assessment.escalation);
  field("Stakeholder draft - review required",
    selected.assessment.stakeholder_update);

  $("history").replaceChildren();

  for (const event of data.events) {
    const p = document.createElement("p");
    p.textContent =
      event.new_status + " | " +
      new Date(event.created_at).toLocaleString();
    $("history").append(p);
  }

  message("Retrieved case " + id.slice(0, 8) + ".");
  controls();
}

async function createCase() {
  message("You: Analyze SYN-001.");

  const data = await api("/api/cases", "POST", {
    scenarioId: "SYN-001"
  });

  message("Assistant: Assessment generated and case saved.");

  await openCase(data.case_id);
  await loadCases();
}

async function changeStatus(status) {
  if (!selected) throw new Error("Select a case first");

  const expected = status === "INVESTIGATING"
    ? "OPEN" : "INVESTIGATING";

  if (selected.status !== expected) {
    throw new Error("Invalid status transition");
  }

  const id = selected.case_id;

  await api("/api/cases/" + encodeURIComponent(id), "PATCH", {
    status,
    revision: selected.revision
  });

  message("Assistant: Case status changed to " + status + ".");

  await openCase(id);
  await loadCases();
}

$("analyze").addEventListener("click", () =>
  execute(createCase)
);

$("refresh").addEventListener("click", () =>
  execute(loadCases)
);

$("investigate").addEventListener("click", () =>
  execute(() => changeStatus("INVESTIGATING"))
);

$("resolve").addEventListener("click", () =>
  execute(() => changeStatus("RESOLVED"))
);

$("chatForm").addEventListener("submit", event => {
  event.preventDefault();
  const command = $("chatInput").value.trim().toLowerCase();
  $("chatInput").value = "";

  if (command === "analyze syn-001") {
    execute(createCase);
  } else if (command === "list cases") {
    execute(loadCases);
  } else if (command === "investigate") {
    execute(() => changeStatus("INVESTIGATING"));
  } else if (command === "resolve") {
    execute(() => changeStatus("RESOLVED"));
  } else {
    message(
      "Supported commands: analyze SYN-001, list cases, " +
      "investigate, resolve. Do not enter real shipment data."
    );
  }
});

execute(loadCases);
