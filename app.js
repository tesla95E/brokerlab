"use strict";

const { questions, topics } = window.brokerBank;
const byId = new Map(questions.map((question) => [question.id, question]));
const byTopic = new Map(topics.map((topic) => [topic.key, topic]));
const allIds = questions.map((question) => question.id);
const main = document.querySelector("main");
const storageKey = "brokerlab.2026-01-16.v1";
const pathLabels = { acasa: "Acasă", ordine: "În ordine", aleatoriu: "Test aleatoriu", categorii: "Categorii", greseli: "Greșeli" };
const letters = ["A", "B", "C"];
const testSizes = [10, 20, 40];
const questionTime = 60_000;
const expiredAnswer = -1;
const icon = (name) => `<i class="icon i-${name}" aria-hidden="true"></i>`;
const escape = (text) => String(text).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

let cached;
try {
  cached = JSON.parse(localStorage.getItem(storageKey));
} catch {
  cached = null;
}

const state = {
  order: cached?.order ?? { index: 0, answers: {}, done: false },
  random: cached?.random ?? null,
  retry: cached?.retry ?? null,
  categoryTests: cached?.categoryTests ?? {},
  latest: cached?.latest ?? {},
};
let activeQuiz;
let retryIds;
let timerInterval;

function save() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
  } catch {
    document.querySelector(".footer").textContent = "Browserul nu permite salvarea progresului după închiderea paginii.";
  }
}

function route() {
  const [page, part, subpart] = location.hash.slice(1).split("/");
  const key = page === "categorii" && byTopic.has(part) ? part : null;
  return {
    page: Object.hasOwn(pathLabels, page) ? page : "acasa",
    key,
    setup: part === "configurare" || subpart === "configurare",
    retry: page === "greseli" && part === "test",
  };
}

function go(path) {
  if (location.hash === `#${path}`) render(true);
  else location.hash = path;
}

function tile(name, color = "") {
  return `<span class="tile-icon ${color}">${icon(name)}</span>`;
}

function heading(title, description) {
  return `<div class="page-heading"><h1 tabindex="-1">${title}</h1><p>${description}</p></div>`;
}

function countLabel(count) {
  return `${count} ${count === 1 ? "întrebare" : "întrebări"}`;
}

function progress(value, max, label) {
  return `<progress class="track" value="${value}" max="${max}" aria-label="${label}"></progress>`;
}

function orderTotals(correct, wrong) {
  return `<div class="answer-totals" role="group" aria-label="Răspunsuri în parcurgerea în ordine">
    <span class="total-correct">${icon("check")} Corecte <strong>${correct}</strong></span>
    <span class="total-wrong">${icon("x")} Greșite <strong>${wrong}</strong></span>
  </div>`;
}

function home() {
  const covered = Object.keys(state.latest).length;
  const started = Object.keys(state.order.answers).length > 0;
  const studyLabel = state.order.done ? "Vezi rezultatul" : started ? "Continuă în ordine" : "Începe în ordine";
  const modes = [
    ["ordine", "list-numbers", "", "În ordine", "Parcurgi întrebările în ordinea din PDF, cu feedback după fiecare răspuns.", started ? "Deschide parcurgerea" : "Începe parcurgerea"],
    ["aleatoriu", "shuffle", "amber", "Test aleatoriu", "Alegi câte întrebări vrei și primești un set amestecat, fără repetări.", "Configurează un test"],
    ["categorii", "squares-four", "green", "Pe categorii", "Alegi un subiect și exersezi întrebările din acea temă.", "Vezi categoriile"],
  ];

  return `${heading("Pregătire pentru examen", `Exersează cele ${questions.length} de întrebări pentru distribuția în asigurări.`)}
    <section class="hero" aria-labelledby="hero-title">
      <div class="hero-content">
        <div class="hero-label">${icon("book-open")} Parcurgere ghidată</div>
        <h2 id="hero-title">Învață în ritmul tău.</h2>
        <p>Ia întrebările pe rând și folosește indiciile de după răspuns ca să reții mai ușor.</p>
        <a class="button yellow" href="#ordine">${icon("play")} ${studyLabel}</a>
      </div>
      <div class="hero-art" aria-hidden="true">
        <div class="orbit"></div>
        <div class="illustration">
          <div class="paper paper-back"></div>
          <div class="paper paper-front"><div class="paper-line"></div><div class="paper-choice"></div><div class="paper-choice selected"></div><div class="paper-choice"></div></div>
          <div class="art-check">${icon("check")}</div>
          <div class="sparkle one">✦</div><div class="sparkle two">✦</div>
        </div>
      </div>
    </section>
    <section class="section" aria-labelledby="modes-title">
      <div class="section-head"><h2 id="modes-title">Alege cum exersezi</h2></div>
      <div class="modes">
        ${modes.map(([path, glyph, color, label, description, action]) => `<a class="mode" href="#${path}">${tile(glyph, color)}<h3>${label}</h3><p>${description}</p><span class="mode-action">${action}</span></a>`).join("")}
      </div>
    </section>
    <section class="section coverage" aria-labelledby="coverage-title">
      <div><h2 id="coverage-title">Progresul tău</h2><p>Întrebări la care ai răspuns cel puțin o dată</p></div>
      <strong>${covered} / ${questions.length}</strong>
      ${progress(covered, questions.length, "Întrebări parcurse în toate modurile")}
    </section>`;
}

