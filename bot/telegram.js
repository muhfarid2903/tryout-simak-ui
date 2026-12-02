// Klien Telegram Bot API minimal — cukup fetch/FormData bawaan Node ≥18, tanpa dependency.
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

export class TelegramApi {
  constructor(token, { base = "https://api.telegram.org" } = {}) {
    this.url = `${base.replace(/\/$/, "")}/bot${token}/`;
  }
  async _post(method, init, signal) {
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(this.url + method, { method: "POST", ...init, signal });
      let data = {};
      try { data = await res.json(); } catch { /* abaikan */ }
      if (data.ok) return data.result;
      const retryAfter = data.parameters && data.parameters.retry_after;
      if (res.status === 429 && retryAfter && attempt < 2) { await sleep((retryAfter + 1) * 1000); continue; }
      const err = new Error(`${method}: ${data.description || "HTTP " + res.status}`);
      err.code = data.error_code || res.status;
      err.description = data.description || "";
      throw err;
    }
  }
  call(method, params = {}, { signal } = {}) {
    return this._post(method, { headers: { "Content-Type": "application/json" }, body: JSON.stringify(params) }, signal);
  }
  // Unggah berkas (mis. gambar soal berupa data URI) lewat multipart/form-data.
  upload(method, params, field, { buffer, filename, mime }) {
    const fd = new FormData();
    for (const [k, v] of Object.entries(params)) {
      if (v == null) continue;
      fd.append(k, typeof v === "object" ? JSON.stringify(v) : String(v));
    }
    fd.append(field, new Blob([buffer], { type: mime }), filename);
    return this._post(method, { body: fd });
  }
}

// Long polling getUpdates. onUpdate dipanggil per update (sebaiknya tidak memblokir lama).
// Mengembalikan fungsi stop().
export function startPolling(api, onUpdate, { log = console } = {}) {
  let stopped = false, offset = 0, ctrl = null;
  (async () => {
    // Pastikan tidak ada webhook aktif — keduanya tak bisa jalan bersamaan.
    try { await api.call("deleteWebhook", { drop_pending_updates: false }); } catch (e) { log.warn("⚠️  deleteWebhook:", e.message); }
    let warned409 = false;
    while (!stopped) {
      try {
        ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 45000);
        const updates = await api.call("getUpdates", { offset, timeout: 30, allowed_updates: ["message", "callback_query"] }, { signal: ctrl.signal })
          .finally(() => clearTimeout(timer));
        warned409 = false;
        for (const u of updates) {
          offset = u.update_id + 1;
          try { onUpdate(u); } catch (e) { log.error("❌ Bot update:", e); }
        }
      } catch (e) {
        if (stopped) break;
        if (e.code === 409) { // instance lain memakai token yang sama
          if (!warned409) log.warn("⚠️  Bot Telegram: token dipakai proses lain (409). Pastikan hanya satu instance yang berjalan.");
          warned409 = true;
          await sleep(10000);
        } else if (e.code === 401 || e.code === 404) {
          log.error("❌ Bot Telegram: token tidak valid — polling dihentikan.");
          return;
        } else {
          if (e.name !== "AbortError") log.warn("⏳ Bot Telegram getUpdates:", e.message);
          await sleep(3000);
        }
      }
    }
  })();
  return () => { stopped = true; if (ctrl) ctrl.abort(); };
}
