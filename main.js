/* ===== الإعدادات: الصق بيانات مشروعك هنا (Supabase > Project Settings > API) ===== */
const SUPABASE_URL = 'https://zwgkbimdjyyamxewpdgq.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inp3Z2tiaW1kanl5YW14ZXdwZGdxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTgzNjg0NDEsImV4cCI6MjExMzk0NDQ0MX0.O7JrPZ1OMHz8padcJNWSMlv9peHzjq1L-CtQR4lxsl0'; // المفتاح العام فقط، لا تضع service_role أبداً
const EXAM_DATE = new Date('2027-06-01T08:00:00'); // بتوقيت جهاز الطالب
const WEAK = 60;
const TROPHIES = [
  ['first', 'البداية القوية', 'أكمل أول اختبار', () => attempts.length > 0],
  ['genius', 'عبقري المسائل', 'حل مسألة بقيمة 25 نقطة', () => attempts.some(a => a.solved_hard)],
  ['diligent', 'مثابر', 'ادرس 10 ساعات', () => sum(logs) >= 10],
  ['legend', 'أسطورة التاسع', 'اجمع 500 نقطة', () => profile.points >= 500]
];
/* ================================================================== */

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
let db, user, profile, attempts = [], logs = [];
let quiz, chart, signup = false, pending = 0;

function toast(msg, bad) {
  const t = document.createElement('div');
  t.className = 'toast' + (bad ? ' error' : '');
  t.textContent = msg;
  $('#toasts').append(t);
  setTimeout(() => t.remove(), 4000);
}

// ينفذ عملية مع مؤشر تحميل ومعالجة موحدة للأخطاء
async function run(fn, btn) {
  pending++; $('#loader').hidden = false;
  if (btn) btn.disabled = true;
  try { await fn(); return true; }
  catch (e) {
    console.error(e);
    const m = e.message || '';
    toast(/Invalid login/.test(m) ? 'البريد أو كلمة المرور غير صحيحة'
      : /already registered/.test(m) ? 'هذا البريد مسجل مسبقاً'
      : /not confirmed/.test(m) ? 'أكّد بريدك الإلكتروني أولاً'
      : 'تعذر تنفيذ العملية، تحقق من الاتصال وحاول مجدداً', true);
    return false;
  } finally {
    if (btn) btn.disabled = false;
    if (!--pending) $('#loader').hidden = true;
  }
}
const check = ({ data, error }) => { if (error) throw error; return data; };

// يجلب كل الصفوف على دفعات (حد Supabase الافتراضي 1000)
async function all(table) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const page = check(await db.from(table).select('*').order('id').range(from, from + 999));
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
}

/* ---------- المصادقة ---------- */
function setAuthMode() {
  $('#nameRow').hidden = !signup;
  $('#name').required = signup;
  $('#authBtn').textContent = signup ? 'إنشاء الحساب' : 'تسجيل الدخول';
  $('#authSwitch').textContent = signup ? 'لديك حساب؟ سجّل الدخول' : 'ليس لديك حساب؟ أنشئ حساباً';
}

async function submitAuth(e) {
  e.preventDefault();
  const email = $('#email').value.trim(), password = $('#password').value;
  await run(async () => {
    const data = check(signup
      ? await db.auth.signUp({ email, password, options: { data: { name: $('#name').value.trim() } } })
      : await db.auth.signInWithPassword({ email, password }));
    if (signup && !data.session) toast('تحقق من بريدك لتأكيد الحساب ثم سجّل الدخول');
  }, $('#authBtn'));
}

async function onSession(session) {
  if (!session) {
    user = null; quiz = null;
    $('#app').hidden = true; $('#auth').hidden = false;
    return;
  }
  if (user?.id === session.user.id) return;
  user = session.user;
  const ok = await run(async () => {
    [attempts, logs] = await Promise.all(['quiz_attempts', 'study_logs'].map(all));
    profile = check(await db.from('profiles').select('*').eq('id', user.id).single());
  });
  if (!ok) { user = null; $('#auth').hidden = false; return; }
  $('#auth').hidden = true; $('#app').hidden = false;
  $('#hello').textContent = `أهلاً ${profile.name}`;
  const options = SUBJECTS.map(s => `<option>${esc(s)}</option>`).join('');
  $('#qSubject').innerHTML = $('#logSubject').innerHTML = options;
  $('#target').value = profile.daily_target;
  fillLessons(); resetQuiz(); renderWeek(); render(); show('home'); timerUI(); awardTrophies();
}

