import {
  DIFFICULTY_LEVELS, PRACTICE_SIZE, MINI_LIMIT_MS, CODE_TTL_MS, REPORTS_TO_CLOSE,
  normalizeEmail, isLocalMode, goatCounterOn, accessState, sixDigitCode, codeStillValid,
  pickQuestions, flushShownTime, gradeRun, mistakeIds, accuracyByTopic,
  reportCount, closedIdsFromReports, clockLabel, remainingMs
} from "./engine.mjs";

const cfg = window.APP_CONFIG || {};
const app = document.getElementById("app");
const who = document.getElementById("who");
const OTP_KEY = "pai.otp.v1";
const SESSION_KEY = "pai.session.v1";

const state = {
  screen: "boot",
  email: "",
  error: "",
  info: "",
  syncError: "",
  bank: null,
  passages: {},
  topics: {},
  localCode: "",
  setup: { mode: "practice", domain: "quant", topic: "", difficulty: 0 },
  run: null,
  review: null,
  reportFor: ""
};

let sb = null;
let timer = 0;
let lastScreen = "";

function esc(value) {
  return String(value == null ? "" : value).replace(/[&<>"']/g, function (ch) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
  });
}

function progressKey(email) { return "pai.progress.v1." + normalizeEmail(email); }
function activeKey(email) { return "pai.active.v1." + normalizeEmail(email); }

function loadProgress(email) {
  try {
    const parsed = JSON.parse(localStorage.getItem(progressKey(email)) || "");
    if (parsed && Array.isArray(parsed.sessions) && Array.isArray(parsed.reports)) return parsed;
  } catch (err) { /* empty store */ }
  return { sessions: [], reports: [] };
}

function saveProgress(email, progress) {
  localStorage.setItem(progressKey(email), JSON.stringify(progress));
}

function questionsById() {
  const map = {};
  (state.bank.questions || []).forEach(function (q) { map[q.id] = q; });
  return map;
}

function topicName(id) {
  const topic = (state.bank.topics || []).find(function (item) { return item.id === id; });
  return topic ? topic.name : id;
}

function domainName(id) {
  return { quant: "כמותי", verbal: "מילולי", writing: "כתיבה" }[id] || id;
}

function untilText() {
  const when = new Date(cfg.ACCESS_UNTIL);
  if (!Number.isFinite(when.getTime())) return "";
  return new Intl.DateTimeFormat("he-IL", {
    timeZone: "Asia/Jerusalem", day: "numeric", month: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit"
  }).format(when);
}

function closedNow() {
  return closedIdsFromReports(loadProgress(state.email).reports);
}

function stopTimer() {
  if (timer) clearInterval(timer);
  timer = 0;
}

function mountGoat() {
  if (!goatCounterOn(cfg) || document.getElementById("goatcounter")) return;
  const site = String(cfg.GOATCOUNTER_SITE).trim();
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/i.test(site)) return;
  const script = document.createElement("script");
  script.id = "goatcounter";
  script.async = true;
  script.src = "https://gc.zgo.at/count.js";
  script.dataset.goatcounter = "https://" + site + ".goatcounter.com/count";
  document.body.appendChild(script);
}

function render() {
  stopTimer();
  const changed = lastScreen !== state.screen;
  lastScreen = state.screen;
  who.textContent = state.email && state.screen !== "login" && state.screen !== "code" && state.screen !== "denied" ? state.email : "";
  app.dataset.screen = state.screen;
  app.innerHTML = view();
  if (state.screen === "run") startTimer();
  if (changed) app.focus();
}

function view() {
  if (state.screen === "boot") return "<p>טוען את התרגול...</p>";
  if (state.screen === "login") return loginView();
  if (state.screen === "code") return codeView();
  if (state.screen === "denied") return deniedView();
  if (state.screen === "home") return homeView();
  if (state.screen === "setup") return setupView();
  if (state.screen === "run") return runView();
  if (state.screen === "review") return reviewView();
  if (state.screen === "progress") return progressView();
  if (state.screen === "mistakes") return mistakesView();
  return "<p>המסך לא נמצא.</p>";
}

