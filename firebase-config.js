// ============================================================================
// MODUL FIREBASE CLOUD FIRESTORE TAHAN BANTING - UPTD PUSKESMAS SAMPANAHAN
// ============================================================================
const FIREBASE_CONFIG = {
  apiKey: "GANTI_API_KEY",
  authDomain: "GANTI_PROJECT.firebaseapp.com",
  projectId: "GANTI_PROJECT_ID",
  storageBucket: "GANTI_PROJECT.appspot.com",
  messagingSenderId: "GANTI_SENDER_ID",
  appId: "GANTI_APP_ID"
};

const DEFAULT_SETTINGS = {
  namaLokasiInduk: "Induk UPTD Puskesmas Sampanahan",
  batasJamMasuk: "07:30",
  batasJamPulang: "15:00",
  latPusat: -3.2456,
  lngPusat: 116.2105,
  radiusMeter: 100,
  faceThreshold: 0.48,
  adminPin: "1234"
};

const PENDING_WRITES_KEY = "blud_pending_writes";
const CLOCK_OFFSET_KEY = "blud_clock_offset_ms";
const GAS_PUBLIC_CONFIG_KEY = "blud_gas_public_config";
const GLOBAL_SETTINGS_KEY = "blud_global_settings";
const PEGAWAI_LIST_KEY = "blud_pegawai_list";

let _db = null;
let _persistencePromise = null;
let _isFlushingQueue = false;
let _clockOffsetMs = Number(localStorage.getItem(CLOCK_OFFSET_KEY) || 0);

function getEffectiveFirebaseConfig() {
  const cfg = { ...FIREBASE_CONFIG };
  try {
    const raw = localStorage.getItem(GAS_PUBLIC_CONFIG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const gasFb = parsed && parsed.firebaseConfig ? parsed.firebaseConfig : null;
      if (gasFb && typeof gasFb === "object") {
        ["apiKey", "authDomain", "projectId", "storageBucket", "messagingSenderId", "appId"].forEach((k) => {
          if (typeof gasFb[k] === "string" && gasFb[k].trim()) {
            cfg[k] = gasFb[k].trim();
          }
        });
      }
    }
  } catch (_) {}
  return cfg;
}

function ensurePersistenceEnabled(dbInstance) {
  if (_persistencePromise) return _persistencePromise;
  if (!dbInstance || typeof dbInstance.enablePersistence !== "function") {
    _persistencePromise = Promise.resolve(false);
    return _persistencePromise;
  }

  _persistencePromise = dbInstance
    .enablePersistence({ synchronizeTabs: true })
    .then(() => true)
    .catch((err) => {
      const code = err && err.code ? String(err.code) : "";
      if (code === "failed-precondition" || code === "unimplemented") {
        console.warn("Firestore persistence fallback aktif:", code);
      } else {
        console.warn("Firestore persistence info:", err);
      }
      return false;
    });

  return _persistencePromise;
}

function getDb() {
  if (_db) {
    ensurePersistenceEnabled(_db);
    return _db;
  }
  if (typeof firebase === "undefined" || !firebase.firestore) {
    throw new Error("Firebase Firestore SDK belum termuat.");
  }
  if (!firebase.apps.length) {
    firebase.initializeApp(getEffectiveFirebaseConfig());
  }
  _db = firebase.firestore();
  ensurePersistenceEnabled(_db);
  return _db;
}

function getSafeServerTimestamp() {
  try {
    if (
      typeof firebase !== "undefined" &&
      firebase.firestore &&
      firebase.firestore.FieldValue &&
      typeof firebase.firestore.FieldValue.serverTimestamp === "function"
    ) {
      return firebase.firestore.FieldValue.serverTimestamp();
    }
  } catch (_) {}
  return new Date().toISOString();
}

// ==================== SINKRONISASI CLOCK OFFSET ====================
async function syncClockOffset() {
  if (!navigator.onLine) {
    const saved = Number(localStorage.getItem(CLOCK_OFFSET_KEY) || 0);
    _clockOffsetMs = Number.isFinite(saved) ? saved : 0;
    return _clockOffsetMs;
  }

  try {
    const t0 = Date.now();
    const resp = await fetch(`./manifest.json?ts=${t0}`, {
      method: "GET",
      cache: "no-store"
    });
    const dateHeader = resp.headers.get("date");
    if (dateHeader) {
      const serverMs = new Date(dateHeader).getTime();
      if (Number.isFinite(serverMs)) {
        const t1 = Date.now();
        const midLocalMs = (t0 + t1) / 2;
        _clockOffsetMs = serverMs - midLocalMs;
        localStorage.setItem(CLOCK_OFFSET_KEY, String(_clockOffsetMs));
      }
    }
  } catch (_) {
    const saved = Number(localStorage.getItem(CLOCK_OFFSET_KEY) || 0);
    _clockOffsetMs = Number.isFinite(saved) ? saved : 0;
  }
  return _clockOffsetMs;
}

