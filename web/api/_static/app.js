/* Doppel — AI duplicate cleaner frontend */
"use strict";

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

const state = {
  scanId: null,
  job: null,
  groups: [],
  selected: new Map(),     // path -> true (marked for deletion)
  filter: "all",
  sort: "savings",
  pollTimer: null,
};

/* ---------------- utilities ---------------- */

function fmtBytes(n) {
  if (n == null) return "—";
  const u = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${n < 10 && i > 0 ? n.toFixed(1) : Math.round(n)} ${u[i]}`;
}

function fmtDate(ts) {
  if (!ts) return "";
  return new Date(ts * 1000).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

async function api(url, opts = {}) {
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...opts,
  });
  if (!res.ok) {
    let detail = res.statusText;
    try { detail = (await res.json()).detail || detail; } catch (_) { /* ignore */ }
    throw new Error(detail);
  }
  return res.json();
}

function toast(msg, kind = "") {
  const el = document.createElement("div");
  el.className = `toast ${kind}`;
  el.textContent = msg;
  $("#toasts").appendChild(el);
  setTimeout(() => el.remove(), 4600);
}

/* ---------------- scan flow ---------------- */

async function loadConfig() {
  try {
    const cfg = await api("/api/config");
    $("#root-path").value = cfg.default_root || cfg.home || "/";
    const box = $("#root-quick");
    if (box && Array.isArray(cfg.quick_roots) && cfg.quick_roots.length) {
      box.innerHTML = cfg.quick_roots.map((r) =>
        `<button type="button" class="chip quick" data-path="${esc(r.path)}">${esc(r.label)}</button>`
      ).join("");
      box.querySelectorAll(".quick").forEach((btn) => {
        btn.addEventListener("click", () => {
          $("#root-path").value = btn.dataset.path;
          box.querySelectorAll(".quick").forEach((b) => b.classList.remove("active"));
          btn.classList.add("active");
        });
      });
    }
    const hint = $("#root-hint");
    if (hint && cfg.platform === "android") {
      hint.textContent =
        "On Android, \u201c/sdcard\u201d is your phone's internal storage \u2014 camera photos, pictures, downloads and documents all live there. The buttons above scan a specific area.";
    }
  } catch (e) {
    toast(`Cannot reach server: ${e.message}`, "err");
  }
}

function thresholdLabel(v) {
  v = Number(v);
  if (v <= 3) return "strict";
  if (v <= 6) return "balanced";
  if (v <= 10) return "loose";
  return "very loose";
}

async function startScan() {
  const root = $("#root-path").value.trim();
  if (!root) { toast("Enter a root folder first", "err"); return; }
  const body = {
    root,
    include_hidden: $("#opt-hidden").checked,
    min_size: Number($("#opt-minsize").value),
    image_threshold: Number($("#opt-threshold").value),
    text_threshold: Math.max(1, Math.round(Number($("#opt-threshold").value) / 2)),
    visual_enabled: $("#opt-visual").checked,
    visual_threshold: Math.min(0.97, Math.max(0.70, 0.96 - Number($("#opt-threshold").value) * 0.013)),
    video_enabled: $("#opt-videos").checked,
    song_enabled: $("#opt-songs").checked,
    photo_clutter: $("#opt-clutter").checked,
    max_files: 200000,
  };
  try {
    $("#btn-scan").disabled = true;
    const { scan_id } = await api("/api/scan", { method: "POST", body: JSON.stringify(body) });
    state.scanId = scan_id;
    state.groups = [];
    state.selected.clear();
    $("#setup").classList.add("hidden");
    $("#results").classList.add("hidden");
    $("#empty").classList.add("hidden");
    $("#progress").classList.remove("hidden");
    $("#btn-newscan").classList.remove("hidden");
    poll();
    state.pollTimer = setInterval(poll, 800);
  } catch (e) {
    toast(e.message, "err");
  } finally {
    $("#btn-scan").disabled = false;
  }
}

async function poll() {
  if (!state.scanId) return;
  let job;
  try {
    job = await api(`/api/scan/${state.scanId}`);
  } catch (e) {
    clearInterval(state.pollTimer);
    toast(e.message, "err");
    return;
  }
  state.job = job;
  renderProgress(job);
  if (job.phase === "done" || job.phase === "error") {
    clearInterval(state.pollTimer);
    state.pollTimer = null;
    try {
      const data = await api(`/api/scan/${state.scanId}/groups`);
      state.groups = data.groups || [];
    } catch (e) {
      toast(e.message, "err");
      state.groups = [];
    }
    $("#progress").classList.add("hidden");
    initSelection();
    renderResults();
  }
}

function renderProgress(job) {
  const labels = {
    queued: "Preparing…",
    walking: "Walking the folder tree…",
    hashing: "Hashing files…",
    analyzing: "AI analysis (perceptual & text similarity)…",
    clustering: "Grouping duplicates…",
  };
  $("#phase-label").textContent = labels[job.phase] || job.phase;
  const c = job.counts;
  let pct = 5;
  if (job.phase === "walking") pct = Math.min(30, 5 + Math.log2(1 + c.files) * 3);
  else if (job.phase === "hashing") pct = 30 + (c.files ? (c.hashed / c.files) * 50 : 0);
  else if (job.phase === "analyzing")
    pct = c.to_analyze ? 80 + (c.analyzed / c.to_analyze) * 15 : 85;
  else if (job.phase === "clustering") pct = 95;
  $("#progress-bar").style.width = `${pct}%`;
  $("#progress-detail").textContent =
    `${c.files.toLocaleString()} files · ${fmtBytes(c.bytes)} · hashed ${c.hashed.toLocaleString()}` +
    (job.phase === "analyzing" && c.to_analyze
      ? ` · analysed ${c.analyzed.toLocaleString()} of ${c.to_analyze.toLocaleString()} photos/texts`
      : "") +
    (job.current ? ` · ${job.current}` : "");
}

/* ---------------- selection ---------------- */

function initSelection() {
  state.selected.clear();
  for (const g of state.groups) {
    if (g.preselect === false) continue;   // visual look-alikes: manual review
    for (const f of g.files) {
      if (f.path !== g.recommended) state.selected.set(f.path, true);
    }
  }
}

function toggleFile(path, group) {
  if (state.selected.get(path)) {
    state.selected.delete(path);
    return true;
  }
  const members = group.files.map((f) => f.path);
  const kept = members.filter((p) => !state.selected.get(p));
  if (kept.length <= 1) {
    toast("At least one copy must be kept in each group", "err");
    return false;
  }
  state.selected.set(path, true);
  return true;
}

/* ---------------- rendering ---------------- */

function visibleGroups() {
  let gs = state.groups.slice();
  const q = (($("#search-box") && $("#search-box").value) || "").trim().toLowerCase();
  if (q) {
    gs = gs.filter((g) => g.files.some((f) => f.path.toLowerCase().includes(q)));
  }
  if (state.filter !== "all") {
    gs = gs.filter((g) => g.files.every((f) => f.kind === state.filter) ||
      (g.files.some((f) => f.kind === state.filter) && g.kind !== "exact"));
  }
  if (state.sort === "count") gs.sort((a, b) => b.files.length - a.files.length || b.reclaimable - a.reclaimable);
  else gs.sort((a, b) => b.reclaimable - a.reclaimable || b.files.length - a.files.length);
  return gs;
}

function renderResults() {
  const gs = visibleGroups();
  const dupFiles = state.groups.reduce((s, g) => s + g.files.length - 1, 0);
  const reclaim = state.groups.reduce((s, g) => s + g.reclaimable, 0);

  $("#stats").innerHTML = `
    <div class="stat hero"><div class="v">${fmtBytes(reclaim)}</div><div class="k">recoverable space</div></div>
    <div class="stat"><div class="v">${state.groups.length}</div><div class="k">duplicate groups</div></div>
    <div class="stat"><div class="v">${dupFiles}</div><div class="k">duplicate copies</div></div>`;

  const container = $("#groups");
  if (!state.groups.length) {
    $("#results").classList.add("hidden");
    $("#empty").classList.remove("hidden");
    return;
  }
  $("#results").classList.remove("hidden");
  $("#empty").classList.add("hidden");

  container.innerHTML = gs.map((g) => groupHTML(g)).join("");
  bindGroupEvents();
  updateDeleteButton();

  const errs = (state.job && state.job.errors) || [];
  const errBox = $("#scan-errors");
  if (errs.length) {
    errBox.classList.remove("hidden");
    errBox.textContent = `Some files were skipped: ${errs.slice(0, 3).join(" · ")}${errs.length > 3 ? ` (+${errs.length - 3} more)` : ""}`;
  } else {
    errBox.classList.add("hidden");
  }
}

function groupHTML(g) {
  const files = g.files.map((f) => fileHTML(g, f)).join("");
  const note = g.kind === "visual"
    ? `<span class="g-meta">similar picture — NOT necessarily a copy — review carefully</span>`
    : "";
  return `
    <article class="group" data-gid="${esc(g.id)}">
      <div class="g-head">
        <span class="badge ${esc(g.kind)}">${esc(g.label)}</span>
        <span class="g-meta">${g.files.length} copies · ${fmtBytes(g.total_size)} total</span>
        ${note}
        <span class="g-save">free ${fmtBytes(g.reclaimable)}</span>
      </div>
      <div class="g-files">${files}</div>
    </article>`;
}

function fileHTML(g, f) {
  const doomed = !!state.selected.get(f.path);
  const isRec = f.path === g.recommended;
  const thumb = f.kind === "image"
    ? `<img loading="lazy" src="/api/thumb?scan_id=${encodeURIComponent(state.scanId)}&p=${encodeURIComponent(f.path)}" alt="">`
    : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/></svg>`;
  const dims = f.dims ? ` · ${f.dims[0]}×${f.dims[1]}` : "";
  return `
    <div class="file ${doomed ? "doomed" : ""}" data-path="${esc(f.path)}" data-gid="${esc(g.id)}">
      <div class="thumb">${thumb}</div>
      <div class="f-info">
        <div class="f-name" title="${esc(f.path)}">${esc(f.rel)} ${isRec ? '<span class="star" title="Suggested to keep">★</span>' : ""}</div>
        <div class="f-meta">${fmtBytes(f.size)}${dims} · ${fmtDate(f.mtime)}</div>
      </div>
      <button class="keep-toggle ${doomed ? "del" : "keep"}">${doomed ? "DELETE" : "KEEP"}</button>
    </div>`;
}

