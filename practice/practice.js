(function () {
  var QUESTION_IDS = [
    "q-alg-02",
    "q-geo-02",
    "q-word-03",
    "q-graph-01",
    "q-graph-02",
    "q-an-03",
    "q-log-02",
    "q-rd-01",
    "q-rd-02",
    "q-rd-04"
  ];
  var LET = ["א", "ב", "ג", "ד"];
  var TOPIC = {
    algebra: "אלגברה", geometry: "גאומטריה", word: "בעיות מילוליות", graphs: "גרפים וטבלאות",
    analogy: "אנלוגיות", sentence: "השלמת משפטים", reading: "הבנת הנקרא", logic: "חשיבה לוגית"
  };
  var DOMAIN = { quant: "כמותי", verbal: "מילולי" };
  var GOATCOUNTER_CODE = "psychometric-ai";
  var GC_EVENTS = [];

  var questions = [];
  var passages = {};
  var state = {
    cur: 0,
    ans: [],
    done: false,
    score: 0,
    started: false,
    revealed: false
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
  function gcReady() { return /^[a-z0-9][a-z0-9-]{0,62}$/i.test(GOATCOUNTER_CODE); }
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
  function gcEvent(name) {
    if (!gcReady()) return;
    var path = name + "/" + eventRef();
    GC_EVENTS.push(path);
    try {
      if (gcLoaded()) gcSend(path);
      else GC_PENDING.push(path);
    } catch (e) {}
  }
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
    if (score <= 8) return "יפה. רוב התשובות נכונות.";
    return "חזק מאוד. הסט הזה עבר חלק.";
  }
  function renderQuestion() {
    var q = questions[state.cur];
    var n = questions.length;
    state.revealed = false;
    $("qCount").textContent = "שאלה " + (state.cur + 1) + " מתוך " + n;
    $("qTopic").textContent = (DOMAIN[q.domain] || q.domain) + " | " + (TOPIC[q.topic] || q.topic);
    $("bar").style.width = Math.round(((state.cur + 1) / n) * 100) + "%";
    var h = "";
    if (q.passage) h += '<div class="passage">' + rich(q.passage) + "</div>";
    h += '<div class="qtext">' + rich(q.stem) + "</div>";
    for (var i = 0; i < q.choices.length; i++) {
      h += '<button class="opt" type="button" data-i="' + i + '"><span class="l">' + LET[i] + "</span><span>" + rich(q.choices[i]) + "</span></button>";
    }
    $("qBody").innerHTML = h;
    $("feedback").classList.add("hidden");
    $("feedback").innerHTML = "";
    $("nextBtn").classList.add("hidden");
    $("nextBtn").textContent = state.cur === n - 1 ? "לתוצאה" : "השאלה הבאה";
  }
  function reveal(i) {
    if (state.done || state.revealed) return;
    var q = questions[state.cur];
    state.ans[state.cur] = i;
    state.revealed = true;
    var opts = $("qBody").querySelectorAll(".opt");
    for (var k = 0; k < opts.length; k++) {
      opts[k].disabled = true;
      if (k === q.answer) opts[k].classList.add("ok");
      else if (k === i) opts[k].classList.add("bad");
    }
    var ok = i === q.answer;
    var html = '<div class="rev ' + (ok ? "ok" : "bad") + '">';
    html += "<b>" + (ok ? "נכון" : "לא נכון") + "</b>";
    html += "<div>התשובה הנכונה: <b>" + LET[q.answer] + " " + rich(q.choices[q.answer]) + "</b></div>";
    if (q.explanation) html += '<div class="explain">' + rich(q.explanation) + "</div>";
    html += "</div>";
    $("feedback").innerHTML = html;
    $("feedback").classList.remove("hidden");
    $("nextBtn").classList.remove("hidden");
  }
  function computeScore() {
    var n = 0;
    questions.forEach(function (q, i) {
      if (state.ans[i] === q.answer) n += 1;
    });
    return n;
  }
  function finish() {
    if (state.done) return;
    state.done = true;
    state.score = computeScore();
    $("scoreLine").textContent = state.score + "/10";
    $("scoreLabel").textContent = scoreLabel(state.score);
    $("diagCta").href = diagnosticHref();
    show("results");
    gcEvent("practice-finish");
  }
  function goNext() {
    if (!state.revealed) return;
    if (state.cur < questions.length - 1) {
      state.cur += 1;
      renderQuestion();
      window.scrollTo(0, 0);
      return;
    }
    finish();
  }
  function startPractice() {
    if (!questions.length) {
      loadQuestions().then(startPractice).catch(function () {
        $("startBtn").disabled = true;
        $("startBtn").textContent = "לא הצלחנו לטעון את השאלות";
      });
      return;
    }
    state.cur = 0;
    state.ans = new Array(questions.length).fill(null);
    state.done = false;
    state.score = 0;
    state.started = true;
    state.revealed = false;
    gcEvent("practice-start");
    renderQuestion();
    show("quiz");
  }
  function loadQuestions() {
    return fetch(new URL("../app/sample-questions.json", location.href)).then(function (res) {
      if (!res.ok) throw new Error("bank");
      return res.json();
    }).then(function (bank) {
      passages = {};
      (bank.passages || []).forEach(function (p) { passages[p.id] = p.body; });
      var byId = {};
      (bank.questions || []).forEach(function (q) { byId[q.id] = q; });
      questions = QUESTION_IDS.map(function (id) {
        var q = byId[id];
        if (!q || q.kind !== "mcq" || !q.choices || q.choices.length !== 4 || !q.sample) throw new Error("missing " + id);
        return {
          id: q.id,
          domain: q.domain,
          topic: q.topic,
          stem: q.stem,
          choices: q.choices,
          answer: q.answer,
          explanation: q.explanation,
          passage: q.passageId ? passages[q.passageId] : ""
        };
      });
      $("startBtn").disabled = false;
    });
  }
  function selftest() {
    var out = [];
    function T(name, cond) { out.push(name + ":" + (cond ? "ok" : "FAIL")); }
    T("tenQuestions", questions.length === 10);
    T("fromSamples", questions.every(function (q) { return QUESTION_IDS.indexOf(q.id) > -1; }));
    T("mixDomains", questions.filter(function (q) { return q.domain === "quant"; }).length === 5 && questions.filter(function (q) { return q.domain === "verbal"; }).length === 5);
    T("explanations", questions.every(function (q) { return !!q.explanation; }));
    T("startCopy", document.body.textContent.indexOf("סט תרגול חינמי מהפורמט החדש") > -1);
    T("noDash", document.documentElement.innerHTML.indexOf("\u2014") === -1 && document.documentElement.innerHTML.indexOf("\u2013") === -1);
    T("eventsReady", typeof gcEvent === "function");
    T("defaultRef", diagnosticHref().indexOf("ref=") > -1);
    $("selftest").textContent = "SELFTEST " + out.join(" ");
    $("selftest").classList.remove("hidden");
  }

  $("startBtn").onclick = startPractice;
  $("againBtn").onclick = startPractice;
  $("nextBtn").onclick = goNext;
  document.addEventListener("click", function (e) {
    var t = e.target.closest ? e.target.closest(".opt") : null;
    if (!t || $("quiz").classList.contains("hidden")) return;
    reveal(+t.getAttribute("data-i"));
  });

  gcLoad();
  $("diagCta").href = diagnosticHref();
  wireHomeLinks();
  loadQuestions().then(function () {
    if (new URLSearchParams(location.search).get("selftest") === "1") selftest();
  }).catch(function () {
    $("startBtn").disabled = true;
    $("startBtn").textContent = "לא הצלחנו לטעון את השאלות";
  });

  window.PRACTICE_TEST = {
    QUESTION_IDS: QUESTION_IDS,
    incomingRef: incomingRef,
    eventRef: eventRef,
    withRef: withRef,
    diagnosticHref: diagnosticHref,
    GC_EVENTS: GC_EVENTS
  };
})();
