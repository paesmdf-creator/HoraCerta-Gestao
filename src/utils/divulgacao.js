export function construirUrlBaseUnidade(slug, codigoAtendente = "") {
  const caminhoLimpo = window.location.pathname.endsWith("manifest.webmanifest")
    ? window.location.pathname.replace(/manifest\.webmanifest$/, "index.html")
    : window.location.pathname;
  const base = `${window.location.origin}${caminhoLimpo}`;
  const url = new URL(base);
  if (slug) url.searchParams.set("unidade", String(slug).trim().toLowerCase());
  if (codigoAtendente) url.searchParams.set("atendente", String(codigoAtendente).trim());
  return url.toString();
}

export function construirLinkWhatsappRetorno({
  nomeUnidade = "HoraCerta Gestão",
  nomeProfissional = "",
  telefoneCliente = "",
  linkAgendamento = ""
}) {
  const alvo = nomeProfissional
    ? `${nomeUnidade} (${nomeProfissional})`
    : nomeUnidade;
  const texto = `Olá! Aqui está o link direto para agendar na ${alvo}: ${linkAgendamento}`;
  const digits = String(telefoneCliente || "").replace(/\D+/g, "");
  const foneParam = digits.length >= 10 ? `phone=${digits}&` : "";
  return `https://api.whatsapp.com/send?${foneParam}text=${encodeURIComponent(texto)}`;
}

export function construirLinksDivulgacao(unidade = {}, linkUnidade = "") {
  const nome = unidade.nome || "HoraCerta Gestão";
  const textoDecodificado = `Agende seu horário online na ${nome}: ${linkUnidade}`;
  return {
    textoDecodificado,
    whatsapp: `https://api.whatsapp.com/send?text=${encodeURIComponent(textoDecodificado)}`,
    instagram: "https://www.instagram.com/",
    facebook: "https://www.facebook.com/"
  };
}

export function gerarQrFallbackSvg(texto = "", tamanho = 140, cor = "#0f172a") {
  const corLimpa = /^#[0-9a-fA-F]{6}$/.test(String(cor || "")) ? cor : "#0f172a";
  const hash = Array.from(String(texto || "HC")).reduce(
    (acc, ch) => ((acc << 5) - acc + ch.charCodeAt(0)) | 0,
    0
  );
  const seed = Math.abs(hash) || 1;
  let celulas = "";
  const grade = 9;
  const passo = Math.floor((tamanho - 24) / grade);

  for (let r = 0; r < grade; r++) {
    for (let c = 0; c < grade; c++) {
      const bit = (seed >> ((r * grade + c) % 24)) & 1;
      const cantone = (r < 2 && c < 2) || (r < 2 && c >= grade - 2) || (r >= grade - 2 && c < 2);
      if (cantone || bit === 1) {
        const x = 12 + c * passo;
        const y = 12 + r * passo;
        celulas += `<rect x="${x}" y="${y}" width="${passo - 1}" height="${passo - 1}" rx="2" fill="${corLimpa}"/>`;
      }
    }
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${tamanho} ${tamanho}"><rect width="${tamanho}" height="${tamanho}" rx="10" fill="#ffffff"/>${celulas}</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export async function gerarQrCodeDataUrl(texto, tamanho = 140, cor = "#0f172a") {
  const corHex = String(cor || "#0f172a").replace(/^#/, "");
  const apiUrl = `https://api.qrserver.com/v1/create-qr-code/?size=${tamanho}x${tamanho}&color=${encodeURIComponent(
    corHex
  )}&bgcolor=ffffff&data=${encodeURIComponent(String(texto || ""))}`;

  try {
    const resp = await fetch(apiUrl);
    if (!resp.ok) return gerarQrFallbackSvg(texto, tamanho, cor);
    const blob = await resp.blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result || gerarQrFallbackSvg(texto, tamanho, cor));
      reader.onerror = () => resolve(gerarQrFallbackSvg(texto, tamanho, cor));
      reader.readAsDataURL(blob);
    });
  } catch {
    return gerarQrFallbackSvg(texto, tamanho, cor);
  }
}