function banner() {
  const local = isLocalMode(cfg)
    ? '<p class="note">מצב מקומי: אין שרת, וההתקדמות נשמרת רק בדפדפן הזה. אין כאן הגנה אמיתית.</p>' +
      '<p class="note">שאלות לדוגמה שנכתבו לבדיקת המערכת. הן לא שאלות של מאל"ו, והן לא עברו בדיקה של מודל שני.</p>'
    : "";
  const sync = state.syncError ? '<p class="err">' + esc(state.syncError) + "</p>" : "";
  return local + sync;
}

function loginView() {
  const partial = (String(cfg.SUPABASE_URL || "").trim() || String(cfg.SUPABASE_ANON_KEY || "").trim()) && isLocalMode(cfg)
    ? '<p class="err">הגדרת Supabase חלקית, ולכן נשארים במצב מקומי.</p>' : "";
  return '<h1>כניסה לתרגול</h1>' + partial + banner() +
    '<form id="login-form"><label for="email">אימייל</label>' +
    '<input id="email" name="email" type="email" autocomplete="username" inputmode="email" required dir="ltr">' +
    (state.error ? '<p id="gate-error" class="err">' + esc(state.error) + "</p>" : "") +
    '<button id="send-code" class="btn big" type="submit">שליחת קוד</button></form>' +
    '<p class="small">גישה עד ' + esc(untilText()) + '.</p>';
}

function codeView() {
  const local = state.localCode
    ? '<p class="note">מצב מקומי: הקוד לא נשלח במייל. הקוד הוא <b id="local-code" dir="ltr">' + esc(state.localCode) + "</b></p>"
    : '<p class="note">שלחנו קוד אל <b dir="ltr">' + esc(state.email) + "</b>. אפשר גם לפתוח את קישור הקסם מאותו מייל.</p>";
  return '<h1>הזנת קוד</h1>' + local +
    '<form id="code-form"><label for="otp">קוד בן 6 ספרות</label>' +
    '<input id="otp" name="otp" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required dir="ltr">' +
    (state.error ? '<p class="err">' + esc(state.error) + "</p>" : "") +
    '<div class="stack"><button id="enter" class="btn big" type="submit">כניסה</button>' +
    '<button class="btn ghost big" type="button" data-act="back-login">מייל אחר</button></div></form>';
}

function deniedView() {
  const title = state.error === "expired" ? "הגישה הסתיימה" : "אין גישה";
  const text = state.error === "expired"
    ? "תוקף הגישה הוא עד " + untilText() + "."
    : "המייל הזה לא ברשימת הגישה.";
  return '<h1 id="denied">' + esc(title) + "</h1><p>" + esc(text) + '</p>' +
    '<button class="btn big" type="button" data-act="back-login">חזרה</button>';
}

function homeView() {
  const n = (state.bank.questions || []).filter(function (q) { return q.kind === "mcq"; }).length;
  return '<h1>תרגול</h1>' + banner() +
    '<p>שלום. גישה עד ' + esc(untilText()) + '. ' + (isLocalMode(cfg) ? "בבנק לדוגמה יש " : "בבנק יש ") + n + ' שאלות.</p>' +
    '<div class="stack">' +
    '<button id="start-practice" class="btn big" type="button" data-act="setup" data-mode="practice">תרגול: עד 10 שאלות</button>' +
    '<button id="start-mini" class="btn gold big" type="button" data-act="setup" data-mode="mini">מיני סימולציה: 10 שאלות, 12 דקות</button>' +
    '<button id="go-progress" class="btn ghost big" type="button" data-act="progress">התקדמות</button>' +
    '<button id="go-mistakes" class="btn ghost big" type="button" data-act="mistakes">מחברת טעויות</button>' +
    '<button id="logout" class="btn ghost big" type="button" data-act="logout">יציאה</button></div>';
}