function bindGroupEvents() {
  $$(".keep-toggle").forEach((btn) => {
    btn.addEventListener("click", () => {
      const row = btn.closest(".file");
      const path = row.dataset.path;
      const group = state.groups.find((g) => g.id === row.dataset.gid);
      if (!group) return;
      if (toggleFile(path, group)) {
        const doomed = !!state.selected.get(path);
        row.classList.toggle("doomed", doomed);
        btn.classList.toggle("del", doomed);
        btn.classList.toggle("keep", !doomed);
        btn.textContent = doomed ? "DELETE" : "KEEP";
        updateDeleteButton();
      }
    });
  });
}

function updateDeleteButton() {
  const n = state.selected.size;
  const bytes = state.groups
    .flatMap((g) => g.files)
    .filter((f) => state.selected.get(f.path))
    .reduce((s, f) => s + f.size, 0);
  const btn = $("#btn-delete");
  btn.textContent = `Delete selected (${n}) · ${fmtBytes(bytes)}`;
  btn.disabled = n === 0;
}

/* ---------------- deletion ---------------- */

function askDelete() {
  const n = state.selected.size;
  if (!n) return;
  if (loadUISettings().confirmDelete === false) {
    doDelete("trash");
    return;
  }
  const bytes = state.groups
    .flatMap((g) => g.files)
    .filter((f) => state.selected.get(f.path))
    .reduce((s, f) => s + f.size, 0);
  $("#confirm-title").textContent = `Delete ${n} file${n > 1 ? "s" : ""}?`;
  $("#confirm-body").textContent =
    `${fmtBytes(bytes)} will be removed from disk. Prefer the safe option: files go to a recoverable trash first.`;
  $("#confirm-ok").classList.add("hidden");
  $("#confirm-danger").classList.remove("hidden");
  $("#confirm-danger").textContent = "Delete permanently";
  const dlg = $("#dlg-confirm");

  const safe = document.createElement("button");
  safe.className = "btn primary";
  safe.type = "button";
  safe.textContent = "Move to trash";
  safe.addEventListener("click", () => { dlg.close(); doDelete("trash"); }, { once: true });

  const foot = dlg.querySelector(".dlg-foot");
  foot.querySelectorAll(".dynamic").forEach((el) => el.remove());
  safe.classList.add("dynamic");
  foot.insertBefore(safe, $("#confirm-danger"));

  const dangerBtn = $("#confirm-danger");
  const newDanger = dangerBtn.cloneNode(true);
  dangerBtn.replaceWith(newDanger);
  newDanger.addEventListener("click", () => { dlg.close(); doDelete("permanent"); }, { once: true });

  dlg.showModal();
}

