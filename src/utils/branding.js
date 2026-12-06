export function gerarLogoDataUrl(nomeUnidade = "HoraCerta", corPrimaria = "#0f4c5c", corDestaque = "#15803d") {
  const palavras = String(nomeUnidade || "HC")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const iniciais =
    palavras.length >= 2
      ? `${palavras[0][0] || ""}${palavras[1][0] || ""}`.toUpperCase()
      : String(nomeUnidade || "HC").slice(0, 2).toUpperCase();

  const cp = /^#[0-9a-fA-F]{6}$/.test(String(corPrimaria || "")) ? corPrimaria : "#0f4c5c";
  const cd = /^#[0-9a-fA-F]{6}$/.test(String(corDestaque || "")) ? corDestaque : "#15803d";

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${cp}"/><circle cx="52" cy="12" r="8" fill="${cd}"/><text x="32" y="41" text-anchor="middle" fill="#ffffff" font-size="25" font-family="system-ui,sans-serif" font-weight="700">${iniciais}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function aplicarTemaUnidade(unidade = {}) {
  const cp = /^#[0-9a-fA-F]{6}$/.test(String(unidade.cor_primaria || ""))
    ? unidade.cor_primaria
    : "#0f4c5c";
  const cd = /^#[0-9a-fA-F]{6}$/.test(String(unidade.cor_destaque || ""))
    ? unidade.cor_destaque
    : "#15803d";

  document.documentElement.style.setProperty("--cor-primaria", cp);
  document.documentElement.style.setProperty("--cor-destaque", cd);

  const metaTheme = document.getElementById("meta-theme-color");
  if (metaTheme) metaTheme.setAttribute("content", cp);

  const tituloEl = document.getElementById("nome-unidade");
  if (tituloEl && unidade.nome) tituloEl.textContent = unidade.nome;

  const logoSrc =
    unidade.logo_svg_data || gerarLogoDataUrl(unidade.nome || "HoraCerta", cp, cd);

  const logoImg = document.getElementById("logo-unidade");
  if (logoImg) logoImg.setAttribute("src", logoSrc);

  const favicon = document.getElementById("link-favicon");
  if (favicon) favicon.setAttribute("href", logoSrc);
}