function topicList() {
  return `${heading("Categorii", "Alege tema pe care vrei să o exersezi.")}
    <div class="topics">${topics.map((topic) => `<a class="topic" href="#categorii/${topic.key}">
      ${tile(topic.icon, topic.color)}<h3>${topic.name}</h3>
      <span class="count">${countLabel(topic.ids.length)}</span>
    </a>`).join("")}</div>`;
}

function setup(path, topic, session, forceNew) {
  const total = topic?.ids.length ?? questions.length;
  const title = topic?.name ?? "Test aleatoriu";
  const sizes = topic ? [...testSizes.filter((size) => size < total), total] : testSizes;
  const selectedSize = sizes.includes(session?.ids.length) ? session.ids.length : topic ? sizes[0] : 20;
  const details = topic
    ? "După fiecare răspuns vezi rezultatul și un reper de memorare."
    : session?.ids.length === total
      ? "Testul anterior a folosit toată banca. Începând cu testul nou, seturile consecutive vor fi distincte."
      : "Seturile aleatorii consecutive nu au întrebări în comun.";

  return `<div class="study">${heading(title, `${countLabel(total)} disponibile pentru acest test.`)}
    <div class="setup-card">
      <h2>${forceNew && session ? "Configurează un test nou" : "Configurează testul"}</h2>
      <form id="test-setup" data-path="${path}">
        <fieldset class="length"><legend>Număr de întrebări</legend>
          <div class="pills">${sizes.map((size) => `<label class="pill"><input class="visually-hidden" type="radio" name="length" value="${size}" ${size === selectedSize ? "checked" : ""}>${size === total ? `Toate (${total})` : size}</label>`).join("")}</div>
        </fieldset>
        ${topic ? "" : `<label class="timer-option">
          <input type="checkbox" name="timed" ${session?.timed ? "checked" : ""} aria-describedby="timer-note">
          <span><strong>1 minut pe întrebare</strong><small id="timer-note">Confirmă răspunsul înainte să expire timpul.</small></span>
        </label>`}
        <p>${details}</p>
        <div class="setup-actions"><button type="submit" class="button primary">${icon("play")} Începe testul</button>
          ${forceNew && session ? `<a class="button secondary" href="#${path}">Înapoi la test</a>` : ""}
          ${topic ? '<a class="button secondary" href="#categorii">Toate categoriile</a>' : ""}
        </div>
      </form>
    </div></div>`;
}