async function doDelete(mode) {
  const paths = [...state.selected.keys()];
  try {
    const res = await api("/api/delete", {
      method: "POST",
      body: JSON.stringify({ scan_id: state.scanId, paths, mode }),
    });
    const done = new Set(res.deleted.map((d) => d.path));
    for (const r of res.rejected) toast(`Skipped ${r.path.split("/").pop()}: ${r.reason}`, "err");
    // drop deleted files from the local view
    state.groups = state.groups
      .map((g) => ({ ...g, files: g.files.filter((f) => !done.has(f.path)) }))
      .filter((g) => g.files.length >= 2);
    for (const p of done) state.selected.delete(p);
    renderResults();
    toast(
      `${res.deleted_count} file${res.deleted_count === 1 ? "" : "s"} ${mode === "trash" ? "moved to trash" : "permanently deleted"} · ${fmtBytes(res.freed)} freed`,
      "ok"
    );
    showSummary(res.deleted_count, res.freed, mode);
  } catch (e) {
    toast(e.message, "err");
  }
}

/* ---------------- trash ---------------- */

async function openTrash() {
  if (!state.scanId) {
    toast("Run a scan first — the trash is per scan", "");
    return;
  }
  const dlg = $("#dlg-trash");
  const list = $("#trash-list");
  list.innerHTML = `<p class="list-empty">Loading…</p>`;
  dlg.showModal();
  try {
    const data = await api(`/api/scan/${state.scanId}/trash`);
    const entries = data.entries || [];
    $("#trash-badge").textContent = entries.length;
    $("#trash-badge").classList.toggle("hidden", entries.length === 0);
    if (!entries.length) {
      list.innerHTML = `<p class="list-empty">Trash is empty.</p>`;
      return;
    }
    list.innerHTML = entries.map((e, i) => `
      <div class="trash-row" data-trash="${esc(e.trash)}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/></svg>
        <div class="t-info">
          <div class="t-orig mono" title="${esc(e.orig)}">${esc(e.rel || e.orig)}</div>
          <div class="t-meta">${fmtBytes(e.size)} · deleted ${fmtDate(e.ts)}</div>
        </div>
        <button class="btn ghost restore-one">Restore</button>
      </div>`).join("");
    list.querySelectorAll(".restore-one").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const row = btn.closest(".trash-row");
        try {
          await api("/api/trash/restore", {
            method: "POST",
            body: JSON.stringify({ scan_id: state.scanId, items: [row.dataset.trash] }),
          });
          row.remove();
          toast("File restored", "ok");
          updateTrashBadge();
        } catch (e) { toast(e.message, "err"); }
      });
    });
  } catch (e) {
    list.innerHTML = `<p class="list-empty">${esc(e.message)}</p>`;
  }
}