/* ---------- التحليلات ---------- */
const lessonsOf = s => [...new Set(QUESTIONS_BANK.filter(q => q.subject === s).map(q => q.lesson))];
function mastery(subject, lesson) {
  const list = attempts.filter(a => a.subject === subject && (!lesson || a.lesson === lesson));
  const total = list.reduce((n, a) => n + a.total_questions, 0);
  return total ? Math.round(100 * list.reduce((n, a) => n + a.score, 0) / total) : null;
}
const bar = (label, pct) => `<div class="row"><div><span>${esc(label)}</span><span>${pct === null ? 'لم تختبر بعد' : pct + '%'}</span></div><progress max="100" value="${pct ?? 0}"></progress></div>`;
const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const sum = list => +list.reduce((n, l) => n + Number(l.hours), 0).toFixed(2);

function render() {
  const weak = SUBJECTS.flatMap(s => [[s, mastery(s)], ...lessonsOf(s).map(l => [`${s}: ${l}`, mastery(s, l)])])
    .filter(([, p]) => p !== null && p < WEAK);
  const weakHtml = '<h3>نقاط الضعف (تحتاج تركيز)</h3>' + (weak.length
    ? weak.map(([n, p]) => `<div class="weak">${esc(n)}: ${p}%</div>`).join('')
    : `<p>${attempts.length ? 'لا توجد نقاط ضعف حالياً، أحسنت!' : 'حل أول اختبار لتظهر نتائجك هنا.'}</p>`);
  $('#weak').innerHTML = $('#weakHome').innerHTML = weakHtml;

  $('#mastery').innerHTML = SUBJECTS.map(s => `<details><summary>${bar(s, mastery(s))}</summary>${
    lessonsOf(s).map(l => bar(l, mastery(s, l))).join('')}</details>`).join('');
  $$('.trophies').forEach(el => el.innerHTML = TROPHIES.map(([id, name, hint]) =>
    `<div class="trophy ${profile.unlocked_trophies.includes(id) ? 'on' : ''}"><i class="fa-solid fa-trophy"></i><b>${name}</b><div>${hint}</div></div>`).join(''));

  const today = sum(logs.filter(l => l.log_date === localDay()));
  const since = new Date(); since.setDate(since.getDate() - 6);
  const week = sum(logs.filter(l => l.log_date >= localDay(since)));
  const target = profile.daily_target;
  $('#summary').innerHTML = [['نقاطي', profile.points], ['اختبارات منجزة', attempts.length], ['ساعات اليوم', `${today} / ${target}`], ['مجموع الساعات', sum(logs)]]
    .map(([k, v]) => `<div class="card">${k}<b>${v}</b></div>`).join('');

  // المطلوب منذ إنشاء الحساب حتى اليوم
  const joined = new Date(user.created_at); joined.setHours(0, 0, 0, 0);
  const elapsed = Math.floor((Date.now() - joined) / 864e5) + 1;
  $('#hoursBox').innerHTML = '<h3>ساعاتك مقابل الهدف</h3>' +
    [['اليوم', today, target], ['آخر 7 أيام', week, target * 7], ['منذ التسجيل', sum(logs), target * elapsed]]
      .map(([k, v, t]) => `<div class="row"><div><span>${k}</span><span>${v} / ${t} ساعة</span></div><progress max="${t}" value="${v}"></progress></div>`).join('') +
    SUBJECTS.map(s => [s, sum(logs.filter(l => l.subject === s))]).filter(([, h]) => h)
      .map(([n, h]) => `<p>${esc(n)}: ${h} ساعة</p>`).join('');
  planInfo();
}

function drawChart() {
  if (!window.Chart) return toast('تعذر تحميل مكتبة الرسوم', true);
  const data = SUBJECTS.map(s => mastery(s) ?? 0);
  chart?.destroy();
  Chart.defaults.color = '#e2e8f0';
  Chart.defaults.font.family = 'Cairo';
  chart = new Chart($('#chart'), {
    type: 'bar',
    data: { labels: SUBJECTS, datasets: [{ label: 'نسبة الإتقان %', data, backgroundColor: data.map(p => p < WEAK ? '#f59e0b' : '#38bdf8') }] },
    options: { indexAxis: 'y', maintainAspectRatio: false, scales: { x: { min: 0, max: 100, reverse: true }, y: { position: 'right' } }, plugins: { tooltip: { rtl: true } } }
  });
}

