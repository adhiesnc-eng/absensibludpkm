// ============================================================================
// HELPER PEMUATAN MODEL FACE-API.JS TAHAN BANTING DARI ./weights
// UPTD Puskesmas Sampanahan | Offline-First PWA
// ============================================================================
const WEIGHTS_BASE_PATH = "./weights";

const REQUIRED_WEIGHT_FILES = [
  "tiny_face_detector_model-weights_manifest.json",
  "tiny_face_detector_model-shard1",
  "face_landmark_68_tiny_model-weights_manifest.json",
  "face_landmark_68_tiny_model-shard1",
  "face_recognition_model-weights_manifest.json",
  "face_recognition_model-shard1"
];

const faceLoaderState = {
  loaded: false,
  loading: false,
  promise: null,
  lastReport: null
};

function getMissingWeightsFilesFromManifest(manifestJson, availableFileSet) {
  const missing = [];
  if (!manifestJson || !Array.isArray(manifestJson)) return missing;
  manifestJson.forEach((group) => {
    const paths = group && Array.isArray(group.paths) ? group.paths : [];
    paths.forEach((p) => {
      const cleanName = String(p || "").replace(/^\.?\//, "");
      if (cleanName && !availableFileSet.has(cleanName)) {
        missing.push(cleanName);
      }
    });
  });
  return missing;
}

async function probeWeightsFolder(basePath = WEIGHTS_BASE_PATH) {
  const isFileProtocol = window.location && window.location.protocol === "file:";
  const isOnline = Boolean(navigator.onLine);
  const okFiles = [];
  const failedFiles = [];

  for (const fileName of REQUIRED_WEIGHT_FILES) {
    const url = `${basePath}/${fileName}`;
    try {
      const resp = await fetch(url, { method: "GET", cache: "no-store" });
      if (!resp.ok) {
        failedFiles.push(`${fileName} (HTTP ${resp.status})`);
      } else {
        okFiles.push(fileName);
      }
    } catch (err) {
      failedFiles.push(`${fileName} (${err && err.message ? err.message : "gagal fetch"})`);
    }
  }

  // Periksa shard tambahan yang mungkin tercantum di dalam manifest JSON
  const okSet = new Set(okFiles);
  for (const manifestName of [
    "tiny_face_detector_model-weights_manifest.json",
    "face_landmark_68_tiny_model-weights_manifest.json",
    "face_recognition_model-weights_manifest.json"
  ]) {
    if (!okSet.has(manifestName)) continue;
    try {
      const mResp = await fetch(`${basePath}/${manifestName}`, { method: "GET", cache: "no-store" });
      if (mResp.ok) {
        const mJson = await mResp.json();
        const extraMissing = getMissingWeightsFilesFromManifest(mJson, okSet);
        extraMissing.forEach((ex) => {
          const entry = `${ex} (dirujuk oleh ${manifestName})`;
          if (!failedFiles.includes(entry)) failedFiles.push(entry);
        });
      }
    } catch (_) {}
  }

  return {
    isFileProtocol,
    isOnline,
    basePath,
    okFiles,
    failedFiles
  };
}

function buildDiagnosticMessage(diag, rawError) {
  const hints = [];

  if (diag && diag.isFileProtocol) {
    hints.push(
      "Halaman dibuka lewat protokol file://. Jalankan lewat server lokal HTTP (mis. Live Server / python -m http.server) atau buka tautan GitHub Pages."
    );
  }

  if (diag && Array.isArray(diag.failedFiles) && diag.failedFiles.length > 0) {
    hints.push(`Berkas bermasalah di ${diag.basePath}/: ${diag.failedFiles.join(", ")}.`);
  }

  if (diag && !diag.isOnline && diag.failedFiles && diag.failedFiles.length > 0) {
    hints.push(
      "Perangkat sedang offline dan sebagian berkas ./weights belum sempat tersimpan di cache Service Worker/browser. Sambungkan internet sekali lalu muat ulang agar ter-cache."
    );
  }

  if (!hints.length) {
    const detail = rawError && rawError.message ? rawError.message : "Kesalahan tak terduga saat inisialisasi model.";
    hints.push(`Pastikan pustaka face-api.js termuat dan folder ${WEIGHTS_BASE_PATH}/ berisi manifest + shard lengkap (${detail}).`);
  }

  return `Model wajah belum siap: ${hints.join(" ")}`;
}

/**
 * Memuat model TinyFaceDetector, FaceLandmark68TinyNet, dan FaceRecognitionNet
 * secara singleton dan tahan banting dari folder lokal ./weights.
 */
async function loadFaceModelsResilient(options = {}) {
  const forceReload = Boolean(options.forceReload);

  if (faceLoaderState.loaded && !forceReload) {
    return {
      ok: true,
      loaded: true,
      report: faceLoaderState.lastReport
    };
  }

  if (faceLoaderState.loading && faceLoaderState.promise && !forceReload) {
    return faceLoaderState.promise;
  }

  faceLoaderState.loading = true;

  faceLoaderState.promise = (async () => {
    try {
      if (typeof faceapi === "undefined" || !faceapi.nets) {
        throw new Error("Pustaka face-api.js belum termuat di halaman.");
      }

      const diag = await probeWeightsFolder(WEIGHTS_BASE_PATH);
      if (diag.failedFiles.length > 0) {
        const msg = buildDiagnosticMessage(diag, null);
        const report = { ok: false, loaded: false, message: msg, diag };
        faceLoaderState.lastReport = report;
        return report;
      }

      await Promise.all([
        faceapi.nets.tinyFaceDetector.loadFromUri(WEIGHTS_BASE_PATH),
        faceapi.nets.faceLandmark68TinyNet.loadFromUri(WEIGHTS_BASE_PATH),
        faceapi.nets.faceRecognitionNet.loadFromUri(WEIGHTS_BASE_PATH)
      ]);

      faceLoaderState.loaded = true;
      const report = {
        ok: true,
        loaded: true,
        message: "Seluruh model wajah (TinyFaceDetector, Landmark68Tiny, FaceRecognition) siap dari ./weights.",
        diag
      };
      faceLoaderState.lastReport = report;
      return report;
    } catch (err) {
      const diag = await probeWeightsFolder(WEIGHTS_BASE_PATH).catch(() => ({
        isFileProtocol: window.location && window.location.protocol === "file:",
        isOnline: Boolean(navigator.onLine),
        basePath: WEIGHTS_BASE_PATH,
        okFiles: [],
        failedFiles: []
      }));
      const msg = buildDiagnosticMessage(diag, err);
      const report = { ok: false, loaded: false, message: msg, diag, error: err };
      faceLoaderState.lastReport = report;
      return report;
    } finally {
      faceLoaderState.loading = false;
      faceLoaderState.promise = null;
    }
  })();

  return faceLoaderState.promise;
}