function updateTrashBadge() {
  const rows = $$("#trash-list .trash-row").length;
  $("#trash-badge").textContent = rows;
  $("#trash-badge").classList.toggle("hidden", rows === 0);
}

async function restoreAll() {
  try {
    const res = await api("/api/trash/restore", {
      method: "POST",
      body: JSON.stringify({ scan_id: state.scanId, items: [] }),
    });
    toast(`${res.restored.length} file${res.restored.length === 1 ? "" : "s"} restored`, "ok");
    $("#trash-list").innerHTML = `<p class="list-empty">Trash is empty.</p>`;
    updateTrashBadge();
  } catch (e) { toast(e.message, "err"); }
}

function askEmptyTrash() {
  const rows = $$("#trash-list .trash-row").length;
  if (!rows) return;
  $("#confirm-title").textContent = "Empty trash permanently?";
  $("#confirm-body").textContent = `${rows} file${rows > 1 ? "s" : ""} will be erased from disk. This cannot be undone.`;
  $("#confirm-ok").classList.remove("hidden");
  $("#confirm-ok").textContent = "Empty trash";
  $("#confirm-ok").classList.add("danger");
  $("#confirm-danger").classList.add("hidden");
  const dlg = $("#dlg-confirm");
  const ok = $("#confirm-ok");
  const fresh = ok.cloneNode(true);
  ok.replaceWith(fresh);
  fresh.addEventListener("click", async () => {
    dlg.close();
    try {
      const res = await api("/api/trash/empty", {
        method: "POST",
        body: JSON.stringify({ scan_id: state.scanId, items: [] }),
      });
      toast(`Trash emptied · ${fmtBytes(res.freed)} freed permanently`, "ok");
      $("#trash-list").innerHTML = `<p class="list-empty">Trash is empty.</p>`;
      updateTrashBadge();
    } catch (e) { toast(e.message, "err"); }
  }, { once: true });
  dlg.showModal();
}

/* ---------------- browse dialog ---------------- */

const browse = { path: "/" };

async function openBrowse() {
  browse.path = $("#root-path").value.trim() || "/";
  await renderBrowse();
  $("#dlg-browse").showModal();
}

async function renderBrowse() {
  const list = $("#browse-list");
  list.innerHTML = `<p class="list-empty">Loading…</p>`;
  let data;
  try {
    data = await api(`/api/browse?path=${encodeURIComponent(browse.path)}`);
  } catch (e) {
    list.innerHTML = `<p class="list-empty">${esc(e.message)}</p>`;
    return;
  }
  browse.path = data.path;
  renderCrumbs(data.path);
  $("#browse-up").disabled = !data.parent;
  const dirs = data.entries.filter((e) => e.is_dir);
  if (!dirs.length) {
    list.innerHTML = `<p class="list-empty">No subfolders here.</p>`;
    return;
  }
  list.innerHTML = dirs.map((e) => `
    <button type="button" class="browse-row" data-name="${esc(e.name)}">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>
      <span class="name">${esc(e.name)}</span>
    </button>`).join("");
  list.querySelectorAll(".browse-row").forEach((row) => {
    row.addEventListener("dblclick", () => {
      browse.path = browse.path.replace(/\/$/, "") + "/" + row.dataset.name;
      renderBrowse();
    });
    row.addEventListener("click", () => {
      list.querySelectorAll(".browse-row").forEach((r) => r.style.borderColor = "transparent");
      row.style.borderColor = "var(--accent)";
      browse.pick = browse.path.replace(/\/$/, "") + "/" + row.dataset.name;
    });
    row.addEventListener("dblclick", () => { browse.pick = null; });
  });
}

