// ============================================================================
// KLIEN GOOGLE APPS SCRIPT (GAS WEB APP) - PEMULIHAN SANDI VIA FONNTE & CONFIG
// ============================================================================
const GAS_WEB_APP_URL = "https://script.google.com/macros/s/AKfycbxZdHfPHajBu_Yj0DsCBhpt7cYAl7pBZiDqj5QJjETGDPgxpqlaX_1O0ZzcVsddf_w/exec";

function isGasUrlConfigured() {
  return (
    typeof GAS_WEB_APP_URL === "string" &&
    GAS_WEB_APP_URL.startsWith("https://script.google.com/macros/s/") &&
    !GAS_WEB_APP_URL.includes("GANTI_DEPLOYMENT_ID")
  );
}

function normalizeWaNumber(raw) {
  let digits = String(raw ?? "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("0")) {
    digits = "62" + digits.slice(1);
  } else if (digits.startsWith("8")) {
    digits = "62" + digits;
  }
  return digits;
}

async function fetchGasPublicConfig() {
  if (!navigator.onLine || !isGasUrlConfigured()) {
    return null;
  }
  try {
    const sep = GAS_WEB_APP_URL.includes("?") ? "&" : "?";
    const url = `${GAS_WEB_APP_URL}${sep}action=getPublicConfig&t=${Date.now()}`;
    const res = await fetch(url, { method: "GET", cache: "no-store" });
    if (!res.ok) return null;
    const data = await res.json();
    if (data && data.ok && data.config) {
      return data.config;
    }
    return null;
  } catch (_) {
    return null;
  }
}

async function requestPasswordRecoveryViaGas(username, noWa, fallbackPegawai = []) {
  if (!navigator.onLine) {
    throw new Error("Koneksi internet offline. Pemulihan sandi via WhatsApp membutuhkan akses jaringan.");
  }
  if (!isGasUrlConfigured()) {
    throw new Error("GAS_WEB_APP_URL belum dikonfigurasi pada file gas-client.js.");
  }

  const cleanUser = String(username ?? "").trim().toLowerCase();
  const cleanWa = normalizeWaNumber(noWa);
  if (!cleanUser || !cleanWa) {
    throw new Error("Username dan Nomor WhatsApp wajib diisi dengan benar.");
  }

  const safeFallback = Array.isArray(fallbackPegawai)
    ? fallbackPegawai.map((p) => ({
        id: p.id || "",
        nrpKwt: p.nrpKwt || "",
        username: p.username || "",
        noWa: p.noWa || "",
        nama: p.nama || "",
        sandi: p.sandi || ""
      }))
    : [];

  const res = await fetch(GAS_WEB_APP_URL, {
    method: "POST",
    headers: {
      "Content-Type": "text/plain;charset=utf-8"
    },
    body: JSON.stringify({
      action: "recoverPassword",
      username: cleanUser,
      noWa: cleanWa,
      fallbackPegawai: safeFallback
    })
  });

  if (!res.ok) {
    throw new Error(`Respons GAS Web App gagal (HTTP ${res.status}).`);
  }

  const result = await res.json();
  if (!result || !result.ok) {
    throw new Error((result && result.message) || "Pemulihan sandi gagal diproses oleh GAS.");
  }
  return result;
}
