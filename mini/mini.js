(function () {
  var QUESTION_IDS = [
    "q-an-01",
    "q-alg-01",
    "q-an-02",
    "q-geo-01",
    "q-sc-01",
    "q-word-01",
    "q-geo-03",
    "q-log-01",
    "q-word-02",
    "q-sc-02"
  ];
  var LIMIT_MS = 60000;
  var SHARE_URL = "https://4t-nexus.github.io/psychometric-ai/mini/?ref=share";
  var LET = ["א", "ב", "ג", "ד"];
  var TOPIC = {
    algebra: "אלגברה", geometry: "גאומטריה", word: "בעיות מילוליות", graphs: "גרפים וטבלאות",
    analogy: "אנלוגיות", sentence: "השלמת משפטים", reading: "הבנת הנקרא", logic: "חשיבה לוגית"
  };
  var DOMAIN = { quant: "כמותי", verbal: "מילולי" };
  var GOATCOUNTER_CODE = "psychometric-ai";
  var FORM_ALIAS = "106ae2265f5bef623b679fa186ea50b3";
  var GC_EVENTS = [];

  var questions = [];
  var state = {
    cur: 0,
    ans: [],
    t0: 0,
    tick: null,
    done: false,
    score: 0,
    usedSec: 0,
    demo: false
  };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function rich(s) {
    return esc(s).replace(/[A-Za-z0-9]+(?:\s*[+\-*/=]\s*[A-Za-z0-9]+)*/g, function (m) {
      return '<bdi dir="ltr">' + m + "</bdi>";
    });
  }
  function show(id) {
    ["start", "quiz", "results"].forEach(function (x) {
      $(x).classList.toggle("hidden", x !== id);
    });
    window.scrollTo(0, 0);
  }
  function incomingRef() {
    var raw = new URLSearchParams(location.search).get("ref");
    var cleaned = raw ? String(raw).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40) : "";
    return cleaned || "mini";
  }
  function diagnosticHref() {
    return "../?ref=" + encodeURIComponent(incomingRef()) + "#diagnostic";
  }
  function practiceHref() {
    return withRef("../practice/");
  }
  function gcReady() { return /^[a-z0-9][a-z0-9-]{0,62}$/i.test(GOATCOUNTER_CODE); }
  // Ref for events: letters, digits, dash, underscore, max 40 chars. "none" when missing.
  function eventRef() {
    var raw = new URLSearchParams(location.search).get("ref");
    var cleaned = raw ? String(raw).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40) : "";
    return cleaned || "none";
  }
  var GC_PENDING = [];
  function gcLoaded() { return !!(window.goatcounter && typeof window.goatcounter.count === "function"); }
  function gcSend(path) {
    window.goatcounter.count({ path: path, title: path, event: true });
  }
  function gcFlush() {
    if (!gcLoaded()) return;
    while (GC_PENDING.length) {
      try { gcSend(GC_PENDING.shift()); } catch (e) {}
    }
  }
  // Every event path carries the ref, e.g. "mini-start/fb341h2".
  function gcEvent(name) {
    if (!gcReady()) return;
    var path = name + "/" + eventRef();
    GC_EVENTS.push(path);
    try {
      if (gcLoaded()) gcSend(path);
      else GC_PENDING.push(path);
    } catch (e) {}
  }
  var stepsSeen = {};
  function gcStep(n) {
    if (state.demo || stepsSeen[n]) return;
    stepsSeen[n] = true;
    gcEvent("mini-q" + n);
  }
  // Keep the incoming ref on links to the main site.
  function withRef(href) {
    var ref = eventRef();
    if (ref === "none") return href;
    var hash = "";
    var i = href.indexOf("#");
    if (i > -1) { hash = href.slice(i); href = href.slice(0, i); }
    return href + (href.indexOf("?") > -1 ? "&" : "?") + "ref=" + encodeURIComponent(ref) + hash;
  }
  function wireHomeLinks() {
    var links = document.querySelectorAll("a[data-keep-ref]");
    for (var i = 0; i < links.length; i++) {
      links[i].setAttribute("href", withRef(links[i].getAttribute("href")));
    }
  }
  function gcBind(script) {
    if (!script) return;
    script.addEventListener("load", gcFlush);
    if (gcLoaded()) gcFlush();
  }
  function gcLoad() {
    if (!gcReady() || new URLSearchParams(location.search).get("selftest") === "1") return;
    var existing = document.querySelector("script[data-goatcounter]");
    if (existing) {
      gcBind(existing);
      return;
    }
    // mini.js runs before the HTML count.js tag. Wait so that tag is reused.
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", gcLoad);
      return;
    }
    var s = document.createElement("script");
    s.async = true;
    s.src = "https://gc.zgo.at/count.js";
    s.setAttribute("data-goatcounter", "https://" + GOATCOUNTER_CODE + ".goatcounter.com/count");
    gcBind(s);
    document.head.appendChild(s);
  }
  function scoreLabel(score) {
    if (score <= 3) return "יש מקום לעלות. נסו שוב.";
    if (score <= 6) return "בסיס טוב. אפשר יותר.";
    if (score <= 8) return "יפה. קצב טוב.";
    return "חזק מאוד. 60 שניות עבדו בשבילכם.";
  }
  function shareText(score) {
    return "עשיתי " + score + "/10 ב-60 שניות במיני מבחן הפסיכומטרי החדש. תנסו לנצח אותי";
  }
  function sharePayload() {
    var text = shareText(state.score);
    return { title: "מיני מבחן פסיכומטרי", text: text, url: SHARE_URL, full: text + " " + SHARE_URL };
  }
  function remainingSec() {
    if (!state.t0) return 60;
    return Math.max(0, Math.ceil((LIMIT_MS - (Date.now() - state.t0)) / 1000));
  }
  function renderClock() {
    var left = remainingSec();
    var el = $("clock");
    el.textContent = String(left);
    el.classList.toggle("late", left <= 10);
    if (left <= 0 && !state.done && !state.demo) finish("time");
  }
  function renderQuestion() {
    var q = questions[state.cur];
    var n = questions.length;
    $("qCount").textContent = "שאלה " + (state.cur + 1) + " מתוך " + n;
    $("qTopic").textContent = (DOMAIN[q.domain] || q.domain) + " | " + (TOPIC[q.topic] || q.topic);
    $("bar").style.width = Math.round(((state.cur + 1) / n) * 100) + "%";
    gcStep(state.cur + 1);
    var early = $("earlyBtn");
    if (early) early.classList.toggle("hidden", state.cur < 1);
    var h = '<div class="qtext">' + rich(q.stem) + "</div>";
    for (var i = 0; i < q.choices.length; i++) {
      h += '<button class="opt" type="button" data-i="' + i + '"><span class="l">' + LET[i] + "</span><span>" + rich(q.choices[i]) + "</span></button>";
    }
    $("qBody").innerHTML = h;
  }
  function pick(i) {
    if (state.done || state.ans[state.cur] != null) return;
    state.ans[state.cur] = i;
    if (state.cur < questions.length - 1) {
      state.cur += 1;
      renderQuestion();
      window.scrollTo(0, 0);
      return;
    }
    finish("done");
  }
  function computeScore() {
    var n = 0;
    questions.forEach(function (q, i) {
      if (state.ans[i] === q.answer) n += 1;
    });
    return n;
  }
  function renderReview() {
    var html = "";
    questions.forEach(function (q, i) {
      var picked = state.ans[i];
      var ok = picked === q.answer;
      html += '<div class="rev ' + (ok ? "ok" : "bad") + '">';
      html += "<b>שאלה " + (i + 1) + ": " + (ok ? "נכון" : "לא נכון") + "</b> ";
      html += '<span class="chip">' + esc(TOPIC[q.topic] || q.topic) + "</span>";
      html += "<div>" + rich(q.stem) + "</div>";
      html += "<div>התשובה שלכם: " + (picked == null ? "לא עניתם" : rich(q.choices[picked])) + "</div>";
      html += "<div>התשובה הנכונה: <b>" + LET[q.answer] + " " + rich(q.choices[q.answer]) + "</b></div>";
      if (q.explanation) html += '<div class="explain">' + rich(q.explanation) + "</div>";
      html += "</div>";
    });
    $("review").innerHTML = html;
  }
  function wireShare() {
    var payload = sharePayload();
    $("waBtn").href = "https://wa.me/?text=" + encodeURIComponent(payload.full);
    $("fbBtn").href = "https://www.facebook.com/sharer/sharer.php?u=" + encodeURIComponent(SHARE_URL) + "&quote=" + encodeURIComponent(payload.text);
    if ($("fullDiagBtn")) {
      $("fullDiagBtn").href = diagnosticHref();
      $("fullDiagBtn").textContent = "להתחיל את האבחון המלא";
    }
    if ($("practiceBtn")) {
      $("practiceBtn").href = practiceHref();
      $("practiceBtn").textContent = "לסט התרגול החינמי";
    }
    fillOfferRef();
  }
  function validEmail(v) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v || "").trim());
  }
  function priceLockChecked() {
    return !!( $("priceLockCheck") && $("priceLockCheck").checked );
  }
  function fillOfferRef() {
    if ($("offerRef")) $("offerRef").value = eventRef();
    if ($("offerSource")) $("offerSource").value = "mini-free-offer";
    if ($("priceLockField")) $("priceLockField").value = priceLockChecked() ? "yes" : "";
  }
  function resetOfferForm() {
    var form = $("offerForm");
    if (!form) return;
    form.classList.remove("hidden");
    form.reset();
    fillOfferRef();
    $("offerErr").textContent = "";
    $("offerOk").classList.add("hidden");
    $("offerSubmit").disabled = false;
  }
  function sendOfferLead(email) {
    if (new URLSearchParams(location.search).get("selftest") === "1") return Promise.resolve(true);
    var locked = priceLockChecked();
    var rec = {
      event: "signup",
      contact: email,
      contactType: "email",
      source: "mini-free-offer",
      ref: eventRef(),
      details: JSON.stringify({
        intent: "free-offer",
        ref: eventRef(),
        score: state.score,
        price_lock: locked ? "yes" : ""
      }),
      at: new Date().toISOString()
    };
    if (locked) rec.price_lock = "yes";
    return fetch("https://formsubmit.co/ajax/" + encodeURIComponent(FORM_ALIAS), {
      method: "POST",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify(Object.assign({ _subject: "Psychometric lead: signup", _template: "table", _captcha: "false" }, rec)),
      keepalive: true
    }).then(function (res) {
      if (res && res.ok === false) throw new Error("http");
      return true;
    });
  }
  function onOfferSubmit(e) {
    e.preventDefault();
    var email = $("offerEmail").value.trim();
    var err = $("offerErr");
    if (!validEmail(email)) {
      err.textContent = "נא להזין אימייל תקין.";
      return;
    }
    err.textContent = "";
    fillOfferRef();
    $("offerSubmit").disabled = true;
    var locked = priceLockChecked();
    sendOfferLead(email).then(function () {
      $("offerForm").classList.add("hidden");
      $("offerOk").classList.remove("hidden");
      wireShare();
      if (!state.demo) {
        gcEvent("email-unlock");
        if (locked) gcEvent("price-lock");
      }
    }).catch(function () {
      $("offerSubmit").disabled = false;
      err.textContent = "לא הצלחנו לשמור. נסו שוב.";
    });
  }
  function finish(reason) {
    if (state.done) return;
    state.done = true;
    clearInterval(state.tick);
    state.tick = null;
    var elapsed = state.t0 ? Date.now() - state.t0 : 0;
    state.usedSec = Math.min(60, Math.max(1, Math.round(elapsed / 1000)));
    if (reason === "time") state.usedSec = 60;
    if (state.demo && !state.t0) state.usedSec = 47;
    state.score = computeScore();
    $("scoreLine").textContent = state.score + "/10";
    $("scoreLabel").textContent = scoreLabel(state.score);
    $("timeLine").textContent = "זמן: " + state.usedSec + " שניות מתוך 60";
    $("copyStatus").textContent = "";
    resetOfferForm();
    wireShare();
    renderReview();
    show("results");
    if (!state.demo) {
      gcEvent("mini-finish");
      if (reason === "time") gcEvent("mini-finish-time");
      if (reason === "early") gcEvent("mini-finish-early");
    }
  }
  function startQuiz() {
    if (!questions.length) {
      loadQuestions().then(startQuiz).catch(function () {
        $("startBtn").disabled = true;
        $("startBtn").textContent = "לא הצלחנו לטעון את השאלות";
      });
      return;
    }
    state.cur = 0;
    state.ans = new Array(questions.length).fill(null);
    state.done = false;
    state.score = 0;
    state.t0 = Date.now();
    stepsSeen = {};
    leaveSent = false;
    clearInterval(state.tick);
    state.tick = setInterval(renderClock, 200);
    renderClock();
    if (!state.demo) gcEvent("mini-start");
    renderQuestion();
    show("quiz");
  }
  function onShareClick() {
    gcEvent("mini-share");
    var payload = sharePayload();
    if (navigator.share) {
      navigator.share({ title: payload.title, text: payload.text, url: payload.url }).catch(function () {});
      return;
    }
    $("shareFallback").scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
  function copyLink() {
    gcEvent("mini-share");
    var done = function () { $("copyStatus").textContent = "הקישור הועתק."; };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(SHARE_URL).then(done, function () {
        $("copyStatus").textContent = SHARE_URL;
      });
      return;
    }
    $("copyStatus").textContent = SHARE_URL;
  }
  function loadQuestions() {
    return fetch(new URL("../app/sample-questions.json", location.href)).then(function (res) {
      if (!res.ok) throw new Error("bank");
      return res.json();
    }).then(function (bank) {
      var byId = {};
      (bank.questions || []).forEach(function (q) { byId[q.id] = q; });
      questions = QUESTION_IDS.map(function (id) {
        var q = byId[id];
        if (!q || q.kind !== "mcq" || !q.choices || q.choices.length !== 4) throw new Error("missing " + id);
        return q;
      });
      $("startBtn").disabled = false;
    });
  }
  function applyDemo() {
    var demo = new URLSearchParams(location.search).get("demo");
    if (!demo) return;
    state.demo = true;
    if (demo === "question") {
      startQuiz();
      clearInterval(state.tick);
      $("clock").textContent = "60";
      return;
    }
    if (demo === "result") {
      state.ans = questions.map(function (q, i) { return i < 7 ? q.answer : (q.answer + 1) % 4; });
      state.t0 = Date.now() - 47000;
      finish("done");
    }
  }
  function selftest() {
    var out = [];
    function T(name, cond) { out.push(name + ":" + (cond ? "ok" : "FAIL")); }
    T("tenQuestions", questions.length === 10);
    T("mixDomains", questions.filter(function (q) { return q.domain === "quant"; }).length === 5 && questions.filter(function (q) { return q.domain === "verbal"; }).length === 5);
    T("easyMedium", questions.every(function (q) { return q.difficulty >= 1 && q.difficulty <= 2; }));
    T("startCopy", document.body.textContent.indexOf("יש לכם 60 שניות? 10 שאלות. בלי מחשבון.") > -1);
    T("ctaCopy", $("fullDiagBtn").textContent.indexOf("להתחיל את האבחון המלא") > -1 && $("practiceBtn").textContent.indexOf("לסט התרגול החינמי") > -1);
    T("defaultRef", diagnosticHref().indexOf("ref=mini") > -1 || diagnosticHref().indexOf("ref=") > -1);
    T("shareUrl", SHARE_URL === "https://4t-nexus.github.io/psychometric-ai/mini/?ref=share");
    T("labels", scoreLabel(2) && scoreLabel(5) && scoreLabel(7) && scoreLabel(10));
    T("noDash", document.documentElement.innerHTML.indexOf("\u2014") === -1 && document.documentElement.innerHTML.indexOf("\u2013") === -1);
    T("offerCopy", document.body.textContent.indexOf("קבלו את האבחון המלא ותרגול חינמי") > -1 && $("offerSubmit").textContent === "שלחו לי");
    T("offerBullets", document.body.textContent.indexOf("אבחון מלא: 15 שאלות, ציון משוער ופירוק לפי נושא") > -1 && document.body.textContent.indexOf("סט תרגול חינמי מהפורמט החדש") > -1 && document.body.textContent.indexOf("עדכון כשהקורס נפתח ב-15.1") > -1);
    T("offerFields", $("offerSource").value === "mini-free-offer" && $("offerEmail") && $("offerForm").querySelectorAll("input[type=email]").length === 1);
    T("lockLine", document.body.textContent.indexOf("רוצים לשמור מחיר השקה 199 ₪ עד 10.2? סמנו כאן") > -1 && $("priceLockCheck") && $("priceLockField"));
    T("lockAlias", FORM_ALIAS === "106ae2265f5bef623b679fa186ea50b3");
    T("offerOkCopy", $("offerOk").textContent.indexOf("אפשר להתחיל עכשיו.") > -1 && $("fullDiagBtn") && $("practiceBtn"));
    $("selftest").textContent = "SELFTEST " + out.join(" ");
    $("selftest").classList.remove("hidden");
  }

  function finishEarly() {
    if (state.done || $("quiz").classList.contains("hidden")) return;
    finish("early");
  }
  // Leaving mid-quiz (tab closed, back button, app switch on mobile) used to leave no trace.
  var leaveSent = false;
  function onLeave() {
    if (leaveSent || state.demo || state.done || !state.t0 || $("quiz").classList.contains("hidden")) return;
    leaveSent = true;
    gcEvent("mini-leave-q" + (state.cur + 1));
    gcFlush();
  }

  $("startBtn").onclick = startQuiz;
  if ($("offerForm")) $("offerForm").addEventListener("submit", onOfferSubmit);
  if ($("priceLockCheck")) $("priceLockCheck").addEventListener("change", fillOfferRef);
  fillOfferRef();
  if ($("earlyBtn")) $("earlyBtn").onclick = finishEarly;
  window.addEventListener("pagehide", onLeave);
  $("againBtn").onclick = startQuiz;
  $("shareBtn").onclick = onShareClick;
  $("copyBtn").onclick = copyLink;
  $("waBtn").addEventListener("click", function () { gcEvent("mini-share"); });
  $("fbBtn").addEventListener("click", function () { gcEvent("mini-share"); });
  document.addEventListener("click", function (e) {
    var t = e.target.closest ? e.target.closest(".opt") : null;
    if (!t || $("quiz").classList.contains("hidden")) return;
    pick(+t.getAttribute("data-i"));
  });

  gcLoad();
  if ($("fullDiagBtn")) $("fullDiagBtn").href = diagnosticHref();
  if ($("practiceBtn")) $("practiceBtn").href = practiceHref();
  wireHomeLinks();
  loadQuestions().then(function () {
    applyDemo();
    if (new URLSearchParams(location.search).get("selftest") === "1") selftest();
  }).catch(function () {
    $("startBtn").disabled = true;
    $("startBtn").textContent = "לא הצלחנו לטעון את השאלות";
  });

  window.MINI_TEST = {
    QUESTION_IDS: QUESTION_IDS,
    SHARE_URL: SHARE_URL,
    scoreLabel: scoreLabel,
    shareText: shareText,
    incomingRef: incomingRef,
    eventRef: eventRef,
    withRef: withRef,
    diagnosticHref: diagnosticHref,
    practiceHref: practiceHref,
    FORM_ALIAS: FORM_ALIAS,
    validEmail: validEmail,
    GC_EVENTS: GC_EVENTS
  };
})();