function setupView() {
  const mode = state.setup.mode;
  const topics = (state.bank.topics || []).filter(function (topic) { return topic.domain === state.setup.domain; });
  const topicOptions = '<option value="">כל הנושאים</option>' + topics.map(function (topic) {
    return '<option value="' + esc(topic.id) + '"' + (state.setup.topic === topic.id ? " selected" : "") + ">" + esc(topic.name) + "</option>";
  }).join("");
  const diffs = [["0", "כל הרמות"]].concat(DIFFICULTY_LEVELS.map(function (level) {
    return [String(level), String(level)];
  })).map(function (pair) {
    return '<option value="' + pair[0] + '"' + (String(state.setup.difficulty) === pair[0] ? " selected" : "") + ">" + pair[1] + "</option>";
  }).join("");
  return '<h1>' + (mode === "mini" ? "מיני סימולציה" : "תרגול") + "</h1>" +
    '<form id="setup-form"><label for="domain">תחום</label><select id="domain" name="domain">' +
    '<option value="quant"' + (state.setup.domain === "quant" ? " selected" : "") + '>כמותי</option>' +
    '<option value="verbal"' + (state.setup.domain === "verbal" ? " selected" : "") + ">מילולי</option></select>" +
    (mode === "practice"
      ? '<label for="topic">נושא</label><select id="topic" name="topic">' + topicOptions + "</select>" +
        '<label for="difficulty">קושי</label><select id="difficulty" name="difficulty">' + diffs + "</select>"
      : '<p class="small">10 שאלות מעורבות מהתחום, עם שעון של 12 דקות. השעון נעצר בסיום.</p>') +
    (state.error ? '<p class="err">' + esc(state.error) + "</p>" : "") +
    '<div class="stack"><button id="begin" class="btn big" type="submit">התחלה</button>' +
    '<button class="btn ghost big" type="button" data-act="home">ביטול</button></div></form>';
}

function runView() {
  const run = state.run;
  const q = run.questions[run.index];
  const passage = q.passageId ? state.passages[q.passageId] : "";
  const mark = run.marks[q.id] || { choice: null, ms: 0 };
  const left = run.deadline ? remainingMs(run, Date.now()) : (Date.now() - run.startedAt);
  const late = run.deadline && left != null && left < 60000;
  const options = q.choices.map(function (choice, index) {
    const sel = mark.choice === index ? " sel" : "";
    return '<button type="button" class="opt' + sel + '" data-act="pick" data-choice="' + index + '" id="opt-' + index + '">' +
      '<span class="l">' + (index + 1) + "</span><span>" + esc(choice) + "</span></button>";
  }).join("");
  const dots = run.questions.map(function (item, index) {
    const cls = index === run.index ? "cur" : (run.marks[item.id] && run.marks[item.id].choice != null ? "done" : "");
    return '<button type="button" class="dot ' + cls + '" data-act="goto" data-i="' + index + '">' + (index + 1) + "</button>";
  }).join("");
  const answered = run.questions.filter(function (item) {
    return run.marks[item.id] && run.marks[item.id].choice != null;
  }).length;
  const reports = reportCount(loadProgress(state.email).reports, q.id);
  return (state.info ? '<p class="ok">' + esc(state.info) + "</p>" : "") +
    '<div class="meta"><span class="chip">שאלה ' + (run.index + 1) + " מתוך " + run.questions.length + "</span>" +
    '<span id="clock" class="clock' + (late ? " late" : "") + '" aria-live="polite">' + esc(clockLabel(run.deadline ? left : left)) + "</span></div>" +
    '<div class="dots">' + dots + "</div>" +
    (passage ? '<div class="passage">' + esc(passage) + "</div>" : "") +
    '<h1 id="q-stem" class="qtext">' + esc(q.stem) + "</h1>" + options +
    '<p class="small">נענו ' + answered + " מתוך " + run.questions.length + ".</p>" +
    reportBox(q.id, reports) +
    '<div class="nav"><button class="btn ghost" type="button" data-act="prev"' + (run.index === 0 ? " disabled" : "") + ">הקודם</button>" +
    (run.index < run.questions.length - 1
      ? '<button id="next" class="btn" type="button" data-act="next">הבא</button>'
      : '<button id="next" class="btn" type="button" data-act="finish">סיום</button>') +
    "</div>" +
    (run.mode !== "practice" ? '<button class="btn ghost big" type="button" data-act="finish">סיום מוקדם</button>' : "");
}

