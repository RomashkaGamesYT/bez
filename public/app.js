const $ = (s) => document.querySelector(s);
const app = $("#app"),
  dialog = $("dialog"),
  toast = $("#toast");
const standalone = location.protocol === "file:";
const demo = standalone || location.search === "?demo" ? createDemo() : null;
const esc = (x) =>
  String(x ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const button = (a, label, i, cl = "", id = "") =>
  `<button type="button" class="${cl}" data-a="${a}" data-id="${esc(id)}" aria-label="${label}" title="${label}">${i ? icon(i) : ""}${cl.includes("only") ? "" : label}</button>`;
const tabs = {
  inbox: "Входящие",
  sent: "Отправленные",
  drafts: "Черновики",
  star: "Избранное",
};
let state,
  folder = "inbox",
  q = "",
  filter = false,
  search = false,
  current,
  writing,
  timer,
  version = 0,
  busy = false;
let address = new URLSearchParams(location.search)
  .get("to")
  ?.replace(/^@/, "")
  .slice(0, 24);
function tell(msg, undo = "") {
  clearTimeout(timer);
  toast.innerHTML =
    esc(msg) + (undo ? button("undo", "Вернуть", "", "", undo) : "");
  toast.className = "show";
  timer = setTimeout(() => (toast.className = ""), 4000);
}
async function api(action, p = {}) {
  if (demo) return demo(action, p);
  if (document.querySelector('script[src="cloud.js"]') && !window.bezCloud) {
    throw Error("Не удалось загрузить Supabase. Обнови страницу");
  }
  if (window.bezCloud) {
    try {
      const result = await window.bezCloud(action, p);
      if (result.needsHandle) {
        state = null;
        dialog.close();
        app.innerHTML = `<div class="auth"><div class="logo">${logo}</div><div class="postcard">${stamp(0)}</div>
        <h1>Адрес ящика</h1><p>Выбери свободный адрес для получения писем.</p>
        <form id="claim"><label>Адрес<input name="handle" required pattern="[A-Za-z0-9_]{3,24}" placeholder="3–24 символа, латиница, цифры или _"></label><button class="red">Создать ящик</button></form>${button("logout", "Выйти", "log-out")}</div>`;
        throw Error("Выбери адрес ящика");
      }
      return result;
    } catch (e) {
      if (e.message === "Войди в почту") {
        state = null;
        dialog.close();
        auth();
      }
      throw e;
    }
  }
  const r = await fetch("/api/" + action, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Post": "1" },
    body: JSON.stringify(p),
  });
  const data = await r.json();
  if (!r.ok) {
    if (r.status === 401 && action !== "login") {
      state = null;
      dialog.close();
      auth();
      throw Error("Войди в почту");
    }
    throw Error(data.error);
  }
  return data;
}
function auth(register = false) {
  app.innerHTML = `<div class="auth"><div class="logo">${logo}</div><div class="postcard">${stamp(0)}${stamp(1)}${stamp(2)}</div>
 <h1>${address ? "Письмо для @" + esc(address) : register ? "Новый ящик" : "Вход в почту"}</h1>
 <p>${address ? "Войди или создай ящик. Получатель не увидит твой адрес." : "Пиши и отвечай анонимно. Только сервис знает, какие аккаунты участвуют в переписке."}</p>
 <form id="${register ? "register" : "login"}">
 ${register ? '<label>Адрес ящика<input name="handle" placeholder="rskvd" required pattern="[A-Za-z0-9_]{3,24}" title="3–24 символа, латиница, цифры или _"></label>' : ""}
 <label>Электронная почта<input type="email" autocomplete="username" placeholder="name@example.com" name="email" required></label>
 <label>Пароль<input type="password" name="password" autocomplete="${register ? "new-password" : "current-password"}" placeholder="От 10 символов" minlength="10" maxlength="200" required></label>
 <button class="red">${register ? "Создать ящик" : "Войти"}${icon("chevron-right")}</button></form>
 ${register ? button("login", "Уже есть ящик? Войти") : button("register", "Создать ящик")}<a href="?demo">Посмотреть демо</a></div>`;
}
function frame(body, dock = false) {
  const active = folder === "star";
  const nav =
    button("mail", "Почта", "mail", !active ? "active" : "") +
    button("random", "Случайное", "shuffle") +
    button("fav", "Избранное", "star", active ? "active" : "");
  app.innerHTML = `<header><div class="bar"><button class="logo" data-a="mail">${logo}</button><nav>${nav}</nav><div class="end">${demo ? '<button class="badge" data-a="demo">Демо</button>' : ""}${button("write", "Написать", "square-pen", "red compose")}<button class="avatar" aria-label="Профиль" data-a="profile">${avatar}</button></div></div></header>
 <main>${body}</main>${dock ? `<div class="dock">${button("mail", "Почта", "mail", "only active")}${button("write", "Написать", "square-pen", "red only")}${button("random", "Случайное", "shuffle", "only")}</div>` : ""}`;
}
function date(t, full = false) {
  const dt = new Date(t),
    today = new Date(),
    yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  const clock = dt.toLocaleTimeString("ru", {
    hour: "2-digit",
    minute: "2-digit",
  });
  const day =
    dt.toDateString() === today.toDateString()
      ? "Сегодня"
      : dt.toDateString() === yesterday.toDateString()
        ? "Вчера"
        : dt.toLocaleDateString("ru", {
            day: "numeric",
            month: "short",
            ...(today.getFullYear() !== dt.getFullYear()
              ? { year: "numeric" }
              : {}),
          });
  return full ? day + ", " + clock : day === "Сегодня" ? clock : day;
}
function list() {
  current = null;
  writing = null;
  const count = state.mail.filter((m) => m.unread).length;
  const links = Object.entries(tabs)
    .map(
      ([k, v]) =>
        `<button data-a="folder" data-id="${k}" class="${folder === k ? "selected " : ""}${k === "star" ? "mobile" : ""}">${k === "star" ? icon("star") : v}${k === "inbox" && count ? "<b>" + count + "</b>" : ""}</button>`,
    )
    .join("");
  frame(
    `<div class="headline"><h1>${folder === "star" ? "Избранное" : "Почта"}</h1>${button("copy", "@" + state.me.handle, "link", "address")}</div>
 <div class="tools"><div class="tabs">${links}</div><div class="actions">${button("search", "Поиск", "search", "only " + (search ? "active" : ""))}${folder === "inbox" ? button("filter", "Только непрочитанные", "sliders-horizontal", "only " + (filter ? "active" : "")) : ""}</div></div>
 ${search ? `<div class="search">${icon("search")}<input id="query" value="${esc(q)}" placeholder="Найти письмо" aria-label="Поиск писем">${button("search", "Закрыть", "x", "only")}</div>` : ""}
 <section id="rows"></section>`,
    true,
  );
  rows();
  if (search)
    $("#query").oninput = (e) => {
      q = e.target.value;
      rows();
    };
}
function rows() {
  const found = (
    folder === "drafts" ? state.drafts : state.mail.filter((m) => m[folder])
  ).filter(
    (m) =>
      (!filter || m.unread) &&
      [m.subject, m.body]
        .join(" ")
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  );
  $("#rows").innerHTML =
    found
      .map(
        (
          m,
        ) => `<article class="row ${m.unread ? "fresh" : ""}" data-key="${esc(m.id)}">
 <button class="open" data-a="${m.draft ? "edit" : "read"}" data-id="${esc(m.id)}">
 ${stamp(m.stamp)}<span class="summary"><strong>${esc(m.subject || "Без темы")}</strong><span>${m.mine ? "Вы: " : ""}${esc(m.body || "Пустой черновик")}</span></span><time>${date(m.time)}</time></button>
 ${m.draft ? button("discard", "Удалить", "trash", "only", m.id) : starButton(m)}</article>`,
      )
      .join("") ||
    `<div class="empty">${stamp(q ? 3 : 1)}<h2>${q ? "Ничего не найдено" : filter ? "Всё прочитано" : { inbox: "Пока нет писем", sent: "Ты ещё никому не писал", star: "Здесь будут избранные письма", drafts: "Нет черновиков" }[folder]}</h2>
 ${q || filter ? button("reset", "Сбросить фильтры") : folder === "inbox" ? "<p>Поделись ссылкой, чтобы получить первое письмо.</p>" + button("copy", "Скопировать ссылку", "link", "soft") : folder === "star" ? "<p>Нажми на звезду рядом с письмом.</p>" : button("write", "Написать", "square-pen", "soft")}</div>`;
}
const starButton = (m) =>
  button(
    "star",
    m.star ? "Убрать из избранного" : "В избранное",
    "star",
    "only star " + (m.star ? "marked" : ""),
    m.id,
  );