function renderCrumbs(path) {
  const parts = path.split("/").filter(Boolean);
  const crumbs = [`<button type="button" data-path="/">/</button>`];
  let acc = "";
  for (const part of parts) {
    acc += "/" + part;
    crumbs.push(`<span>›</span><button type="button" data-path="${esc(acc)}">${esc(part)}</button>`);
  }
  const box = $("#browse-crumbs");
  box.innerHTML = crumbs.join("");
  box.querySelectorAll("button").forEach((b) => {
    b.addEventListener("click", () => { browse.path = b.dataset.path; browse.pick = null; renderBrowse(); });
  });
}

/* ---------------- wiring ---------------- */

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/static/sw.js").catch(() => {});
}

document.addEventListener("DOMContentLoaded", () => {
  loadConfig();

  $("#opt-threshold").addEventListener("input", (e) => {
    $("#threshold-label").textContent = thresholdLabel(e.target.value);
  });

  $("#btn-scan").addEventListener("click", startScan);
  $("#root-path").addEventListener("keydown", (e) => {
    if (e.key === "Enter") startScan();
  });
  $("#btn-newscan").addEventListener("click", () => {
    clearInterval(state.pollTimer);
    state.scanId = null;
    $("#results").classList.add("hidden");
    $("#empty").classList.add("hidden");
    $("#progress").classList.add("hidden");
    $("#settings").classList.add("hidden");
    $("#setup").classList.remove("hidden");
    $("#btn-newscan").classList.add("hidden");
  });

  $("#btn-delete").addEventListener("click", askDelete);
  $("#btn-trash").addEventListener("click", openTrash);
  $("#trash-restore-all").addEventListener("click", restoreAll);
  $("#trash-empty").addEventListener("click", askEmptyTrash);

  $("#btn-browse").addEventListener("click", openBrowse);
  $("#browse-up").addEventListener("click", () => {
    if (browse.path !== "/") {
      browse.path = browse.path.replace(/\/$/, "").replace(/\/[^/]*$/, "") || "/";
      browse.pick = null;
      renderBrowse();
    }
  });
  $("#browse-choose").addEventListener("click", () => {
    const chosen = browse.pick || browse.path;
    $("#root-path").value = chosen;
    $("#dlg-browse").close();
  });

  $$("#filters .chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      $$("#filters .chip").forEach((c) => c.classList.remove("active"));
      chip.classList.add("active");
      state.filter = chip.dataset.filter;
      renderResults();
    });
  });
  $("#sort").addEventListener("change", (e) => {
    state.sort = e.target.value;
    renderResults();
  });

  initExtras();
});

/* ================= extras: preview, search, safe clean, tools, settings ================= */

let previewFiles = [];
let previewIdx = 0;
let toolTab = "big";
let toolItems = [];
let toolSel = new Set();
let exclusions = [];

function mediaURL(path, root) {
  return `/api/media?root=${encodeURIComponent(root)}&p=${encodeURIComponent(path)}`;
}