function quiz(session, ids, title, path) {
  const question = byId.get(ids[session.index]);
  const selected = session.answers[question.id];
  const graded = selected !== undefined;
  const correct = selected === question.key;
  const last = session.index === ids.length - 1;
  const answers = Object.entries(session.answers);
  const orderCorrect = path === "ordine" ? answers.filter(([id, answer]) => answer === byId.get(Number(id)).key).length : 0;
  const timing = session.timed && !graded;
  if (timing && !session.deadline) {
    session.deadline = Date.now() + questionTime;
    save();
  }
  activeQuiz = { session, ids, question, graded };

  return `<div class="study">
    <div class="quiz-header${timing ? " timed" : ""}">
      <div class="quiz-meta"><span>${title}</span><span>Întrebarea ${session.index + 1} din ${ids.length}</span></div>
      ${progress(answers.length, ids.length, "Progres în această sesiune")}
      ${timing ? `<div class="countdown" role="timer">${icon("clock")} Timp rămas <strong id="remaining-time"></strong></div>` : ""}
      ${path === "ordine" ? orderTotals(orderCorrect, answers.length - orderCorrect) : ""}
    </div>
    <section class="paper-panel" aria-labelledby="question-title">
      <span class="question-tag">${icon(byTopic.get(question.topic).icon)} ${byTopic.get(question.topic).name}</span>
      <h1 id="question-title" class="question-title" tabindex="-1">${escape(question.text)}</h1>
      <p class="question-source">Nr. ${question.id} din PDF <span aria-hidden="true">·</span> pagina ${question.page}</p>
      <form id="question-form">
        <fieldset class="options" ${graded ? "disabled" : ""}>
          <legend class="visually-hidden">Alege o singură variantă</legend>
          ${question.options.map((answer, index) => {
            const status = !graded ? "" : index === question.key ? "correct" : index === selected ? "wrong" : "";
            return `<label class="option ${graded ? "locked" : ""} ${status}">
              <input type="radio" name="answer" value="${index}" class="visually-hidden" ${index === selected ? "checked" : ""}>
              <span class="answer-letter">${letters[index]}</span><span class="answer-text">${escape(answer)}</span>
              ${status ? `<span class="answer-status">${icon(status === "correct" ? "check" : "x")}<span class="visually-hidden">${status === "correct" ? "Variantă corectă" : "Varianta ta, greșită"}</span></span>` : ""}
            </label>`;
          }).join("")}
        </fieldset>
        ${graded ? `<div class="feedback ${correct ? "ok" : ""}" id="feedback" tabindex="-1">
          <strong>${icon(correct ? "check" : "lightbulb")} ${correct ? "Corect" : `${selected === expiredAnswer ? "Timp expirat · " : ""}Răspuns corect · ${letters[question.key]}`}</strong>
          <p>${escape(question.hint)}</p>
        </div>` : ""}
        <div class="quiz-actions">
          <button type="button" class="button secondary" data-action="prev" ${session.index === 0 || timing ? "disabled" : ""}>Întrebarea anterioară</button>
          ${graded ? `<button type="button" class="button primary" data-action="next">${last ? "Vezi rezultatul" : "Următoarea întrebare"}</button>` : '<button type="submit" class="button primary" id="verify" disabled>Verifică răspunsul</button>'}
        </div>
      </form>
    </section>
    <p class="keyboard"><kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> alegi răspunsul <span aria-hidden="true">·</span> <kbd>Enter</kbd> ${graded ? "mergi mai departe" : "verifici"}</p>
    ${path === "greseli/test" ? '<p class="quiz-config"><a href="#greseli">Vezi lista de greșeli</a></p>' : path === "ordine" ? "" : `<p class="quiz-config"><a href="#${path}/configurare">Configurează un test nou</a></p>`}
  </div>`;
}

function reviewEntry(id, answer) {
  const question = byId.get(id);
  const correct = answer === question.key;
  const picked = answer === expiredAnswer ? "Timp expirat" : question.options[answer];
  return `<details><summary>Nr. ${id} · ${escape(question.text)}</summary>
    ${correct ? "" : `<p class="picked-answer"><strong>Răspunsul tău</strong> · ${escape(picked)}</p>`}
    <p class="key-answer"><strong>Răspuns corect</strong> · ${escape(question.options[question.key])}</p>
    <p><strong>De reținut</strong> · ${escape(question.hint)}</p></details>`;
}

function answerReview(correct, mistakes, answers) {
  const groups = [["correct", "Corecte", "check", correct], ["wrong", "Greșite", "x", mistakes]];
  const defaultTab = mistakes.length ? "wrong" : "correct";
  return `<section class="section review" aria-labelledby="review-title"><h2 id="review-title">Răspunsuri</h2>
    <div class="answer-tabs" role="tablist" aria-label="Răspunsuri din această sesiune">
      ${groups.map(([key, name, glyph, ids]) => `<button class="answer-tab" type="button" role="tab" id="tab-${key}" aria-controls="panel-${key}" aria-selected="${key === defaultTab}" tabindex="${key === defaultTab ? 0 : -1}" data-review-tab>${icon(glyph)} ${name} <strong>${ids.length}</strong></button>`).join("")}
    </div>
    ${groups.map(([key, name, glyph, ids]) => `<div role="tabpanel" id="panel-${key}" aria-labelledby="tab-${key}" tabindex="0" ${key === defaultTab ? "" : "hidden"}>
      ${ids.length ? ids.map((id) => reviewEntry(id, answers[id])).join("") : `<p class="review-empty">Niciun răspuns în această filă.</p>`}
    </div>`).join("")}
  </section>`;
}

