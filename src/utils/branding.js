const COR_HEX_REGEX = /^#[0-9a-fA-F]{3,8}$/;
let ultimoManifestBlobUrl = null;

function sanitizarCorHex(cor, fallback) {
  const valor = String(cor || "").trim();
  return COR_HEX_REGEX.test(valor) ? valor : fallback;
}

function escaparXml(texto) {
  return String(texto ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function gerarLogoDataUrl(
  nomeUnidade,
  corPrimaria = "#0f4c5c",
  corDestaque = "#15803d"
) {
  const corPrimSegura = sanitizarCorHex(corPrimaria, "#0f4c5c");
  const corDestSegura = sanitizarCorHex(corDestaque, "#15803d");

  const iniciaisRaw =
    String(nomeUnidade || "HC")
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() || "")
      .join("") || "HC";

  const iniciais = escaparXml(iniciaisRaw);

  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160">
      <rect width="160" height="160" rx="32" fill="${corPrimSegura}" />
      <circle cx="126" cy="34" r="18" fill="${corDestSegura}" />
      <text x="80" y="96" text-anchor="middle" fill="#ffffff" font-family="system-ui, sans-serif" font-size="54" font-weight="700">${iniciais}</text>
    </svg>
  `.trim();

  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export function aplicarTemaUnidade(unidade) {
  if (!unidade || typeof document === "undefined") return;

  const corPrimaria = sanitizarCorHex(unidade.cor_primaria, "#0f4c5c");
  const corDestaque = sanitizarCorHex(unidade.cor_destaque, "#15803d");
  const nomeUnidade = String(unidade.nome || "HoraCerta Gestão").trim() || "HoraCerta Gestão";
  const slugUnidade = String(unidade.slug || "demo-divulgacao").trim() || "demo-divulgacao";

  document.documentElement.style.setProperty("--cor-primaria", corPrimaria);
  document.documentElement.style.setProperty("--cor-destaque", corDestaque);

  const logoEl = document.getElementById("logo-unidade");
  const nomeEl = document.getElementById("nome-unidade");
  const faviconEl = document.getElementById("link-favicon");
  const themeMetaEl = document.getElementById("meta-theme-color");

  const logoSrc =
    typeof unidade.logo_svg_data === "string" &&
    (unidade.logo_svg_data.startsWith("data:image/") ||
      unidade.logo_svg_data.startsWith("./") ||
      unidade.logo_svg_data.startsWith("/"))
      ? unidade.logo_svg_data
      : gerarLogoDataUrl(nomeUnidade, corPrimaria, corDestaque);

  if (logoEl) logoEl.src = logoSrc;
  if (nomeEl) nomeEl.textContent = nomeUnidade;
  if (faviconEl) faviconEl.href = logoSrc;
  if (themeMetaEl) themeMetaEl.setAttribute("content", corPrimaria);

  const manifestLink = document.getElementById("link-manifest");
  if (manifestLink && typeof URL !== "undefined" && URL.createObjectURL) {
    try {
      const manifestoDinamico = {
        name: nomeUnidade,
        short_name: nomeUnidade.slice(0, 12),
        start_url: `./?unidade=${encodeURIComponent(slugUnidade)}`,
        scope: "./",
        display: "standalone",
        background_color: "#f8fafc",
        theme_color: corPrimaria,
        icons: [
          { src: "./icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
          { src: "./icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" }
        ]
      };
      const blob = new Blob([JSON.stringify(manifestoDinamico)], {
        type: "application/manifest+json"
      });
      const novoUrl = URL.createObjectURL(blob);
      manifestLink.href = novoUrl;

      if (ultimoManifestBlobUrl && typeof URL.revokeObjectURL === "function") {
        URL.revokeObjectURL(ultimoManifestBlobUrl);
      }
      ultimoManifestBlobUrl = novoUrl;
    } catch {
      // Mantém manifest.webmanifest estático como fallback
    }
  }
}