function show(view) {
  $$('section').forEach(s => s.hidden = s.id !== view);
  $$('nav [data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === view));
  if (view === 'stats') drawChart();
  window.scrollTo(0, 0);
}

/* ---------- الكؤوس ---------- */
// تُعاد قراءة النقاط من القاعدة ثم تُفتح الكؤوس المستحقة
async function awardTrophies() {
  await run(async () => {
    profile = check(await db.from('profiles').select('*').eq('id', user.id).single());
    const fresh = TROPHIES.filter(([id, , , earned]) => !profile.unlocked_trophies.includes(id) && earned());
    if (fresh.length) {
      const unlocked_trophies = [...profile.unlocked_trophies, ...fresh.map(t => t[0])];
      profile = check(await db.from('profiles').update({ unlocked_trophies }).eq('id', user.id).select().single());
      fresh.forEach(t => toast(`🏆 فتحت كأس "${t[1]}"`));
    }
    render();
  });
}

/* ---------- الاختبارات ---------- */
function fillLessons() {
  const subject = $('#qSubject').value, list = lessonsOf(subject);
  $('#qLesson').innerHTML = list.map(l => `<option>${esc(l)}</option>`).join('');
  $('#startQuiz').disabled = !list.length;
  $('#subjectList').innerHTML = SUBJECTS.map(s => {
    const n = QUESTIONS_BANK.filter(q => q.subject === s).length;
    return `<button class="subject ${s === subject ? 'on' : ''}" data-s="${esc(s)}">${esc(s)}<span class="badge">${n ? n + ' سؤالاً' : 'قريباً - جاري إضافة الأسئلة'}</span></button>`;
  }).join('');
}
function resetQuiz() { quiz = null; $('#picker').hidden = false; $('#quizBox').hidden = true; }
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

function startQuiz() {
  const subject = $('#qSubject').value, lesson = $('#qLesson').value;
  // الأسئلة التي تعتمد على "المعطيات السابقة" تبقى بعد سؤالها الأصلي عند الخلط
  const groups = [];
  QUESTIONS_BANK.filter(q => q.subject === subject && q.lesson === lesson).forEach(q => {
    if (q.question.includes('السابق') && groups.length) groups.at(-1).push(q); else groups.push([q]);
  });
  const pool = shuffle(groups).flat();
  if (!pool.length) return toast('لا توجد أسئلة لهذا الدرس بعد', true);
  const count = +$('#qCount').value || pool.length;
  quiz = { subject, lesson, questions: pool.slice(0, count), i: 0, score: 0, points: 0, hard: false };
  $('#picker').hidden = true; $('#quizBox').hidden = false;
  showQuestion();
}

// يعرض المعادلات داخل النص العربي من اليسار لليمين مع كسور وجذور
function math(text) {
  const atom = String.raw`(?:\d*√?\((?:[^()]|\([^()]*\))*\)|[A-Za-z0-9.π√²³]+)`;
  const fraction = new RegExp(`(${atom})\\s*/\\s*(${atom})`, 'g');
  const bare = t => /^\([^()]*\)$/.test(t) ? t.slice(1, -1) : t;
  const count = (t, c) => t.split(c).length - 1;
  const safe = t => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return String(text).replace(/[^\u0600-\u06FF\s][^\u0600-\u06FF]*/g, run => {
    // الرموز التي تتبع الجملة العربية تبقى خارج المعادلة
    let head = run.match(/^(?:=>|[÷×=+<>≤≥:\s]|-\s|\))*/)[0], body = run.slice(head.length), tail = '';
    while (/[\s:.\-]$/.test(body) || (body.endsWith(')') && count(body, ')') > count(body, '('))) {
      tail = body.slice(-1) + tail; body = body.slice(0, -1);
    }
    if (!/[A-Za-z0-9√π]/.test(body)) return safe(run);
    const html = safe(body)
      .replace(fraction, (_, a, b) => `<span class="frac"><span>${bare(a)}</span><span>${bare(b)}</span></span>`)
      .replace(/√(\d+(?:\.\d+)?|[A-Za-z])/g, '√<span class="rt">$1</span>');
    return `${safe(head)}<span class="math" dir="ltr">${html}</span>${safe(tail)}`;
  });
}

