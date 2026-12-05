const COR_HEX_REGEX = /^#[0-9a-fA-F]{3,8}$/;
let moduloQrCache = null;

function sanitizarCorHex(cor, fallback = "#0f172a") {
  const valor = String(cor || "").trim();
  return COR_HEX_REGEX.test(valor) ? valor : fallback;
}

function sanitizarUrlExterna(url, fallback) {
  const bruto = String(url || "").trim();
  if (!bruto) return fallback;
  try {
    const parsed = new URL(bruto);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return fallback;
  } catch {
    return fallback;
  }
}

async function carregarModuloQrOficial() {
  if (moduloQrCache) return moduloQrCache;
  try {
    const mod = await import("https://esm.sh/qrcode@1");
    moduloQrCache = mod?.default || mod || null;
    return moduloQrCache;
  } catch {
    return null;
  }
}

export function construirUrlBaseUnidade(slugUnidade, codigoAtendente = "") {
  const base = window.location.href.split("?")[0];
  const url = new URL(base);
  const slugLimpo =
    String(slugUnidade || "demo-divulgacao").trim().toLowerCase() || "demo-divulgacao";
  url.searchParams.set("unidade", slugLimpo);
  if (codigoAtendente) {
    url.searchParams.set("atendente", String(codigoAtendente).trim());
  }
  return url.toString();
}

export function normalizarTelefoneWhatsapp(telefone) {
  const digitos = String(telefone || "").replace(/\D/g, "").slice(0, 15);
  if (!digitos) return "";
  if (digitos.startsWith("55") && digitos.length >= 12) return digitos;
  if (digitos.length === 10 || digitos.length === 11) return `55${digitos}`;
  return digitos;
}

export function construirLinkWhatsappRetorno({
  nomeUnidade,
  nomeProfissional = "",
  telefoneCliente = "",
  linkAgendamento
}) {
  const unidadeTexto = String(nomeUnidade || "HoraCerta Gestão").trim();
  const assinatura = nomeProfissional ? ` com ${String(nomeProfissional).trim()}` : "";
  const linkSeguro = sanitizarUrlExterna(
    linkAgendamento,
    construirUrlBaseUnidade("demo-divulgacao")
  );
  const texto = encodeURIComponent(
    `Olá! Aqui é da ${unidadeTexto}. Salve este contato para agendar seu próximo horário${assinatura} direto no sistema: ${linkSeguro}`
  );
  const foneNormalizado = normalizarTelefoneWhatsapp(telefoneCliente);
  return foneNormalizado
    ? `https://wa.me/${foneNormalizado}?text=${texto}`
    : `https://wa.me/?text=${texto}`;
}

export function gerarQrFallbackSvg(texto, tamanho = 156, cor = "#0f172a") {
  const conteudo = String(texto || "");
  const dim = Math.max(64, Math.min(512, Number(tamanho) || 156));
  const corSegura = sanitizarCorHex(cor, "#0f172a");
  const size = 25;
  const grid = Array.from({ length: size }, () => Array(size).fill(false));

  const desenharFinder = (top, left) => {
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 7; c++) {
        const borda = r === 0 || r === 6 || c === 0 || c === 6;
        const miolo = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        if (borda || miolo) {
          grid[top + r][left + c] = true;
        }
      }
    }
  };

  desenharFinder(0, 0);
  desenharFinder(0, size - 7);
  desenharFinder(size - 7, 0);

  for (let i = 8; i < size - 8; i++) {
    grid[6][i] = i % 2 === 0;
    grid[i][6] = i % 2 === 0;
  }

  const bytes = [];
  let soma = 0;
  for (let i = 0; i < conteudo.length; i++) {
    const code = conteudo.charCodeAt(i) & 0xff;
    bytes.push(code);
    soma = (soma + code * (i + 1)) & 0xff;
  }
  bytes.push(conteudo.length & 0xff, soma);

  const reservado = (r, c) =>
    (r < 8 && c < 8) ||
    (r < 8 && c >= size - 8) ||
    (r >= size - 8 && c < 8) ||
    r === 6 ||
    c === 6;

  let bitIndex = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (reservado(r, c)) continue;
      const byteAtual = bytes[Math.floor(bitIndex / 8) % bytes.length];
      const bit = (byteAtual >> (7 - (bitIndex % 8))) & 1;
      grid[r][c] = bit === 1;
      bitIndex++;
    }
  }

  let rects = "";
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (grid[r][c]) {
        rects += `<rect x="${c + 2}" y="${r + 2}" width="1" height="1" fill="${corSegura}" />`;
      }
    }
  }

  const total = size + 4;
  return `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${dim}" height="${dim}" viewBox="0 0 ${total} ${total}"><rect width="${total}" height="${total}" rx="2" fill="#ffffff"/>${rects}</svg>`
  )}`;
}

export async function gerarQrCodeDataUrl(texto, tamanho = 156, corEscura = "#0f172a") {
  const corSegura = sanitizarCorHex(corEscura, "#0f172a");
  const dim = Math.max(64, Math.min(512, Number(tamanho) || 156));
  const qrLib = await carregarModuloQrOficial();
  if (qrLib && typeof qrLib.toString === "function") {
    try {
      const svgString = await qrLib.toString(String(texto || ""), {
        type: "svg",
        width: dim,
        margin: 2,
        color: {
          dark: corSegura,
          light: "#ffffff"
        }
      });
      return `data:image/svg+xml;utf8,${encodeURIComponent(svgString)}`;
    } catch {
      // Continua para o fallback determinístico
    }
  }
  return gerarQrFallbackSvg(texto, dim, corSegura);
}

export function construirLinksDivulgacao(unidade = {}, linkAgendamento) {
  const nomeUnidade = String(unidade.nome || "HoraCerta Gestão").trim();
  const linkSeguro = sanitizarUrlExterna(
    linkAgendamento,
    construirUrlBaseUnidade("demo-divulgacao")
  );
  const texto = encodeURIComponent(
    `Agende seu horário na ${nomeUnidade} pelo link: ${linkSeguro}`
  );

  const foneUnidade = normalizarTelefoneWhatsapp(unidade.telefone_whatsapp);
  const whatsapp = foneUnidade
    ? `https://wa.me/${foneUnidade}?text=${texto}`
    : `https://wa.me/?text=${texto}`;

  const instagram = sanitizarUrlExterna(unidade.instagram_url, "https://www.instagram.com/");
  const facebook = sanitizarUrlExterna(unidade.facebook_url, "https://www.facebook.com/");

  return {
    textoDecodificado: decodeURIComponent(texto),
    whatsapp,
    instagram,
    facebook
  };
}