function reportBox(questionId, reports) {
  if (reports >= REPORTS_TO_CLOSE) return '<p class="small">השאלה נסגרה עד תיקון.</p>';
  if (state.reportFor !== questionId) {
    return '<button class="linkish" type="button" data-act="report" data-id="' + esc(questionId) + '">דווח על טעות (' + reports + " מתוך 2)</button>";
  }
  return '<form id="report-form"><label for="report-note">מה לא תקין? אפשר להשאיר ריק.</label>' +
    '<textarea id="report-note" name="note" maxlength="300"></textarea>' +
    '<button class="btn" type="submit">שליחת דיווח</button></form>';
}

function reviewView() {
  const review = state.review;
  const session = review.session;
  const blocks = review.questions.map(function (q) {
    const answer = session.answers.find(function (item) { return item.id === q.id; });
    const ok = answer && answer.correct;
    const picked = answer && answer.choice != null ? q.choices[answer.choice] : "אין תשובה";
    const seconds = Math.round((answer ? answer.ms : 0) / 1000);
    return '<article class="rev ' + (ok ? "ok" : "bad") + '"><h2>' + esc(q.stem) + "</h2>" +
      "<p>התשובה שלך: " + esc(picked) + "</p>" +
      "<p>תשובה נכונה: " + esc(q.choices[q.answer]) + "</p>" +
      '<p class="explain">' + esc(q.explanation) + "</p>" +
      '<p class="small">זמן לשאלה: ' + seconds + " שניות.</p>" +
      reportBox(q.id, reportCount(loadProgress(state.email).reports, q.id)) + "</article>";
  }).join("");
  return '<h1 id="review">סיכום</h1>' + (state.info ? '<p class="ok">' + esc(state.info) + "</p>" : "") +
    '<p class="score">' + session.correct + " מתוך " + session.total + "</p>" +
    '<p class="small">' + session.pct + " אחוז. זמן ממוצע לשאלה: " + Math.round(session.avgMs / 1000) + " שניות.</p>" +
    blocks + '<button class="btn big" type="button" data-act="home">חזרה</button>';
}

function progressView() {
  const progress = loadProgress(state.email);
  const rows = accuracyByTopic(progress.sessions, questionsById());
  const table = rows.length ? '<table><tr><th>נושא</th><th>נענו</th><th>נכון</th><th>אחוז</th></tr>' + rows.map(function (row) {
    return "<tr><td>" + esc(topicName(row.topic)) + "</td><td>" + row.answered + "</td><td>" + row.correct + "</td><td>" + row.pct + "%</td></tr>";
  }).join("") + "</table>" + rows.map(function (row) {
    return "<p>" + esc(topicName(row.topic)) + '</p><div class="bar"><i style="width:' + row.pct + '%"></i></div>';
  }).join("") : "<p>עדיין אין סשן שמור.</p>";
  const history = progress.sessions.slice().reverse().map(function (session) {
    return "<li>" + esc(sessionLabel(session)) + ": " + session.correct + " מתוך " + session.total + "</li>";
  }).join("");
  return '<h1>התקדמות</h1>' + table + (history ? "<h2>סשנים</h2><ul>" + history + "</ul>" : "") +
    '<button class="btn ghost big" type="button" data-act="home">חזרה</button>';
}

