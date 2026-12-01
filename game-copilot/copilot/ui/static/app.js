// Game Copilot UI: one WebSocket to the local app, nothing leaves this computer.
(() => {
  const $ = (id) => document.getElementById(id);
  const chat = $("chat");
  let ws, status = {}, showThoughts = false;
  const local = { voice: load("voice", true) };

  function load(k, d) { try { const v = localStorage.getItem("gc." + k); return v === null ? d : JSON.parse(v); } catch { return d; } }
  function save(k, v) { try { localStorage.setItem("gc." + k, JSON.stringify(v)); } catch {} }

  function connect() {
    ws = new WebSocket(`ws://${location.host}/ws`);
    ws.onopen = () => sys("Connected.");
    ws.onclose = () => { $("sub").textContent = "disconnected - retrying..."; setTimeout(connect, 1500); };
    ws.onmessage = (e) => handle(JSON.parse(e.data));
  }
  const send = (o) => ws && ws.readyState === 1 && ws.send(JSON.stringify(o));

  function add(cls, text, via) {
    const near = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 60;
    const d = document.createElement("div");
    d.className = "msg " + cls;
    d.textContent = text;
    if (via) { const s = document.createElement("span"); s.className = "via"; s.textContent = via; d.appendChild(s); }
    chat.appendChild(d);
    while (chat.children.length > 300) chat.firstChild.remove();
    if (near) chat.scrollTop = chat.scrollHeight;
  }
  const sys = (t) => add("sys", t);

  function speak(text) {
    if (!local.voice || !("speechSynthesis" in window)) return;
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1.05;
    u.onstart = () => $("avatar").classList.add("speaking");
    u.onend = () => $("avatar").classList.remove("speaking");
    speechSynthesis.speak(u);
  }

  function handle(m) {
    switch (m.type) {
      case "status": status = m; renderStatus(); break;
      case "history": m.items.forEach(replay); break;
      case "say": add("ai", m.text); speak(m.text); break;
      case "user": add("you", m.text, m.via === "voice" ? "🎙" : ""); break;
      case "log": sys(m.text); break;
      case "thought": if (showThoughts) add("thought", "💭 " + m.text); break;
      case "thinking": $("avatar").classList.toggle("thinking", m.on); break;
      case "action": add("act" + (m.ok ? "" : " bad"), (m.ok ? "▶ " : "✖ ") + m.text); break;
      case "plan": {
        const p = $("plan"); p.textContent = "Plan: " + m.actions.join(" → ");
        p.classList.remove("hidden"); clearTimeout(p._t); p._t = setTimeout(() => p.classList.add("hidden"), 4000);
        break;
      }
      case "preview": $("screen").src = "data:image/jpeg;base64," + m.jpeg; break;
      case "camera": $("cam").src = "data:image/jpeg;base64," + m.jpeg; break;
      case "quests": renderQuest(m.items); break;
    }
  }
  function replay(m) {
    if (m.type === "say") add("ai", m.text);
    else if (m.type === "user") add("you", m.text, m.via === "voice" ? "🎙" : "");
    else if (m.type === "log") sys(m.text);
  }

  function renderStatus() {
    $("name").textContent = status.companion;
    $("sub").textContent = `${status.profile} · ${status.brain}` + (status.bridge ? ` · bridge ${status.bridge}` : "");
    document.querySelectorAll(".tg").forEach((b) => {
      const w = b.dataset.what;
      const on = w === "voice" ? local.voice : !!status[w];
      b.classList.toggle("on", on);
      b.classList.toggle("disabled", w === "console" && !status.console_available);
    });
    $("cam").classList.toggle("hidden", !status.camera);
    fillSelect($("profile"), status.profiles.map((p) => [p, p]), status.profile_id);
    fillSelect($("mode"), Object.entries(status.modes).map(([k]) => [k, k]), status.mode);
    $("mode").title = status.modes[status.mode] || "";
    const s = status.stats || {};
    $("info").textContent = `${s.thinks || 0} thoughts · ${s.last_latency || 0}s · input: ${status.input_backend}`;
  }
  function fillSelect(sel, items, value) {
    const key = JSON.stringify(items);
    if (sel._key !== key) {
      sel.innerHTML = "";
      items.forEach(([v, label]) => { const o = document.createElement("option"); o.value = v; o.textContent = label; sel.appendChild(o); });
      sel._key = key;
    }
    sel.value = value;
  }

  function renderQuest(items) {
    const q = [...items].reverse().find((x) => x.status === "active");
    const box = $("quest");
    box.innerHTML = "";
    if (!q) return;
    const card = document.createElement("div"); card.className = "card";
    const x = document.createElement("button"); x.className = "x"; x.textContent = "✕"; x.title = "Abandon quest";
    x.onclick = () => send({ type: "quest_abandon" });
    const h = document.createElement("h4"); h.textContent = "📜 " + q.title;
    const p = document.createElement("p"); p.textContent = q.story;
    const ul = document.createElement("ul");
    q.objectives.forEach((o) => { const li = document.createElement("li"); li.textContent = o.text; if (o.done) li.className = "done"; ul.appendChild(li); });
    card.append(x, h, p, ul); box.appendChild(card);
  }

  document.querySelectorAll(".tg").forEach((b) => b.addEventListener("click", () => {
    const w = b.dataset.what;
    if (b.classList.contains("disabled")) return;
    if (w === "voice") { local.voice = !local.voice; save("voice", local.voice); if (!local.voice) speechSynthesis.cancel(); renderStatus(); return; }
    if ((w === "control" || w === "console") && !status[w] &&
        !confirm(w === "control" ? "Let your co-player press keys and move the mouse? (F12 or STOP turns it off)"
                                 : "Let your co-player type console commands? Dangerous commands are always blocked.")) return;
    send({ type: "toggle", what: w, on: !status[w] });
  }));
  $("panic").onclick = () => { send({ type: "panic" }); speechSynthesis.cancel(); };
  $("profile").onchange = (e) => send({ type: "profile", name: e.target.value });
  $("mode").onchange = (e) => send({ type: "mode", mode: e.target.value });
  $("newquest").onclick = () => send({ type: "quest_request" });
  $("form").onsubmit = (e) => {
    e.preventDefault();
    const t = $("input").value.trim();
    if (!t) return;
    if (t === "/thoughts") { showThoughts = !showThoughts; sys("Show thoughts: " + showThoughts); }
    else send({ type: "chat", text: t });
    $("input").value = "";
  };
  if (window.matchMedia && matchMedia("(prefers-color-scheme: light)").matches) document.documentElement.dataset.theme = "light";
  connect();
})();