/* ---- theme & text size ---- */
function applyTheme(t) {
  const dark = t === "dark" ||
    (t === "system" && !window.matchMedia("(prefers-color-scheme: light)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  localStorage.setItem("doppel-theme", t);
  const b = $("#btn-theme");
  if (b) b.textContent = dark ? "\u2600" : "\u263E";
}
function applyTextSize(i) {
  const steps = [13, 15, 17, 20];
  i = Math.max(0, Math.min(steps.length - 1, i));
  document.documentElement.style.fontSize = steps[i] + "px";
  localStorage.setItem("doppel-textsize", String(i));
}

/* ---- full-screen preview ---- */
function openPreview(files, idx) {
  previewFiles = files;
  previewIdx = idx;
  renderPreview();
  const dlg = $("#dlg-preview");
  if (!dlg.open) dlg.showModal();
}
function renderPreview() {
  const f = previewFiles[previewIdx];
  if (!f) return;
  $("#preview-title").textContent = f.rel || f.path;
  const root = (state.job && state.job.root) || "";
  const url = mediaURL(f.path, root || "/");
  const ext = (f.ext || "").toLowerCase();
  const body = $("#preview-body");
  if ([".jpg", ".jpeg", ".png", ".gif", ".bmp", ".webp", ".tif", ".tiff"].includes(ext)) {
    body.innerHTML = `<img src="${url}" alt="">`;
  } else if ([".mp4", ".m4v", ".mov", ".3gp", ".mkv", ".webm", ".avi"].includes(ext)) {
    body.innerHTML = `<video controls preload="metadata" src="${url}"></video>`;
  } else if ([".mp3", ".flac", ".wav", ".m4a", ".aac", ".ogg", ".opus"].includes(ext)) {
    body.innerHTML = `<audio controls src="${url}"></audio>`;
  } else {
    body.innerHTML = `<pre class="preview-text">Loading…</pre>`;
    fetch(url).then((r) => r.text()).then((t) => {
      body.innerHTML = `<pre class="preview-text">${esc(t.slice(0, 40000))}</pre>`;
    }).catch(() => {
      body.innerHTML = `<p class="hint">Cannot preview this file.</p>`;
    });
  }
}

/* ---- safe clean ---- */
function safeClean() {
  state.selected.clear();
  let n = 0;
  for (const g of state.groups) {
    if (g.kind !== "exact") continue;
    for (const f of g.files) {
      if (f.path !== g.recommended) {
        state.selected.set(f.path, true);
        n++;
      }
    }
  }
  if (!n) {
    toast("No 100%-identical duplicates to clean in this scan", "err");
    return;
  }
  renderResults();
  askDelete();
}

/* ---- cleaning summary ---- */
function showSummary(count, freed, mode) {
  const hist = JSON.parse(localStorage.getItem("doppel-history") || "[]");
  hist.unshift({ t: Date.now(), count, freed, mode });
  localStorage.setItem("doppel-history", JSON.stringify(hist.slice(0, 10)));
  const total = hist.reduce((s, h) => s + (h.freed || 0), 0);
  $("#summary-body").innerHTML = `
    <p><b>${count}</b> file${count === 1 ? "" : "s"} ${mode === "trash" ? "moved to the recoverable trash" : "permanently deleted"}.</p>
    <p>Space freed this round: <b>${fmtBytes(freed)}</b>.</p>
    <p>Space freed in the last ${hist.length} cleanups: <b>${fmtBytes(total)}</b>.</p>
    ${mode === "trash" ? "<p>Everything is restorable from the Trash.</p>" : ""}`;
  const dlg = $("#dlg-summary");
  if (!dlg.open) dlg.showModal();
}

/* ---- tools ---- */
function toolRow(item, checked) {
  return `<label class="browse-row tool-row">
    <input type="checkbox" data-path="${esc(item.path)}" ${checked ? "checked" : ""}>
    <span class="name" title="${esc(item.path)}">${esc(item.path)}</span>
    <span class="tool-size">${fmtBytes(item.size || 0)}</span>
  </label>`;
}
async function renderTool() {
  const body = $("#tool-body");
  body.innerHTML = `<p class="hint">Loading…</p>`;
  toolSel.clear();
  const root = encodeURIComponent($("#root-path").value.trim() || "/");
  try {
    if (toolTab === "big") {
      const d = await api(`/api/tools/biggest?path=${root}&limit=100`);
      toolItems = d.items;
      body.innerHTML = d.items.map((i) => toolRow(i, false)).join("") || "<p class='hint'>Nothing found.</p>";
    } else if (toolTab === "sizes") {
      const d = await api(`/api/tools/sizes?path=${root}`);
      const max = d.items.length ? d.items[0].size : 1;
      body.innerHTML = d.items.map((i) => `
        <div class="size-row">
          <div class="size-bar" style="width:${Math.max(2, Math.round((i.size / max) * 100))}%"></div>
          <span class="name">${esc(i.folder)}</span><span class="tool-size">${fmtBytes(i.size)}</span>
        </div>`).join("") || "<p class='hint'>Nothing found.</p>";
    } else if (toolTab === "old") {
      const d = await api(`/api/tools/old?path=${root}&days=180`);
      toolItems = d.items;
      body.innerHTML = d.items.map((i) => toolRow(i, false)).join("") || "<p class='hint'>No files older than 6 months.</p>";
    } else if (toolTab === "junk") {
      const d = await api(`/api/tools/junk?path=${root}`);
      let html = "";
      const sec = (title, rows, isDir) => {
        if (!rows.length) return "";
        return `<h4>${title}</h4>` + rows.map((p) => toolRow(isDir ? { path: p, size: 0 } : p, false)).join("");
      };
      html += sec("Empty folders", d.empty_folders, true);
      html += sec("Zero-byte files", d.zero_byte);
      html += sec("Partial downloads (check first — may be active!)", d.partial_downloads);
      html += sec("Litter (Thumbs.db, .DS_Store…)", d.litter);
      toolItems = [...d.empty_folders.map((p) => ({ path: p, size: 0 })), ...d.zero_byte, ...d.partial_downloads, ...d.litter];
      body.innerHTML = html || "<p class='hint'>No junk found. Nice!</p>";
    } else if (toolTab === "recent") {
      const d = await api(`/api/tools/recent?path=${root}&days=7`);
      toolItems = d.items;
      body.innerHTML = d.items.map((i) => `
        <div class="tool-row">
          ${toolRow(i, false)}
          <p class="hint tool-dupe">already exists at: ${esc(i.existing)}</p>
        </div>`).join("") || "<p class='hint'>No recent duplicates found. Checked the last 7 days.</p>";
    }
    body.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
      cb.addEventListener("change", () => {
        if (cb.checked) toolSel.add(cb.dataset.path);
        else toolSel.delete(cb.dataset.path);
      });
    });
  } catch (e) {
    body.innerHTML = `<p class="hint">Error: ${esc(e.message)}</p>`;
  }
}
async function toolDelete() {
  if (!toolSel.size) { toast("Select files first", "err"); return; }
  const root = $("#root-path").value.trim() || "/";
  const files = [];
  const dirs = [];
  for (const p of toolSel) {
    if (toolTab === "junk" && toolItems.some((i) => i.path === p && i.size === 0)) dirs.push(p);
    else files.push(p);
  }
  try {
    let freed = 0, count = 0;
    if (files.length) {
      const res = await api("/api/tools/delete", {
        method: "POST",
        body: JSON.stringify({ root, paths: files, mode: "trash" }),
      });
      for (const r of res.rejected) toast(`Skipped: ${r.reason}`, "err");
      freed += res.freed;
      count += res.deleted_count;
    }
    if (dirs.length) {
      const res = await api("/api/tools/rmdir", {
        method: "POST",
        body: JSON.stringify({ root, paths: dirs }),
      });
      for (const r of res.rejected) toast(`Skipped: ${r.reason}`, "err");
      count += res.removed_count;
    }
    toast(`Done: ${count} item(s) cleaned · ${fmtBytes(freed)} freed`, "ok");
    showSummary(count, freed, "trash");
    renderTool();
  } catch (e) {
    toast(e.message, "err");
  }
}

