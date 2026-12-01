// Gera logo SVG em Data URL a partir das iniciais e cores da unidade
export function gerarLogoDataUrl(nomeUnidade, corPrimaria = "#0f4c5c", corDestaque = "#15803d") {
  const iniciais = (nomeUnidade || "HC")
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
  document.documentElement.style.setProperty("--cor-primaria", unidade.cor_primaria || "#0f4c5c");
  document.documentElement.style.setProperty("--cor-destaque", unidade.cor_destaque || "#15803d");

  const logoEl = document.getElementById("logo-unidade");
  const nomeEl = document.getElementById("nome-unidade");
  const logoSrc = unidade.logo_svg_data || gerarLogoDataUrl(unidade.nome, unidade.cor_primaria, unidade.cor_destaque);

  if (logoEl) logoEl.src = logoSrc;
  if (nomeEl) nomeEl.textContent = unidade.nome || "HoraCerta Gestão";
}