async function refresh() {
  const v = ++version;
  const data = await api("state");
  if (version === v) state = data;
}
async function home(f = folder) {
  q = "";
  filter = search = false;
  folder = f;
  await refresh();
  list();
  window.scrollTo(0, 0);
}
async function start() {
  try {
    await home("inbox");
    if (address && !demo && location.search) {
      history.replaceState({}, "", location.pathname);
      compose({ to: address });
      address = null;
    }
  } catch (e) {
    if (!app.innerHTML) auth();
    if (e.message !== "Войди в почту") tell(e.message);
  }
}
function modal(body) {
  dialog.innerHTML =
    `<div class="close">${button("close", "Закрыть", "x", "only")}</div>` +
    body;
  if (!dialog.open) dialog.showModal();
}
function profile() {
  modal(`<div class="profile">${avatar}<h2>@${state.me.handle}</h2><p>${esc(state.me.email)}</p>${button("copy", "Скопировать ссылку", "copy", "soft")}</div>
 <form id="settings"><h3>Настройки</h3>
 <label>Письма по адресу<input type="checkbox" name="direct" ${state.me.direct ? "checked" : ""}></label>
 <label>Случайные письма<input type="checkbox" name="random" ${state.me.random ? "checked" : ""}></label>
 <p>Эти настройки касаются новых писем. В начатых диалогах можно отвечать.</p>
 ${state.blocks.length ? `<details><summary>Заблокированные · ${state.blocks.length}</summary>${state.blocks.map((item, i) => button("unblock", "Разблокировать №" + (i + 1), "ban", "", item.id)).join("")}</details>` : ""}
 <button class="red">Сохранить</button></form>${button("logout", standalone ? "Сбросить демо" : demo ? "Выйти из демо" : "Выйти", "log-out", "exit")}`);
}
const back = () => button("back", tabs[folder], "arrow-left", "back");
async function read(id) {
  const m = state.mail.find((x) => x.id === id);
  const { letters } = await api("read", { id });
  current = id;
  m.unread = false;
  frame(`<div class="reading"><div class="room">${back()}<div class="actions">${starButton(m)}${button("more", "Действия", "ellipsis", "only")}${button("hide", "Скрыть", "trash", "only", id)}</div></div>
 <div class="title"><h1>${esc(m.subject)}</h1>${stamp(m.stamp)}</div>
 ${letters.map((item) => `<article class="letter"><div><b>${item.mine ? "Вы" : "Без подписи"}</b><time>${date(item.time, true)}</time></div><div class="text">${esc(item.body)}</div></article>`).join("")}
 <form id="reply"><textarea name="body" required maxlength="4000" placeholder="Написать ответ…" aria-label="Ответ"></textarea><div class="room"><small>${icon("lock-keyhole", 15)} Анонимно</small><button class="red">${icon("reply")} Ответить</button></div></form></div>`);
  window.scrollTo(0, 0);
}
function compose(d = {}) {
  current = null;
  writing = { draft: d.id || "", stamp: d.stamp ?? 0, random: !!d.random };
  frame(`<div class="reading"><div class="room">${back()}${button("save", "В черновики", "pen-line")}</div>
 <h1>${d.random ? "Случайное письмо" : "Новое письмо"}</h1>
 <form id="send">
 ${d.random ? "<p>Сервис выберет одного человека, который согласился получать письма от незнакомцев.</p>" : `<label>Кому<input name="to" maxlength="25" placeholder="@адрес" value="${esc(d.to)}" required></label>`}
 <label>Тема<input name="subject" maxlength="100" placeholder="Без темы" value="${esc(d.subject)}"></label>
 <textarea required name="body" maxlength="4000" placeholder="О чём думаешь?" aria-label="Текст письма">${esc(d.body)}</textarea>
 <div class="stamps">${stamps.map(([name], i) => `<button type="button" title="${name}" data-a="stamp" data-id="${i}" class="${i === writing.stamp ? "picked" : ""}">${stamp(i)}</button>`).join("")}</div>
 <div class="room"><small>${icon("lock-keyhole", 15)} ${demo ? "Демо · без доставки" : "Адрес скрыт"}</small><button class="red">${icon("send")} Отправить</button></div></form></div>`);
  window.scrollTo(0, 0);
}
const fields = (f) => Object.fromEntries(new FormData(f));
async function save() {
  await api("draft", { ...fields($("#send")), ...writing });
  await home("drafts");
  tell("Черновик сохранён");
}
async function act(a, id) {
  switch (a) {
    case "login":
    case "register":
      return auth(a === "register");
    case "demo":
      return modal(
        "<h2>Деморежим</h2><p>Здесь вымышленные письма. Изменения видны только тебе и сбрасываются при перезагрузке.</p>" +
          button(
            "logout",
            standalone ? "Начать заново" : "Ко входу",
            "refresh-cw",
            "soft",
          ),
      );
    case "logout":
      if (standalone) return location.reload();
      if (!demo) await api(a);
      location.href = "./";
      break;
    case "mail":
      return home("inbox");
    case "fav":
      return home("star");
    case "folder":
      return home(id);
    case "reset":
    case "back":
      return home();
    case "search":
      search = !search;
      q = "";
      list();
      $("#query")?.focus();
      break;
    case "filter":
      filter = !filter;
      list();
      break;
    case "read":
      return read(id);
    case "profile":
      return profile();
    case "close":
      return dialog.close();
    case "write":
    case "random":
      return compose({ random: a === "random" });
    case "edit":
      return compose(state.drafts.find((x) => x.id === id));
    case "stamp":
      writing.stamp = Number(id);
      document
        .querySelectorAll(".stamps button")
        .forEach((b, i) => b.classList.toggle("picked", i === writing.stamp));
      break;
    case "save":
      return save();
    case "more":
      return modal(
        `<h2>Диалог</h2><p>Блокировка остановит письма и ответы от этого аккаунта. Жалоба передаёт диалог на проверку.</p>${button("block", "Заблокировать", "ban", "", current)}${button("report", "Пожаловаться", "flag", "", current)}`,
      );
    case "report":
    case "block":
    case "unblock":
      await api(a, { id });
      await refresh();
      if (a === "unblock") return profile();
      dialog.close();
      tell(
        a === "block"
          ? "Отправитель заблокирован"
          : demo
            ? "Демо · жалоба не отправлена"
            : "Жалоба сохранена",
      );
      break;
    case "star":
      await api(a, { id });
      await refresh();
      if (current) {
        const m = state.mail.find((x) => x.id === id);
        $(".star").outerHTML = starButton(m);
      } else rows();
      break;
    case "discard":
      await api(a, { id });
      await refresh();
      rows();
      tell("Черновик удалён");
      break;
    case "hide":
    case "undo":
      await api("hide", { id, hidden: a === "hide" });
      await refresh();
      list();
      tell(
        a === "hide" ? "Диалог скрыт до нового письма" : "Диалог возвращён",
        a === "hide" ? id : "",
      );
      break;
    case "copy": {
      if (demo) return tell("Ссылка появится после регистрации");
      const link =
        location.origin + location.pathname + "?to=" + state.me.handle;
      try {
        await navigator.clipboard.writeText(link);
        if (dialog.open) dialog.close();
        tell("Ссылка скопирована");
      } catch {
        modal('<h2>Твоя ссылка</h2><input readonly value="' + esc(link) + '">');
        $("dialog input").select();
      }
      break;
    }
  }
}
async function submit(form) {
  const p = fields(form);
  switch (form.id) {
    case "login":
    case "register":
    case "claim": {
      const result = await api(form.id, p);
      if (result.confirm) {
        auth();
        modal(
          "<h2>Проверь почту</h2><p>Если адрес доступен для регистрации, на него придёт ссылка. Подтверди email и войди в свой ящик.</p>" +
            button("close", "Понятно", "", "soft"),
        );
        return;
      }
      return start();
    }
    case "settings":
      await api("settings", p);
      await refresh();
      dialog.close();
      tell("Настройки сохранены");
      break;
    case "send":
      if (!p.body.trim()) throw Error("Напиши письмо");
      await api("send", { ...p, ...writing });
      if (
        $(".picked").animate &&
        !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
      )
        await $(".picked").animate(
          [
            { transform: "translate(0)" },
            { transform: "translate(85px,-140px) rotate(16deg)", opacity: 0 },
          ],
          { duration: 320 },
        ).finished;
      await home("sent");
      tell(demo ? "Демо · письмо осталось здесь" : "Письмо отправлено");
      break;
    case "reply":
      await api("reply", { id: current, ...p });
      await refresh();
      await read(current);
      window.scrollTo(0, document.body.scrollHeight);
      break;
  }
}
async function run(fn) {
  if (busy) return;
  busy = true;
  try {
    await fn();
  } catch (e) {
    if (dialog.open) dialog.close();
    tell(e.message);
  } finally {
    busy = false;
  }
}
document.addEventListener("submit", (e) => {
  e.preventDefault();
  run(() => submit(e.target));
});
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-a]");
  if (!b) return;
  const { a, id } = b.dataset;
  if (
    writing &&
    ["profile", "mail", "fav", "random", "write", "back"].includes(a) &&
    Object.values(fields($("#send"))).some(Boolean)
  ) {
    modal(
      "<h2>Сохранить письмо?</h2>" +
        button("save", "В черновики", "pen-line", "soft") +
        button("leave", "Не сохранять", "trash"),
    );
    return;
  }
  if (a === "leave" || a === "save") dialog.close();
  run(() => (a === "leave" ? home() : act(a, id)));
});
dialog.addEventListener("click", (e) => {
  const r = dialog.getBoundingClientRect();
  if (
    e.target === dialog &&
    (e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom)
  )
    dialog.close();
});
let touch;
app.addEventListener(
  "touchstart",
  (e) => {
    const row = e.target.closest(".row");
    touch =
      row && folder !== "drafts"
        ? {
            x: e.touches[0].clientX,
            y: e.touches[0].clientY,
            id: row.dataset.key,
          }
        : null;
  },
  { passive: true },
);
app.addEventListener(
  "touchend",
  (e) => {
    if (!touch) return;
    const { x, y, id } = touch,
      t = e.changedTouches[0],
      dx = t.clientX - x;
    touch = null;
    if (Math.abs(dx) > 85 && Math.abs(t.clientY - y) < 35)
      run(() => act(dx > 0 ? "star" : "hide", id));
  },
  { passive: true },
);
setInterval(async () => {
  if (
    !state ||
    document.hidden ||
    current ||
    writing ||
    busy ||
    dialog.open ||
    demo
  )
    return;
  try {
    const prev = JSON.stringify(state.mail);
    const old = state.me.handle;
    await refresh();
    if (old !== state.me.handle) location.reload();
    else if (
      !busy &&
      !current &&
      !writing &&
      !search &&
      prev !== JSON.stringify(state.mail)
    )
      list();
  } catch {}
}, 20000);
start();
