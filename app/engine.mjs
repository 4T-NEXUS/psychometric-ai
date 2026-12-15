/* Practice-engine rules for the local app and for node tests.
   No network, no storage, no official exam facts. */

export const DIFFICULTY_LEVELS = [1, 2, 3, 4, 5];
export const MINI_LIMIT_MS = 12 * 60 * 1000;
export const PRACTICE_SIZE = 10;
export const REPORTS_TO_CLOSE = 2;
export const CODE_TTL_MS = 10 * 60 * 1000;

export function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}

export function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(value));
}

export function isLocalMode(config) {
  const url = String((config && config.SUPABASE_URL) || "").trim();
  const key = String((config && config.SUPABASE_ANON_KEY) || "").trim();
  return !url || !key;
}

export function goatCounterOn(config) {
  return !!(config && config.GOATCOUNTER_ENABLED === true && String(config.GOATCOUNTER_SITE || "").trim());
}

/* ok | denied | expired | invalid */
export function accessState(email, allowlist, nowMs, untilIso) {
  if (!isValidEmail(email)) return "invalid";
  const until = Date.parse(untilIso);
  if (!Number.isFinite(until)) return "invalid";
  if (nowMs > until) return "expired";
  const needle = normalizeEmail(email);
  const allowed = (allowlist || []).some(function (item) { return normalizeEmail(item) === needle; });
  return allowed ? "ok" : "denied";
}

export function sixDigitCode(rng) {
  let out = "";
  for (let i = 0; i < 6; i++) out += String(Math.floor(rng() * 10));
  return out;
}

export function codeStillValid(record, nowMs) {
  if (!record || typeof record.code !== "string" || record.code.length !== 6) return false;
  return Number(record.exp) > nowMs;
}

export function mcqPool(questions, closedIds) {
  const closed = closedIds || new Set();
  return (questions || []).filter(function (q) {
    return q && q.kind === "mcq" && q.status !== "closed" && !closed.has(q.id) &&
      Array.isArray(q.choices) && q.choices.length === 4 &&
      Number.isInteger(q.answer) && q.answer >= 0 && q.answer < 4;
  });
}

function shuffle(list, rng) {
  const arr = list.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

/* Passage questions travel as one block so a text is not split across a session. */
export function pickQuestions(questions, filter, n, rng) {
  const want = Math.max(0, n | 0);
  const pool = mcqPool(questions, filter && filter.closedIds).filter(function (q) {
    if (filter && filter.domain && q.domain !== filter.domain) return false;
    if (filter && filter.topic && q.topic !== filter.topic) return false;
    if (filter && filter.difficulty && q.difficulty !== filter.difficulty) return false;
    if (filter && filter.ids && filter.ids.indexOf(q.id) === -1) return false;
    return true;
  });
  const seen = new Set();
  const blocks = [];
  pool.forEach(function (q) {
    if (seen.has(q.id)) return;
    if (q.passageId) {
      const group = pool.filter(function (item) { return item.passageId === q.passageId; });
      group.forEach(function (item) { seen.add(item.id); });
      blocks.push(group);
    } else {
      seen.add(q.id);
      blocks.push([q]);
    }
  });
  const ordered = shuffle(blocks, rng || Math.random);
  const out = [];
  for (let i = 0; i < ordered.length; i++) {
    const block = ordered[i];
    if (out.length + block.length <= want) out.push.apply(out, block);
    else if (out.length === 0) out.push.apply(out, block);
  }
  return out;
}

export function flushShownTime(run, nowMs) {
  if (!run || !run.shownId || !run.shownAt) return run;
  const bucket = run.marks[run.shownId] || { choice: null, ms: 0 };
  bucket.ms += Math.max(0, nowMs - run.shownAt);
  run.marks[run.shownId] = bucket;
  run.shownAt = nowMs;
  return run;
}

export function gradeRun(run) {
  const answers = (run.questions || []).map(function (q) {
    const mark = (run.marks && run.marks[q.id]) || { choice: null, ms: 0 };
    const choice = mark.choice;
    return {
      id: q.id,
      choice: choice,
      correct: choice === q.answer,
      ms: mark.ms || 0
    };
  });
  const total = answers.length;
  const correct = answers.filter(function (a) { return a.correct; }).length;
  const ms = answers.reduce(function (sum, a) { return sum + a.ms; }, 0);
  return {
    answers: answers,
    total: total,
    correct: correct,
    pct: total ? Math.round((correct / total) * 100) : 0,
    avgMs: total ? Math.round(ms / total) : 0
  };
}

export function mistakeIds(sessions) {
  const wrong = new Map();
  (sessions || []).forEach(function (session) {
    (session.answers || []).forEach(function (answer) {
      if (answer.correct) wrong.delete(answer.id);
      else wrong.set(answer.id, true);
    });
  });
  return Array.from(wrong.keys());
}

export function accuracyByTopic(sessions, questionsById) {
  const rows = new Map();
  (sessions || []).forEach(function (session) {
    (session.answers || []).forEach(function (answer) {
      const q = questionsById[answer.id];
      if (!q) return;
      const row = rows.get(q.topic) || { topic: q.topic, domain: q.domain, answered: 0, correct: 0, ms: 0 };
      row.answered += 1;
      row.ms += answer.ms || 0;
      if (answer.correct) row.correct += 1;
      rows.set(q.topic, row);
    });
  });
  return Array.from(rows.values()).map(function (row) {
    row.pct = row.answered ? Math.round((row.correct / row.answered) * 100) : 0;
    row.avgMs = row.answered ? Math.round(row.ms / row.answered) : 0;
    return row;
  });
}

export function reportCount(reports, questionId) {
  return (reports || []).filter(function (r) { return r.questionId === questionId; }).length;
}

export function closedIdsFromReports(reports) {
  const counts = new Map();
  (reports || []).forEach(function (r) {
    counts.set(r.questionId, (counts.get(r.questionId) || 0) + 1);
  });
  const closed = new Set();
  counts.forEach(function (n, id) {
    if (n >= REPORTS_TO_CLOSE) closed.add(id);
  });
  return closed;
}

export function clockLabel(ms) {
  const safe = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
}

export function remainingMs(run, nowMs) {
  if (!run || !run.deadline) return null;
  return run.deadline - nowMs;
}