/* ---- settings screen ---- */
const UIS_DEFAULTS = {
  visual: false, videos: true, songs: true, clutter: false,
  sensitivity: 6, confirmDelete: true,
};
let settingsReturn = "setup";

function loadUISettings() {
  try {
    return { ...UIS_DEFAULTS, ...JSON.parse(localStorage.getItem("doppel-uisettings") || "{}") };
  } catch (e) {
    return { ...UIS_DEFAULTS };
  }
}
function saveUISettings(patch) {
  const s = { ...loadUISettings(), ...patch };
  localStorage.setItem("doppel-uisettings", JSON.stringify(s));
  return s;
}

function applyScanDefaults() {
  const s = loadUISettings();
  $("#opt-visual").checked = s.visual;
  $("#opt-videos").checked = s.videos;
  $("#opt-songs").checked = s.songs;
  $("#opt-clutter").checked = s.clutter;
  $("#opt-threshold").value = String(s.sensitivity);
  $("#threshold-label").textContent = thresholdLabel(s.sensitivity);
}

function renderExclusions() {
  $("#exclusion-list").innerHTML = exclusions.map((p) => `
    <span class="chip">${esc(p)} <button type="button" class="chip-x" data-path="${esc(p)}">&times;</button></span>
  `).join("") || "<span class='hint'>No exclusions yet.</span>";
  $("#exclusion-list").querySelectorAll(".chip-x").forEach((b) => {
    b.addEventListener("click", async () => {
      exclusions = exclusions.filter((p) => p !== b.dataset.path);
      renderExclusions();
      await postState();
    });
  });
}

async function postState() {
  await api("/api/state", {
    method: "POST",
    body: JSON.stringify({ exclusions, trash_auto_days: Number($("#trash-days").value) }),
  });
}

function segSet(id, val) {
  document.querySelectorAll(`#${id} button`).forEach((b) => {
    b.classList.toggle("active", b.dataset.val === String(val));
  });
}

async function showSettings() {
  settingsReturn = (!$("#results").classList.contains("hidden")) ? "results"
    : (!$("#empty").classList.contains("hidden")) ? "empty" : "setup";
  ["#setup", "#progress", "#results", "#empty"].forEach((id) => $(id).classList.add("hidden"));
  $("#settings").classList.remove("hidden");

  const s = loadUISettings();
  segSet("set-theme", localStorage.getItem("doppel-theme") || "system");
  segSet("set-textsize", localStorage.getItem("doppel-textsize") || "1");
  $("#set-sensitivity").value = String(s.sensitivity);
  $("#set-visual").checked = s.visual;
  $("#set-videos").checked = s.videos;
  $("#set-songs").checked = s.songs;
  $("#set-clutter").checked = s.clutter;
  $("#set-confirm").checked = s.confirmDelete !== false;

  const note = $("#reminder-note");
  if (window.DoppelAndroid) {
    note.textContent = "A monthly notification reminding you to check for duplicates.";
    $("#reminder-toggle").disabled = false;
  } else {
    note.textContent = "Only available in the Android app (not in browser/Termux mode).";
    $("#reminder-toggle").disabled = true;
  }

  try {
    const st = await api("/api/state");
    exclusions = st.exclusions || [];
    $("#trash-days").value = String(st.trash_auto_days || 0);
  } catch (e) { /* keep defaults */ }
  renderExclusions();

  try {
    const cfg = await api("/api/config");
    $("#settings-version").textContent = "v" + cfg.version;
    $("#about-version").textContent = "version " + cfg.version + " · everything runs on this phone";
  } catch (e) { /* ignore */ }
}