function sessionLabel(session) {
  const mode = { practice: "תרגול", mini: "מיני סימולציה", mistakes: "חזרה על טעויות" }[session.mode] || session.mode;
  return mode + ", " + domainName(session.domain);
}

function mistakesView() {
  const ids = mistakeIds(loadProgress(state.email).sessions);
  const map = questionsById();
  const list = ids.map(function (id) {
    const q = map[id];
    return q ? "<li>" + esc(topicName(q.topic)) + ": " + esc(q.stem) + "</li>" : "";
  }).join("");
  return '<h1>מחברת טעויות</h1>' + (list ? "<ul>" + list + "</ul>" : "<p>אין טעויות שמורות.</p>") +
    '<div class="stack">' +
    (ids.length ? '<button class="btn big" type="button" data-act="retry">תרגול על הטעויות</button>' : "") +
    '<button class="btn ghost big" type="button" data-act="home">חזרה</button></div>';
}

function startTimer() {
  timer = setInterval(function () {
    const clock = document.getElementById("clock");
    if (!state.run || !clock) return;
    if (state.run.deadline) {
      const left = remainingMs(state.run, Date.now());
      clock.textContent = clockLabel(left);
      clock.classList.toggle("late", left < 60000);
      if (left <= 0) finish();
    } else {
      clock.textContent = clockLabel(Date.now() - state.run.startedAt);
    }
  }, 250);
}

function showQuestion(index) {
  flushShownTime(state.run, Date.now());
  state.run.index = index;
  state.run.shownId = state.run.questions[index].id;
  state.run.shownAt = Date.now();
  state.reportFor = "";
  saveActive();
  render();
}

function saveActive() {
  if (!state.email) return;
  if (!state.run) localStorage.removeItem(activeKey(state.email));
  else localStorage.setItem(activeKey(state.email), JSON.stringify(state.run));
}

function beginRun(mode, questions, domain, topic, difficulty) {
  const now = Date.now();
  state.run = {
    mode: mode,
    domain: domain,
    topic: topic || "",
    difficulty: difficulty || 0,
    questions: questions,
    index: 0,
    marks: {},
    startedAt: now,
    deadline: mode === "mini" ? now + MINI_LIMIT_MS : null,
    shownId: questions[0].id,
    shownAt: now,
    finished: false
  };
  state.screen = "run";
  state.error = "";
  saveActive();
  render();
}

async function finish() {
  if (!state.run || state.run.finished) return;
  flushShownTime(state.run, Date.now());
  state.run.finished = true;
  const graded = gradeRun(state.run);
  const session = {
    id: (crypto.randomUUID ? crypto.randomUUID() : String(Date.now())),
    mode: state.run.mode,
    domain: state.run.domain,
    topic: state.run.topic,
    difficulty: state.run.difficulty,
    startedAt: state.run.startedAt,
    finishedAt: Date.now(),
    answers: graded.answers,
    total: graded.total,
    correct: graded.correct,
    pct: graded.pct,
    avgMs: graded.avgMs
  };
  const questions = state.run.questions;
  state.review = { session: session, questions: questions };
  state.run = null;
  state.screen = "review";
  saveActive();
  const progress = loadProgress(state.email);
  progress.sessions.push(session);
  saveProgress(state.email, progress);
  render();
  if (!isLocalMode(cfg)) {
    try {
      const client = await remoteClient();
      const { error } = await client.from("attempts").insert({ email: state.email, kind: session.mode, payload: session });
      if (error) throw error;
    } catch (err) {
      state.syncError = "הסשן נשמר במכשיר הזה. השמירה לשרת נכשלה.";
      render();
    }
  }
}