function mistakeList() {
  retryIds = allIds.filter((id) => state.latest[id] !== undefined && state.latest[id] !== byId.get(id).key);
  return `<div class="study">${heading("Greșeli", "Aici găsești întrebările la care ultimul tău răspuns a fost greșit sau a expirat timpul.")}
    <div class="setup-card">
      <h2>Întrebări de refăcut</h2>
      <p>${retryIds.length ? `${countLabel(retryIds.length)} de exersat. Un răspuns corect șterge întrebarea din listă.` : "Nu ai întrebări de refăcut."}</p>
      <div class="setup-actions">
        ${retryIds.length ? '<button class="button primary" data-action="retry-mistakes">Refă greșelile</button>' : ""}
        ${state.retry && !state.retry.done ? '<a class="button secondary" href="#greseli/test">Continuă testul de refacere</a>' : ""}
      </div>
    </div>
    ${retryIds.length ? `<section class="section review" aria-label="Întrebări greșite">${retryIds.map((id) => reviewEntry(id, state.latest[id])).join("")}</section>` : ""}
  </div>`;
}

function results(session, ids, title, path) {
  const correct = ids.filter((id) => session.answers[id] === byId.get(id).key);
  const mistakes = ids.filter((id) => session.answers[id] !== byId.get(id).key);
  const percent = Math.round(correct.length * 100 / ids.length);
  retryIds = mistakes;
  const redoLink = mistakes.length ? '<button class="button primary" data-action="retry-mistakes">Refă greșelile</button>' : "";
  const otherAction = path === "ordine"
    ? '<button class="button secondary" data-action="resume-review">Recitește în ordine</button>'
    : path === "greseli/test"
      ? '<a href="#greseli" class="button secondary">Vezi lista de greșeli</a>'
      : `<a href="#${path}/configurare" class="button ${redoLink ? "secondary" : "primary"}">Test nou</a>`;

  return `<div class="study">
    <section class="results-card">
      ${tile("trophy", "amber")}
      <h1 tabindex="-1">${path === "ordine" ? "Parcurgere finalizată" : "Test finalizat"}</h1>
      <p>${title}</p>
      <strong class="score">${percent}%</strong>
      ${path === "ordine" ? orderTotals(correct.length, mistakes.length) : `<p>${correct.length} răspunsuri corecte din ${ids.length}</p>`}
      <div class="result-actions">
        <a href="#acasa" class="button secondary">Acasă</a>
        ${otherAction}
        ${redoLink}
      </div>
    </section>
    ${answerReview(correct, mistakes, session.answers)}
  </div>`;
}

