// ============================================================================
// FACE LOADER SIAP TEMPEL - ./weights (UPTD PUSKESMAS SAMPANAHAN)
// ============================================================================
const WEIGHTS_PATH = "./weights";
let _faceModelsReady = false;
let _faceModelsPromise = null;

async function ensureFaceModelsReady(forceRetry = false) {
  if (_faceModelsReady && !forceRetry) return true;
  if (_faceModelsPromise && !forceRetry) return _faceModelsPromise;

  _faceModelsPromise = (async () => {
    try {
      if (typeof faceapi === "undefined" || !faceapi.nets) {
        throw new Error("Pustaka face-api.js belum termuat.");
      }

      await Promise.all([
        faceapi.nets.tinyFaceDetector.loadFromUri(WEIGHTS_PATH),
        faceapi.nets.faceLandmark68TinyNet.loadFromUri(WEIGHTS_PATH),
        faceapi.nets.faceRecognitionNet.loadFromUri(WEIGHTS_PATH)
      ]);

      _faceModelsReady = true;
      return true;
    } catch (err) {
      _faceModelsReady = false;
      console.error("Gagal memuat model wajah dari ./weights:", err);
      throw new Error("Model wajah belum siap. Cek folder ./weights.");
    } finally {
      _faceModelsPromise = null;
    }
  })();

  return _faceModelsPromise;
}