async function addReport(questionId, note) {
  const progress = loadProgress(state.email);
  progress.reports.push({ questionId: questionId, note: note, at: Date.now() });
  saveProgress(state.email, progress);
  state.reportFor = "";
  state.info = reportCount(progress.reports, questionId) >= REPORTS_TO_CLOSE ? "השאלה נסגרה עד תיקון." : "הדיווח נשמר.";
  render();
  if (!isLocalMode(cfg)) {
    try {
      const client = await remoteClient();
      const { error } = await client.from("reports").insert({ email: state.email, question_id: questionId, note: note });
      if (error) throw error;
    } catch (err) {
      state.syncError = "הדיווח נשמר במכשיר הזה. השמירה לשרת נכשלה.";
      render();
    }
  }
}

function enterApp(email) {
  state.email = normalizeEmail(email);
  state.error = "";
  state.localCode = "";
  sessionStorage.removeItem(OTP_KEY);
  localStorage.setItem(SESSION_KEY, JSON.stringify({ email: state.email, mode: isLocalMode(cfg) ? "local" : "remote" }));
  const raw = localStorage.getItem(activeKey(state.email));
  if (raw) {
    try {
      const active = JSON.parse(raw);
      if (active && active.questions && !active.finished) {
        state.run = active;
        if (active.deadline && active.deadline <= Date.now()) {
          finish();
          return;
        }
        state.screen = "run";
        render();
        return;
      }
    } catch (err) { /* ignore broken active run */ }
  }
  state.screen = "home";
  render();
}

async function requestCode(email) {
  const clean = normalizeEmail(email);
  state.email = clean;
  state.error = "";
  if (isLocalMode(cfg)) {
    const gate = accessState(clean, cfg.LOCAL_ALLOWLIST, Date.now(), cfg.ACCESS_UNTIL);
    if (gate !== "ok") {
      state.error = gate === "expired" ? "expired" : gate;
      state.screen = gate === "invalid" ? "login" : "denied";
      if (gate === "invalid") state.error = "נא להזין אימייל תקין.";
      render();
      return;
    }
    const code = sixDigitCode(Math.random);
    sessionStorage.setItem(OTP_KEY, JSON.stringify({ email: clean, code: code, exp: Date.now() + CODE_TTL_MS }));
    state.localCode = code;
    state.screen = "code";
    render();
    return;
  }
  try {
    const client = await remoteClient();
    const { error } = await client.auth.signInWithOtp({
      email: clean,
      options: { emailRedirectTo: location.origin + location.pathname, shouldCreateUser: false }
    });
    if (error) throw error;
    state.localCode = "";
    state.screen = "code";
    render();
  } catch (err) {
    state.error = "לא הצלחנו לשלוח קוד. נסו שוב בעוד רגע.";
    render();
  }
}

async function submitCode(code) {
  const clean = String(code || "").replace(/\D/g, "");
  if (isLocalMode(cfg)) {
    let record = null;
    try { record = JSON.parse(sessionStorage.getItem(OTP_KEY) || ""); } catch (err) { record = null; }
    if (!record || record.email !== state.email || !codeStillValid(record, Date.now()) || record.code !== clean) {
      state.error = "הקוד לא נכון או שפג תוקפו.";
      render();
      return;
    }
    enterApp(state.email);
    return;
  }
  let client;
  try {
    client = await remoteClient();
    const { error } = await client.auth.verifyOtp({ email: state.email, token: clean, type: "email" });
    if (error) throw error;
  } catch (err) {
    state.error = "הקוד לא נכון או שפג תוקפו.";
    render();
    return;
  }
  if (!(await remoteAllowed(state.email))) return;
  try {
    state.bank = await loadPaidBank(client);
    indexPassages();
  } catch (err) {
    state.error = "לא הצלחנו לטעון את השאלות.";
    state.screen = "login";
    render();
    return;
  }
  enterApp(state.email);
}

async function remoteAllowed(email) {
  const client = await remoteClient();
  const { data, error } = await client.from("entitlements").select("email,expires_at").eq("email", normalizeEmail(email)).maybeSingle();
  if (error || !data) {
    state.error = "denied";
    state.screen = "denied";
    render();
    return false;
  }
  if (Date.parse(data.expires_at) <= Date.now()) {
    state.error = "expired";
    state.screen = "denied";
    render();
    return false;
  }
  return true;
}