function getCorrectedNow() {
  const rawOffset = Number(localStorage.getItem(CLOCK_OFFSET_KEY) ?? _clockOffsetMs ?? 0);
  const safeOffset = Number.isFinite(rawOffset) ? rawOffset : 0;
  return new Date(Date.now() + safeOffset);
}

function formatDateYYYYMMDD(dateObj = getCorrectedNow()) {
  const d = dateObj instanceof Date ? dateObj : new Date(dateObj);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatTimeHHMMSS(dateObj = getCorrectedNow()) {
  const d = dateObj instanceof Date ? dateObj : new Date(dateObj);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

// ==================== ANTREAN TULIS OFFLINE CADANGAN ====================
function readPendingQueue() {
  try {
    const raw = localStorage.getItem(PENDING_WRITES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

function writePendingQueue(list) {
  try {
    localStorage.setItem(PENDING_WRITES_KEY, JSON.stringify(Array.isArray(list) ? list : []));
  } catch (_) {}
}

function enqueuePendingWrite(entry) {
  const list = readPendingQueue();
  const queueId = entry.queueId || `${entry.collection}__${entry.docId}`;
  const item = {
    queueId,
    collection: entry.collection,
    docId: entry.docId,
    data: entry.data,
    merge: entry.merge !== false,
    queuedAt: new Date().toISOString()
  };
  const idx = list.findIndex((x) => x.queueId === queueId);
  if (idx >= 0) {
    list[idx] = item;
  } else {
    list.push(item);
  }
  writePendingQueue(list);
}

function removePendingWrite(queueId) {
  const list = readPendingQueue().filter((x) => x.queueId !== queueId);
  writePendingQueue(list);
}

function withTimeout(promise, ms = 7000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error("Waktu koneksi Firestore habis (timeout)."));
    }, ms);
    promise
      .then((res) => {
        clearTimeout(timer);
        resolve(res);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

function sanitizeForQueue(obj) {
  const out = {};
  Object.keys(obj || {}).forEach((k) => {
    const v = obj[k];
    if (typeof v === "function") return;
    if (v && typeof v === "object" && typeof v.isEqual === "function") return; // FieldValue sentinel
    out[k] = v;
  });
  return out;
}

// Tulis idempotent dengan merge + fallback antrean lokal bila gagal/timeout
async function writeFirestoreResilient(collectionName, docId, payload, options = {}) {
  const merge = options.merge !== false;
  const queueId = options.queueId || `${collectionName}__${docId}`;
  const nowCorrected = getCorrectedNow();

  const enrichedPayload = {
    ...payload,
    waktuServerMs: typeof payload.waktuServerMs === "number" ? payload.waktuServerMs : nowCorrected.getTime(),
    waktuLokalHpMs: typeof payload.waktuLokalHpMs === "number" ? payload.waktuLokalHpMs : Date.now(),
    updatedAt: getSafeServerTimestamp()
  };

  // Selalu simpan salinan antrean aman dulu agar tidak hilang bila tab tertutup saat sinyal drop
  enqueuePendingWrite({
    queueId,
    collection: collectionName,
    docId,
    data: sanitizeForQueue(enrichedPayload),
    merge
  });

  if (!navigator.onLine) {
    return { ok: true, queued: true, offline: true };
  }

  try {
    const db = getDb();
    await withTimeout(
      db.collection(collectionName).doc(String(docId)).set(enrichedPayload, { merge }),
      7500
    );
    removePendingWrite(queueId);
    return { ok: true, queued: false, offline: false };
  } catch (err) {
    console.warn(`Tulis ${collectionName}/${docId} masuk antrean lokal:`, err);
    return { ok: true, queued: true, offline: false, error: err };
  }
}

async function flushPendingFirestoreWrites() {
  if (_isFlushingQueue || !navigator.onLine) return { flushed: 0, remaining: readPendingQueue().length };
  const queue = readPendingQueue();
  if (!queue.length) return { flushed: 0, remaining: 0 };

  _isFlushingQueue = true;
  let flushedCount = 0;

  try {
    const db = getDb();
    for (const item of [...queue]) {
      try {
        const docPayload = {
          ...item.data,
          updatedAt: getSafeServerTimestamp()
        };
        await withTimeout(
          db.collection(item.collection).doc(String(item.docId)).set(docPayload, { merge: item.merge !== false }),
          7500
        );
        removePendingWrite(item.queueId);
        flushedCount++;
      } catch (_) {
        // Biarkan item tetap di antrean untuk dicoba pada siklus berikutnya
      }
    }
  } finally {
    _isFlushingQueue = false;
  }

  return { flushed: flushedCount, remaining: readPendingQueue().length };
}

// ==================== PENGATURAN GLOBAL & CACHE LOKAL ====================
async function getGlobalSettings() {
  let cfg = { ...DEFAULT_SETTINGS };
  try {
    const cached = localStorage.getItem(GLOBAL_SETTINGS_KEY);
    if (cached) {
      cfg = { ...cfg, ...JSON.parse(cached) };
    }
  } catch (_) {}

  if (typeof fetchGasPublicConfig === "function") {
    try {
      const gasCfg = await fetchGasPublicConfig();
      if (gasCfg && typeof gasCfg === "object") {
        localStorage.setItem(GAS_PUBLIC_CONFIG_KEY, JSON.stringify(gasCfg));
        cfg = {
          ...cfg,
          namaLokasiInduk: gasCfg.namaLokasiInduk || cfg.namaLokasiInduk,
          batasJamMasuk: gasCfg.batasJamMasuk || cfg.batasJamMasuk,
          batasJamPulang: gasCfg.batasJamPulang || cfg.batasJamPulang,
          latPusat: typeof gasCfg.latPusat === "number" ? gasCfg.latPusat : cfg.latPusat,
          lngPusat: typeof gasCfg.lngPusat === "number" ? gasCfg.lngPusat : cfg.lngPusat,
          radiusMeter: typeof gasCfg.radiusMeter === "number" ? gasCfg.radiusMeter : cfg.radiusMeter,
          faceThreshold: typeof gasCfg.faceThreshold === "number" ? gasCfg.faceThreshold : cfg.faceThreshold
        };
      }
    } catch (_) {}
  }

  try {
    const db = getDb();
    const doc = await withTimeout(db.collection("pengaturan").doc("global").get(), 6000);
    if (doc && doc.exists) {
      cfg = { ...cfg, ...doc.data() };
      localStorage.setItem(GLOBAL_SETTINGS_KEY, JSON.stringify(cfg));
    }
  } catch (_) {}

  return cfg;
}

// ==================== QUERY AMAN TANPA ERROR COMPOSITE INDEX ====================
async function queryAbsensiByDateRange(startDate, endDate, pegawaiId = null) {
  const db = getDb();
  const rows = [];

  try {
    if (startDate && endDate && startDate === endDate) {
      const snap = await db.collection("absensi").where("tanggal", "==", startDate).get();
      snap.forEach((doc) => {
        const d = doc.data();
        if (!pegawaiId || d.pegawaiId === pegawaiId) {
          rows.push(d);
        }
      });
    } else if (pegawaiId) {
      const snap = await db.collection("absensi").where("pegawaiId", "==", pegawaiId).get();
      snap.forEach((doc) => {
        const d = doc.data();
        if ((!startDate || d.tanggal >= startDate) && (!endDate || d.tanggal <= endDate)) {
          rows.push(d);
        }
      });
    } else {
      const snap = await db.collection("absensi").get();
      snap.forEach((doc) => {
        const d = doc.data();
        if ((!startDate || d.tanggal >= startDate) && (!endDate || d.tanggal <= endDate)) {
          rows.push(d);
        }
      });
    }
  } catch (_) {
    // Fallback baca cache lokal hari ini bila perlu
    if (startDate && endDate && startDate === endDate) {
      try {
        const raw = localStorage.getItem("blud_today_map_" + startDate);
        if (raw) {
          const map = new Map(JSON.parse(raw));
          map.forEach((d) => {
            if (!pegawaiId || d.pegawaiId === pegawaiId) rows.push(d);
          });
        }
      } catch (_) {}
    }
  }

  rows.sort((a, b) =>
    String(a.tanggal || "").localeCompare(String(b.tanggal || "")) ||
    String(a.jamMasuk || "").localeCompare(String(b.jamMasuk || "")) ||
    String(a.nama || "").localeCompare(String(b.nama || ""))
  );
  return rows;
}

async function queryLeavesOverlappingRange(startDate, endDate, pegawaiId = null) {
  const db = getDb();
  const list = [];

  try {
    const snap = pegawaiId
      ? await db.collection("izin_cuti_dl").where("pegawaiId", "==", pegawaiId).get()
      : await db.collection("izin_cuti_dl").get();

    snap.forEach((doc) => {
      const lv = doc.data();
      const s1 = lv.tanggalMulai || "";
      const s2 = lv.tanggalSelesai || s1;
      const overlaps = (!endDate || s1 <= endDate) && (!startDate || s2 >= startDate);
      if (overlaps && (!pegawaiId || lv.pegawaiId === pegawaiId)) {
        list.push(lv);
      }
    });
  } catch (_) {
    if (startDate && endDate && startDate === endDate) {
      try {
        const raw = localStorage.getItem("blud_leaves_" + startDate);
        if (raw) {
          const cached = JSON.parse(raw);
          cached.forEach((lv) => {
            if (!pegawaiId || lv.pegawaiId === pegawaiId) list.push(lv);
          });
        }
      } catch (_) {}
    }
  }

  list.sort((a, b) =>
    String(a.tanggalMulai || "").localeCompare(String(b.tanggalMulai || "")) ||
    String(a.nama || "").localeCompare(String(b.nama || ""))
  );
  return list;
}

// ==================== LIFECYCLE PWA & UTILITAS ====================
function registerAppServiceWorker() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch((err) => {
      console.warn("Service worker gagal didaftarkan:", err);
    });
  }
}

function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

window.addEventListener("DOMContentLoaded", () => {
  flushPendingFirestoreWrites();
});

window.addEventListener("online", () => {
  syncClockOffset().then(() => flushPendingFirestoreWrites());
});