function showQuestion() {
  const q = quiz.questions[quiz.i], box = $('#quizBox');
  const options = q.options.length > 2 ? shuffle([...q.options]) : q.options;
  box.innerHTML = `<p>سؤال ${quiz.i + 1} من ${quiz.questions.length} | نقاط هذا الاختبار: <b id="live">${quiz.points}</b></p>
    <p class="question">${math(q.question)}</p>
    ${options.map(o => `<button class="option" data-o="${esc(o)}">${math(o)}</button>`).join('')}
    <div id="feedback" aria-live="polite"></div>`;
  const buttons = [...box.querySelectorAll('.option')];
  buttons.forEach(b => b.onclick = () => {
    const ok = b.dataset.o === q.correct;
    if (ok) { quiz.score++; quiz.points += q.points; quiz.hard ||= q.points === 25; }
    else b.classList.add('wrong');
    buttons.forEach(x => { x.disabled = true; if (x.dataset.o === q.correct) x.classList.add('right'); });
    $('#live').textContent = quiz.points;
    const last = quiz.i === quiz.questions.length - 1;
    $('#feedback').innerHTML = `<p class="explain">${ok ? `إجابة صحيحة، +${q.points} نقطة.` : 'إجابة خاطئة.'} ${math(q.explanation)}</p>
      <button class="btn" id="next">${last ? 'أنهِ الاختبار' : 'السؤال التالي'}</button>`;
    $('#next').onclick = () => { if (last) finishQuiz(); else { quiz.i++; showQuestion(); } };
  });
}

function finishQuiz() {
  const { subject, lesson, score, questions, hard } = quiz;
  const bonus = score === questions.length ? 25 : 0, points = quiz.points + bonus;
  $('#quizBox').innerHTML = `<h3>نتيجتك: ${score} من ${questions.length}</h3><p>النقاط: ${points}${bonus ? ' (منها 25 مكافأة العلامة الكاملة)' : ''}</p>
    <button class="btn" id="save">احفظ النتيجة</button><button class="btn alt" id="again">اختبار جديد</button>`;
  const save = $('#save');
  $('#again').onclick = resetQuiz;
  save.onclick = async () => {
    const ok = await run(async () => {
      attempts.push(check(await db.from('quiz_attempts').insert({ subject, lesson, score, total_questions: questions.length, points_earned: points, solved_hard: hard }).select().single()));
      toast('حُفظت النتيجة');
    }, save);
    if (ok) { save.disabled = true; save.textContent = 'تم الحفظ'; await awardTrophies(); }
  };
  save.click();
}

/* ---------- الخطة ---------- */
function renderWeek() {
  $('#week').innerHTML = DAYS.map((d, i) => `<details data-day="${i}"><summary></summary><div class="chips">${
    SUBJECTS.map(s => `<label><input type="checkbox" value="${esc(s)}" ${profile.plan[i]?.includes(s) ? 'checked' : ''}>${esc(s)}</label>`).join('')}</div></details>`).join('');
  planInfo();
}
function planInfo() {
  const target = +$('#target').value || profile.daily_target;
  const days = Math.max(0, Math.ceil((EXAM_DATE - Date.now()) / 864e5));
  $('#planInfo').textContent = `بقي ${days} يوماً، أي نحو ${days * target} ساعة دراسة حتى الامتحان. تتكرر الخطة أسبوعياً.`;
  $$('#week details').forEach(el => {
    const n = el.querySelectorAll(':checked').length;
    el.querySelector('summary').textContent = `${DAYS[el.dataset.day]}: ` + (n ? `${n} مواد، ${(target / n).toFixed(1)} ساعة لكل مادة` : 'لا توجد مواد');
  });
}
function autoPlan() {
  // المواد الأضعف أولاً، ثلاث مواد يومياً، والجمعة راحة
  const order = [...SUBJECTS].sort((a, b) => (mastery(a) ?? 50) - (mastery(b) ?? 50));
  let k = 0;
  $$('#week details').forEach(el => {
    const pick = el.dataset.day === '5' ? [] : [0, 1, 2].map(() => order[k++ % order.length]);
    el.querySelectorAll('input').forEach(c => c.checked = pick.includes(c.value));
  });
  planInfo(); toast('وُزعت المواد، اضغط "احفظ الخطة"');
}
async function savePlan() {
  const daily_target = Number($('#target').value);
  if (!Number.isInteger(daily_target) || daily_target < 1 || daily_target > 12) return toast('الهدف يجب أن يكون بين 1 و12 ساعة', true);
  const plan = Object.fromEntries($$('#week details').map(el => [el.dataset.day, [...el.querySelectorAll(':checked')].map(c => c.value)]));
  await run(async () => {
    profile = check(await db.from('profiles').update({ daily_target, plan }).eq('id', user.id).select().single());
    render(); toast('حُفظت الخطة');
  }, $('#savePlan'));
}