async function remoteClient() {
  if (sb) return sb;
  await loadScript("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js");
  if (!window.supabase || !window.supabase.createClient) throw new Error("supabase-js missing");
  sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
    auth: { persistSession: true, detectSessionInUrl: true }
  });
  return sb;
}

function loadScript(src) {
  return new Promise(function (resolve, reject) {
    const existing = document.querySelector('script[src="' + src + '"]');
    if (existing) { resolve(); return; }
    const script = document.createElement("script");
    script.src = src;
    script.onload = function () { resolve(); };
    script.onerror = function () { reject(new Error("script")); };
    document.head.appendChild(script);
  });
}

function readSetup(form) {
  const data = new FormData(form);
  state.setup.domain = data.get("domain") === "verbal" ? "verbal" : "quant";
  state.setup.topic = String(data.get("topic") || "");
  state.setup.difficulty = Number(data.get("difficulty") || 0);
}

function startFromSetup(form) {
  readSetup(form);
  const filter = {
    domain: state.setup.domain,
    topic: state.setup.mode === "practice" ? state.setup.topic : "",
    difficulty: state.setup.mode === "practice" ? state.setup.difficulty : 0,
    closedIds: closedNow()
  };
  const size = state.setup.mode === "mini" ? PRACTICE_SIZE : PRACTICE_SIZE;
  const picked = pickQuestions(state.bank.questions, filter, size, Math.random);
  if (!picked.length) {
    state.error = "אין שאלות פתוחות לבחירה הזו.";
    render();
    return;
  }
  beginRun(state.setup.mode, picked, state.setup.domain, filter.topic, filter.difficulty);
}

app.addEventListener("submit", function (event) {
  event.preventDefault();
  const form = event.target;
  if (form.id === "login-form") requestCode(new FormData(form).get("email"));
  if (form.id === "code-form") submitCode(new FormData(form).get("otp"));
  if (form.id === "setup-form") startFromSetup(form);
  if (form.id === "report-form") {
    const q = state.screen === "run" ? state.run.questions[state.run.index] : null;
    const id = q ? q.id : state.reportFor;
    if (id) addReport(id, String(new FormData(form).get("note") || "").slice(0, 300));
  }
});

app.addEventListener("change", function (event) {
  if (event.target.id === "domain" && state.screen === "setup") {
    state.setup.domain = event.target.value === "verbal" ? "verbal" : "quant";
    state.setup.topic = "";
    render();
  }
});

app.addEventListener("click", function (event) {
  const button = event.target.closest("[data-act]");
  if (!button) return;
  const act = button.dataset.act;
  if (act === "back-login") {
    state.screen = "login";
    state.error = "";
    state.localCode = "";
    render();
  }
  if (act === "home") { state.screen = "home"; state.error = ""; state.reportFor = ""; render(); }
  if (act === "logout") {
    state.email = "";
    state.run = null;
    localStorage.removeItem(SESSION_KEY);
    if (sb) sb.auth.signOut();
    state.screen = "login";
    render();
  }
  if (act === "setup") {
    state.setup.mode = button.dataset.mode === "mini" ? "mini" : "practice";
    state.screen = "setup";
    state.error = "";
    render();
  }
  if (act === "progress") { state.screen = "progress"; render(); }
  if (act === "mistakes") { state.screen = "mistakes"; render(); }
  if (act === "retry") {
    const ids = mistakeIds(loadProgress(state.email).sessions).filter(function (id) { return !closedNow().has(id); });
    const picked = pickQuestions(state.bank.questions, { ids: ids, closedIds: closedNow() }, PRACTICE_SIZE, Math.random);
    if (!picked.length) return;
    beginRun("mistakes", picked, picked[0].domain, "", 0);
  }
  if (act === "report") { state.reportFor = button.dataset.id; render(); return; }
  if (!state.run) return;
  if (act === "pick") {
    const q = state.run.questions[state.run.index];
    const bucket = state.run.marks[q.id] || { choice: null, ms: 0 };
    bucket.choice = Number(button.dataset.choice);
    state.run.marks[q.id] = bucket;
    saveActive();
    render();
  }
  if (act === "next" && state.run.index < state.run.questions.length - 1) showQuestion(state.run.index + 1);
  if (act === "prev" && state.run.index > 0) showQuestion(state.run.index - 1);
  if (act === "goto") showQuestion(Number(button.dataset.i));
  if (act === "finish") finish();
});

