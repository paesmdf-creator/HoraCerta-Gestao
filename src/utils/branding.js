export function gerarLogoDataUrl(nomeUnidade, corPrimaria = "#0f4c5c", corDestaque = "#15803d") {
  const iniciais =
    (nomeUnidade || "HC")
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() || "")
      .join("") || "HC";

  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160">
      <rect width="160" height="160" rx="32" fill="${corPrimaria}" />
      <circle cx="126" cy="34" r="18" fill="${corDestaque}" />
      <text x="80" y="96" text-anchor="middle" fill="#ffffff" font-family="system-ui, sans-serif" font-size="54" font-weight="700">${iniciais}</text>
    </svg>
  `.trim();

  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export function aplicarTemaUnidade(unidade) {
  if (!unidade) return;
  const corPrimaria = unidade.cor_primaria || "#0f4c5c";
  const corDestaque = unidade.cor_destaque || "#15803d";

  document.documentElement.style.setProperty("--cor-primaria", corPrimaria);
  document.documentElement.style.setProperty("--cor-destaque", corDestaque);

  const logoEl = document.getElementById("logo-unidade");
  const nomeEl = document.getElementById("nome-unidade");
  const faviconEl = document.getElementById("link-favicon");
  const themeMetaEl = document.getElementById("meta-theme-color");
  const logoSrc = unidade.logo_svg_data || gerarLogoDataUrl(unidade.nome, corPrimaria, corDestaque);

  if (logoEl) logoEl.src = logoSrc;
  if (nomeEl) nomeEl.textContent = unidade.nome || "HoraCerta Gestão";
  if (faviconEl) faviconEl.href = logoSrc;
  if (themeMetaEl) themeMetaEl.setAttribute("content", corPrimaria);

  const manifestLink = document.getElementById("link-manifest");
  if (manifestLink && typeof URL !== "undefined" && URL.createObjectURL) {
    try {
      const manifestoDinamico = {
        name: unidade.nome || "HoraCerta Gestão",
        short_name: (unidade.nome || "HoraCerta").slice(0, 12),
        start_url: `./?unidade=${encodeURIComponent(unidade.slug || "demo-unidade")}`,
        scope: "./",
        display: "standalone",
        background_color: "#f8fafc",
        theme_color: corPrimaria,
        icons: [
          { src: logoSrc, sizes: "192x192", type: "image/svg+xml", purpose: "any" },
          { src: logoSrc, sizes: "512x512", type: "image/svg+xml", purpose: "any" }
        ]
      };
      const blob = new Blob([JSON.stringify(manifestoDinamico)], {
        type: "application/manifest+json"
      });
      manifestLink.href = URL.createObjectURL(blob);
    } catch {
      // Mantém manifest.webmanifest estático como fallback
    }
  }
}
