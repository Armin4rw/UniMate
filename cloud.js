(() => {
"use strict";
const API = "https://unimate-api.aqapwrsydarmyn8.workers.dev";
const KEY = "unimate_mvp_v1";
const TOKEN_KEY = "unimate_session";
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s || "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let mode = "login";
let busy = false;

const style = document.createElement("style");
style.textContent = `
#unimate-auth{position:fixed;inset:0;z-index:9999;background:radial-gradient(ellipse at 80% 0%,#55228b66,transparent 42%),#090812;display:grid;place-items:center;padding:18px;font-family:Vazirmatn,Tahoma,sans-serif;color:#f5f1ff}
#unimate-auth .auth-card{width:min(100%,420px);background:linear-gradient(145deg,#1d172b,#110e1b);border:1px solid #49345f;border-radius:26px;padding:28px;box-shadow:0 25px 70px #0009;position:relative;overflow:hidden}
#unimate-auth h1{font-size:23px;margin:0 0 7px}#unimate-auth p{font-size:12px;color:#b3a4c4;line-height:1.9;margin:0 0 20px}
#unimate-auth label{display:block;font-size:11px;margin:12px 0 6px}
#unimate-auth input{width:100%;box-sizing:border-box;border:1px solid #49345f;border-radius:12px;padding:13px;background:#100d19;color:#fff;font:inherit;font-size:13px;outline:none}
#unimate-auth button{width:100%;border:0;border-radius:11px;padding:12px;margin-top:14px;background:linear-gradient(110deg,#a855f7,#6d28d9);color:white;border:1px solid #c18aff;box-shadow:0 8px 24px #7c3aed55;font:inherit;font-weight:700;cursor:pointer}
#unimate-auth .switch{background:transparent;color:#d0a2ff;margin-top:5px}
#unimate-auth .error{color:#ff8f9c;font-size:11px;min-height:20px;margin-top:10px}
`;
document.head.appendChild(style);

function authScreen() {
  let root = $("#unimate-auth");
  if (!root) {
    root = document.createElement("div");
    root.id = "unimate-auth";
    document.body.appendChild(root);
  }
  root.innerHTML = `<section class="auth-card" dir="rtl">
    <div style="display:flex;align-items:center;gap:10px;margin-bottom:18px"><span style="width:46px;height:46px;border-radius:15px;background:linear-gradient(145deg,#b15cff,#6424d8);color:white;display:grid;place-items:center;font-size:21px;font-weight:900;box-shadow:0 0 24px #8b5cf666"><svg viewBox="0 0 100 100" width="34" height="34" aria-hidden="true"><path d="M8 28 50 8l42 20-42 20z" fill="#ead7ff"/><path d="M22 39v31c16 12 40 12 56 0V39L50 56z" fill="#8b5cf6"/><path d="M92 28v35" stroke="#ead7ff" stroke-width="4" stroke-linecap="round"/></svg></span><b style="font-size:19px">UniMate</b></div>
    <h1>${mode === "login" ? "ورود به حساب" : "ساخت حساب کاربری"}</h1>
    <p>برای نگهداری و همگام‌سازی برنامه‌هایت، وارد حساب UniMate شو.</p>
    <form id="unimate-auth-form">
      ${mode === "register" ? '<label for="auth-name">نام نمایشی</label><input id="auth-name" name="display_name" maxlength="70" autocomplete="name" required>' : ""}
      <label for="auth-email">ایمیل</label><input id="auth-email" name="email" type="email" autocomplete="email" required>
      <label for="auth-password">گذرواژه</label><input id="auth-password" name="password" type="password" minlength="10" maxlength="128" autocomplete="${mode === "login" ? "current-password" : "new-password"}" required>
      <div class="error" id="auth-error" role="alert"></div>
      <button type="submit" ${busy ? "disabled" : ""}>${busy ? "در حال بررسی..." : (mode === "login" ? "ورود" : "ایجاد حساب")}</button>
    </form>
    <button class="switch" id="auth-switch" type="button">${mode === "login" ? "حساب نداری؟ ثبت‌نام کن" : "قبلاً حساب ساخته‌ای؟ وارد شو"}</button>
  </section>`;
  $("#auth-switch").addEventListener("click", () => { mode = mode === "login" ? "register" : "login"; authScreen(); });
  $("#unimate-auth-form").addEventListener("submit", submitAuth);
}
async function request(path, options = {}) {
  const token = localStorage.getItem(TOKEN_KEY);
  const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
  if (token) headers.Authorization = "Bearer " + token;
  const res = await fetch(API + path, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "ارتباط با سرور ناموفق بود.");
  return data;
}
function normalize(tasks, classes, exams) {
  return {
    tasks: tasks.map(x => ({id:x.id,title:x.title,course:x.course,due:x.due_date,done:!!x.is_done})),
    classes: classes.map(x => ({id:x.id,name:x.name,teacher:x.teacher,day:x.day,start:x.start_time,end:x.end_time,room:x.room})),
    exams: exams.map(x => ({id:x.id,title:x.title,course:x.course,date:x.exam_date,time:x.exam_time}))
  };
}
async function migrateLocalDataIfNeeded() {
  let local;
  try { local = JSON.parse(localStorage.getItem(KEY) || "null"); } catch { local = null; }
  if (!local) return;
  const [remoteTasks, remoteClasses, remoteExams] = await Promise.all([
    request("/api/tasks"), request("/api/classes"), request("/api/exams")
  ]);
  const hasRemote = (remoteTasks.items || []).length + (remoteClasses.items || []).length + (remoteExams.items || []).length > 0;
  if (hasRemote) return;
  for (const item of (local.tasks || [])) {
    await request("/api/tasks", {method:"POST", body:JSON.stringify({
      title:item.title, course:item.course || "", due_date:item.due || "", is_done:!!item.done
    })});
  }
  for (const item of (local.classes || [])) {
    await request("/api/classes", {method:"POST", body:JSON.stringify({
      name:item.name, teacher:item.teacher || "", day:item.day || "",
      start_time:item.start || "", end_time:item.end || "", room:item.room || ""
    })});
  }
  for (const item of (local.exams || [])) {
    await request("/api/exams", {method:"POST", body:JSON.stringify({
      title:item.title, course:item.course || "", exam_date:item.date || "", exam_time:item.time || ""
    })});
  }
}
async function refreshData() {
  const [tasks, classes, exams] = await Promise.all([
    request("/api/tasks"), request("/api/classes"), request("/api/exams")
  ]);
  const data = normalize(tasks.items || [], classes.items || [], exams.items || []);
  const next = JSON.stringify(data);
  if (localStorage.getItem(KEY) !== next) {
    localStorage.setItem(KEY, next);
    location.reload();
    return;
  }
  const screen = $("#unimate-auth");
  if (screen) screen.remove();
}
async function submitAuth(event) {
  event.preventDefault();
  if (busy) return;
  busy = true;
  const form = new FormData(event.currentTarget);
  const payload = Object.fromEntries(form.entries());
  const error = $("#auth-error");
  const button = event.currentTarget.querySelector('button[type="submit"]');
  button.disabled = true; button.textContent = "در حال بررسی...";
  try {
    const result = await request(mode === "login" ? "/api/auth/login" : "/api/auth/register", {
      method:"POST", body:JSON.stringify(payload)
    });
    localStorage.setItem(TOKEN_KEY, result.token);
    await migrateLocalDataIfNeeded();
    await refreshData();
  } catch (e) {
    error.textContent = e.message;
    button.disabled = false;
    button.textContent = mode === "login" ? "ورود" : "ایجاد حساب";
  } finally { busy = false; }
}
async function boot() {
  const token = localStorage.getItem(TOKEN_KEY);
  if (!token) { authScreen(); return; }
  try {
    await request("/api/me");
    await refreshData();
  } catch (e) {
    localStorage.removeItem(TOKEN_KEY);
    authScreen();
    const error = $("#auth-error");
    if (error) error.textContent = e.message;
  }
}
async function reloadFromServer() {
  const [tasks, classes, exams] = await Promise.all([
    request("/api/tasks"), request("/api/classes"), request("/api/exams")
  ]);
  localStorage.setItem(KEY, JSON.stringify(normalize(tasks.items || [], classes.items || [], exams.items || [])));
  location.reload();
}
document.addEventListener("submit", async event => {
  if (event.target.id !== "form") return;
  event.preventDefault(); event.stopImmediatePropagation();
  const form = new FormData(event.target), values = Object.fromEntries(form.entries());
  const type = event.target.dataset.type;
  let path, body;
  if (type === "task") { path="/api/tasks"; body={title:values.title,course:values.course,due_date:values.due,is_done:false}; }
  else if (type === "exam") { path="/api/exams"; body={title:values.title,course:values.course,exam_date:values.date,exam_time:values.time}; }
  else if (type === "class") { path="/api/classes"; body={name:values.name,teacher:values.teacher,day:values.day,start_time:values.start,end_time:values.end,room:values.room}; }
  else return;
  const submit = event.target.querySelector('[type="submit"]');
  if (submit) { submit.disabled=true; submit.textContent="در حال ذخیره..."; }
  try { await request(path,{method:"POST",body:JSON.stringify(body)}); await reloadFromServer(); }
  catch(e) { alert(e.message); if(submit){submit.disabled=false;submit.textContent="ثبت اطلاعات";} }
}, true);
document.addEventListener("click", async event => {
  const toggle = event.target.closest("[data-toggle]");
  const delExam = event.target.closest("[data-delete-exam]");
  const delClass = event.target.closest("[data-delete-class]");
  const target = toggle || delExam || delClass;
  if (!target) return;
  event.preventDefault(); event.stopImmediatePropagation();
  try {
    if (toggle) await request("/api/tasks/"+encodeURIComponent(target.dataset.toggle),{method:"PATCH",body:JSON.stringify({is_done:target.checked})});
    if (delExam) await request("/api/exams/"+encodeURIComponent(target.dataset.deleteExam),{method:"DELETE"});
    if (delClass) await request("/api/classes/"+encodeURIComponent(target.dataset.deleteClass),{method:"DELETE"});
    await reloadFromServer();
  } catch(e) { alert(e.message); }
}, true);
boot();
})();