const TOPIC_NAMES = {
  algebra: "אלגברה", geometry: "גאומטריה", word: "בעיות מילוליות", graphs: "גרפים וטבלאות",
  analogy: "אנלוגיות", sentence: "השלמת משפטים", reading: "הבנת הנקרא", logic: "חשיבה לוגית",
  writing: "מטלת כתיבה"
};

function indexPassages() {
  state.passages = {};
  (state.bank.passages || []).forEach(function (passage) { state.passages[passage.id] = passage.body; });
}

function mapQuestion(row) {
  return {
    id: row.id,
    kind: row.kind,
    domain: row.domain,
    topic: row.topic,
    difficulty: row.difficulty,
    stem: row.stem,
    choices: row.choices || null,
    answer: row.answer == null ? null : row.answer,
    explanation: row.explanation || "",
    exampleDraft: row.example_draft || row.exampleDraft || "",
    passageId: row.passage_id || row.passageId || null,
    sample: row.sample === true,
    status: row.status
  };
}

function bankFromRows(questions, passages) {
  const topics = [];
  const seen = new Set();
  (questions || []).forEach(function (row) {
    if (seen.has(row.topic)) return;
    seen.add(row.topic);
    topics.push({ id: row.topic, domain: row.domain, name: TOPIC_NAMES[row.topic] || row.topic });
  });
  return {
    version: 1,
    topics: topics,
    passages: (passages || []).map(function (passage) {
      return { id: passage.id, topic: passage.topic, body: passage.body };
    }),
    questions: (questions || []).map(mapQuestion)
  };
}

async function loadSampleBank() {
  const response = await fetch(new URL("./sample-questions.json", import.meta.url));
  if (!response.ok) throw new Error("samples");
  return response.json();
}

async function loadPaidBank(client) {
  const questions = await client.from("questions").select("id,kind,domain,topic,difficulty,stem,choices,answer,explanation,example_draft,passage_id,status,sample").eq("status", "active").eq("sample", false);
  if (questions.error) throw questions.error;
  const passages = await client.from("passages").select("id,topic,body");
  if (passages.error) throw passages.error;
  return bankFromRows(questions.data || [], passages.data || []);
}

async function boot() {
  mountGoat();
  if (!isLocalMode(cfg)) {
    try {
      const client = await remoteClient();
      const { data } = await client.auth.getSession();
      const email = data && data.session && data.session.user && data.session.user.email;
      if (email && await remoteAllowed(email)) {
        state.bank = await loadPaidBank(client);
        indexPassages();
        enterApp(email);
        return;
      }
    } catch (err) {
      state.error = "לא הצלחנו להתחבר לשרת.";
    }
    state.screen = "login";
    render();
    return;
  }
  state.bank = await loadSampleBank();
  indexPassages();
  try {
    const saved = JSON.parse(localStorage.getItem(SESSION_KEY) || "");
    if (saved && saved.email && accessState(saved.email, cfg.LOCAL_ALLOWLIST, Date.now(), cfg.ACCESS_UNTIL) === "ok") {
      enterApp(saved.email);
      return;
    }
  } catch (err) { /* no saved session */ }
  state.screen = "login";
  render();
}

boot().catch(function () {
  app.innerHTML = "<p class=\"err\">לא הצלחנו לטעון את בנק השאלות.</p>";
});