/* ---------- المؤقت وتسجيل الساعات ---------- */
const timerKey = () => `timer:${user.id}`;
const getTimer = () => { try { return JSON.parse(localStorage.getItem(timerKey())); } catch { return null; } };
function timerUI() {
  if (!user) return;
  const t = getTimer();
  const s = t ? Math.floor(((t.end || Date.now()) - t.start) / 1000) : 0;
  $('#timer').textContent = [s / 3600, s / 60 % 60, s % 60].map(v => String(Math.floor(v)).padStart(2, '0')).join(':');
  $('#timerBtn').textContent = !t ? 'ابدأ المؤقت' : t.end ? 'أعد محاولة الحفظ' : 'أوقف واحفظ';
}
async function addLog(subject, hours, btn) {
  const ok = await run(async () => {
    const row = check(await db.from('study_logs').insert({ subject, hours, log_date: localDay() }).select().single());
    logs.push(row); render(); toast('سُجلت ساعات الدراسة');
  }, btn);
  if (ok) await awardTrophies();
  return ok;
}
async function toggleTimer() {
  try {
    const t = getTimer();
    if (!t) localStorage.setItem(timerKey(), JSON.stringify({ start: Date.now(), subject: $('#logSubject').value }));
    else {
      t.end ||= Date.now();
      localStorage.setItem(timerKey(), JSON.stringify(t));
      const hours = Math.min(12, +((t.end - t.start) / 36e5).toFixed(2));
      if (hours < 0.02) { localStorage.removeItem(timerKey()); toast('المدة أقصر من دقيقة، لم تُسجل', true); }
      else if (await addLog(t.subject, hours, $('#timerBtn'))) localStorage.removeItem(timerKey());
    }
  } catch { toast('المتصفح يمنع التخزين، أدخل الساعات يدوياً', true); }
  timerUI();
}
async function manualLog() {
  const hours = +$('#hours').value;
  if (!(hours >= 0.25 && hours <= 12)) return toast('أدخل ساعات بين 0.25 و12', true);
  if (await addLog($('#logSubject').value, hours, $('#addLog'))) $('#hours').value = '';
}

function countdown() {
  const s = Math.max(0, Math.floor((EXAM_DATE - Date.now()) / 1000));
  $('#countdown').innerHTML = [['يوم', s / 86400], ['ساعة', s / 3600 % 24], ['دقيقة', s / 60 % 60], ['ثانية', s % 60]]
    .map(([k, v]) => `<div><b>${Math.floor(v)}</b>${k}</div>`).join('');
}

/* ---------- التشغيل ---------- */
function init() {
  $('#loader').hidden = true;
  if (!window.supabase || SUPABASE_URL.includes('YOUR-PROJECT')) {
    $('#auth').hidden = false;
    $('#authBtn').disabled = true;
    return toast('ضع بيانات Supabase في أعلى main.js وتأكد من الاتصال', true);
  }
  db = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  $('#authForm').onsubmit = submitAuth;
  $('#authSwitch').onclick = () => { signup = !signup; setAuthMode(); };
  $('#logout').onclick = () => run(async () => check(await db.auth.signOut()), $('#logout'));
  $$('nav [data-view]').forEach(b => b.onclick = () => show(b.dataset.view));
  $('#qSubject').onchange = fillLessons;
  $('#subjectList').onclick = e => {
    const b = e.target.closest('[data-s]');
    if (b) { $('#qSubject').value = b.dataset.s; fillLessons(); }
  };
  $('#startQuiz').onclick = startQuiz;
  $('#week').onchange = $('#target').oninput = planInfo;
  $('#autoPlan').onclick = autoPlan;
  $('#savePlan').onclick = savePlan;
  $('#timerBtn').onclick = toggleTimer;
  $('#addLog').onclick = manualLog;
  setInterval(() => { countdown(); timerUI(); }, 1000);
  countdown();
  // setTimeout يمنع تعليق مكتبة Supabase عند استدعائها من داخل المستمع
  db.auth.onAuthStateChange((_event, session) => setTimeout(() => onSession(session), 0));
}
init();