function render(focus = false) {
  clearInterval(timerInterval);
  settleRandomTimeout();
  const { page, key, setup: forceNew, retry } = route();
  const label = pathLabels[page];
  const topic = byTopic.get(key);
  const orderCount = Object.keys(state.order.answers).length;
  activeQuiz = null;
  retryIds = [];
  document.querySelector("#breadcrumb").textContent = `Spațiu de studiu / ${label}`;
  document.querySelectorAll("[data-nav]").forEach((link) => {
    if (link.dataset.nav === page) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  document.querySelector("#sidebar-progress").innerHTML = `<div class="side-stat">
    <strong>${icon("chart-bar")} Parcurgere în ordine</strong>
    ${progress(orderCount, questions.length, "Progres în ordine")}
    <p>${orderCount} din ${questions.length} parcurse</p>
  </div>`;

  if (page === "acasa") main.innerHTML = home();
  else if (page === "categorii" && !topic) main.innerHTML = topicList();
  else if (page === "greseli") {
    const session = state.retry;
    const title = "Test din greșeli";
    if (!retry || !session) main.innerHTML = mistakeList();
    else if (session.done) main.innerHTML = results(session, session.ids, title, "greseli/test");
    else main.innerHTML = quiz(session, session.ids, title, "greseli/test");
  }
  else {
    const path = topic ? `categorii/${key}` : page;
    const session = page === "ordine" ? state.order : topic ? state.categoryTests[key] : state.random;
    const ids = page === "ordine" ? allIds : session?.ids;
    const title = topic?.name ?? label;
    if (!session || (forceNew && page !== "ordine")) main.innerHTML = setup(path, topic, session, forceNew);
    else if (session.done) main.innerHTML = results(session, ids, title, path);
    else main.innerHTML = quiz(session, ids, title, path);
  }

  if (focus) {
    window.scrollTo(0, 0);
    (main.querySelector("h1") || main).focus({ preventScroll: true });
  }
  if (main.querySelector("#remaining-time")) {
    timerInterval = setInterval(updateTimer, 200);
    updateTimer();
  }
}

function shuffle(source) {
  const ids = [...source];
  for (let i = ids.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids;
}

function makeSession(ids) {
  return { ids, index: 0, answers: {}, done: false };
}

function startTest(form) {
  const { key } = route();
  const fields = new FormData(form);
  const size = Number(fields.get("length"));
  const topic = byTopic.get(key);
  if (topic) {
    if (size !== topic.ids.length && !(size < topic.ids.length && testSizes.includes(size))) return;
    state.categoryTests[key] = makeSession(shuffle(topic.ids).slice(0, size));
  } else {
    if (!testSizes.includes(size)) return;
    settleRandomTimeout();
    const previous = new Set(state.random?.ids);
    const unused = allIds.filter((id) => !previous.has(id));
    // Older tests could contain the whole bank. Start a new sequence if it has no room for a disjoint set.
    const pool = unused.length >= size ? unused : allIds;
    state.random = { ...makeSession(shuffle(pool).slice(0, size)), timed: fields.has("timed") };
  }
  save();
  go(form.dataset.path);
}

function storeAnswer(session, id, answer) {
  session.answers[id] = answer;
  state.latest[id] = answer;
  delete session.deadline;
  save();
}

function settleRandomTimeout() {
  const session = state.random;
  if (session?.deadline && Date.now() >= session.deadline) {
    storeAnswer(session, session.ids[session.index], expiredAnswer);
  }
}

function grade(answer) {
  if (!activeQuiz || activeQuiz.graded) return;
  const { session, question } = activeQuiz;
  settleRandomTimeout();
  if (session.answers[question.id] === undefined) storeAnswer(session, question.id, answer);
  render();
  document.querySelector("#feedback")?.focus();
}

function updateTimer() {
  const timer = main.querySelector("#remaining-time");
  if (!timer) return;
  const seconds = Math.ceil((activeQuiz.session.deadline - Date.now()) / 1000);
  if (seconds <= 0) {
    grade(expiredAnswer);
    return;
  }
  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  if (timer.textContent !== time) timer.textContent = time;
  timer.parentElement.classList.toggle("urgent", seconds <= 10);
}

function selectReviewTab(selected) {
  main.querySelectorAll("[data-review-tab]").forEach((tab) => {
    const active = selected === tab;
    tab.setAttribute("aria-selected", active);
    tab.tabIndex = active ? 0 : -1;
    document.getElementById(tab.getAttribute("aria-controls")).hidden = !active;
  });
  selected.focus();
}

main.addEventListener("submit", (event) => {
  event.preventDefault();
  if (event.target.id === "test-setup") startTest(event.target);
  if (event.target.id === "question-form") {
    const checked = event.target.querySelector("input:checked");
    if (checked) grade(Number(checked.value));
  }
});

main.addEventListener("change", (event) => {
  if (event.target.name === "answer") document.querySelector("#verify").disabled = false;
});

main.addEventListener("click", (event) => {
  const tab = event.target.closest("[data-review-tab]");
  if (tab) selectReviewTab(tab);
  const action = event.target.closest("[data-action]")?.dataset.action;
  if (action === "retry-mistakes" && retryIds.length) {
    state.retry = makeSession(shuffle(retryIds));
    save();
    go("greseli/test");
    return;
  }
  if (action === "resume-review") {
    state.order.done = false;
    state.order.index = 0;
  } else if (activeQuiz && action === "prev" && activeQuiz.session.index > 0 && (!activeQuiz.session.timed || activeQuiz.graded)) {
    activeQuiz.session.index -= 1;
  } else if (activeQuiz && action === "next" && activeQuiz.graded) {
    const { session, ids } = activeQuiz;
    if (session.index < ids.length - 1) session.index += 1;
    else session.done = true;
  } else return;
  save();
  render(true);
});

main.addEventListener("keydown", (event) => {
  if (!event.target.matches("[data-review-tab]") || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
  const [first, last] = main.querySelectorAll("[data-review-tab]");
  const selected = event.key === "Home" ? first : event.key === "End" ? last : event.target === first ? last : first;
  event.preventDefault();
  selectReviewTab(selected);
});

document.addEventListener("keydown", (event) => {
  if (!activeQuiz || event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (event.target.closest("a, input, button, select, textarea, summary")) return;
  if (["1", "2", "3"].includes(event.key) && !activeQuiz.graded) {
    const radio = main.querySelector(`input[value="${Number(event.key) - 1}"]`);
    radio.checked = true;
    document.querySelector("#verify").disabled = false;
    event.preventDefault();
  } else if (event.key === "Enter") {
    const button = main.querySelector("#verify, [data-action=next]");
    if (button && !button.disabled) {
      event.preventDefault();
      button.click();
    }
  }
});

document.querySelector(".skip-link").addEventListener("click", (event) => {
  event.preventDefault();
  main.focus();
});

window.addEventListener("hashchange", () => render(true));
render();