function hideSettings() {
  $("#settings").classList.add("hidden");
  if (settingsReturn === "results") $("#results").classList.remove("hidden");
  else if (settingsReturn === "empty") $("#empty").classList.remove("hidden");
  else $("#setup").classList.remove("hidden");
}

function initSettingsScreen() {
  $("#settings-back").addEventListener("click", hideSettings);

  $("#set-theme").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    localStorage.setItem("doppel-theme", b.dataset.val);
    applyTheme(b.dataset.val);
    segSet("set-theme", b.dataset.val);
  });
  $("#set-textsize").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    applyTextSize(Number(b.dataset.val));
    segSet("set-textsize", b.dataset.val);
  });

  $("#set-sensitivity").addEventListener("change", (e) => {
    saveUISettings({ sensitivity: Number(e.target.value) });
    applyScanDefaults();
    toast("Scan defaults saved", "ok");
  });
  [["#set-visual", "visual"], ["#set-videos", "videos"], ["#set-songs", "songs"],
   ["#set-clutter", "clutter"]].forEach(([id, key]) => {
    $(id).addEventListener("change", (e) => {
      saveUISettings({ [key]: e.target.checked });
      applyScanDefaults();
    });
  });
  $("#set-confirm").addEventListener("change", (e) => {
    saveUISettings({ confirmDelete: e.target.checked });
  });

  $("#trash-days").addEventListener("change", async () => {
    await postState();
    toast("Saved", "ok");
  });

  $("#reminder-toggle").addEventListener("change", (e) => {
    if (window.DoppelAndroid && window.DoppelAndroid.setReminder) {
      window.DoppelAndroid.setReminder(e.target.checked ? "1" : "0");
      toast("Reminder setting saved", "ok");
    }
  });

  $("#exclusion-add").addEventListener("click", async () => {
    const v = $("#exclusion-input").value.trim();
    if (v && !exclusions.includes(v)) {
      exclusions.push(v);
      $("#exclusion-input").value = "";
      renderExclusions();
      await postState();
      toast("Folder added to never-touch list", "ok");
    }
  });

  $("#set-reset").addEventListener("click", () => {
    localStorage.removeItem("doppel-uisettings");
    localStorage.removeItem("doppel-theme");
    localStorage.removeItem("doppel-textsize");
    applyTheme("system");
    applyTextSize(1);
    applyScanDefaults();
    showSettings();
    toast("Settings reset to defaults", "ok");
  });
}

/* ---- wiring ---- */
function initExtras() {
  applyTheme(localStorage.getItem("doppel-theme") || "system");
  applyTextSize(Number(localStorage.getItem("doppel-textsize") || "1"));
  applyScanDefaults();

  window.matchMedia("(prefers-color-scheme: light)").addEventListener?.("change", () => {
    if ((localStorage.getItem("doppel-theme") || "system") === "system") applyTheme("system");
  });

  $("#btn-theme").addEventListener("click", () => {
    const order = ["dark", "light", "system"];
    const cur = localStorage.getItem("doppel-theme") || "system";
    const next = order[(order.indexOf(cur) + 1) % order.length];
    applyTheme(next);
    toast("Theme: " + next, "ok");
  });
  $("#btn-textsize").addEventListener("click", () => {
    const cur = Number(localStorage.getItem("doppel-textsize") || "1");
    applyTextSize((cur + 1) % 4);
  });

  $("#search-box").addEventListener("input", renderResults);
  $("#btn-safeclean").addEventListener("click", safeClean);

  $("#groups").addEventListener("click", (e) => {
    const row = e.target.closest(".file .thumb");
    if (!row) return;
    const fileEl = row.closest(".file");
    const g = state.groups.find((x) => x.id === fileEl.dataset.gid);
    if (!g) return;
    const idx = g.files.findIndex((f) => f.path === fileEl.dataset.path);
    if (idx >= 0) openPreview(g.files, idx);
  });
  $("#preview-prev").addEventListener("click", () => {
    if (previewIdx > 0) { previewIdx--; renderPreview(); }
  });
  $("#preview-next").addEventListener("click", () => {
    if (previewIdx < previewFiles.length - 1) { previewIdx++; renderPreview(); }
  });

  $("#btn-tools").addEventListener("click", () => {
    const dlg = $("#dlg-tools");
    if (!dlg.open) dlg.showModal();
    renderTool();
  });
  $$("#tool-tabs .chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      $$("#tool-tabs .chip").forEach((c) => c.classList.remove("active"));
      chip.classList.add("active");
      toolTab = chip.dataset.tab;
      renderTool();
    });
  });
  $("#tool-delete").addEventListener("click", toolDelete);

  $("#btn-settings").addEventListener("click", showSettings);
  initSettingsScreen();
}
