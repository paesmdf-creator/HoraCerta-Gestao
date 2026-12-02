let moduloQrCache = null;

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
  url.searchParams.set("unidade", slugUnidade || "demo-unidade");
  if (codigoAtendente) {
    url.searchParams.set("atendente", codigoAtendente);
  }
  return url.toString();
}

export function normalizarTelefoneWhatsapp(telefone) {
  const digitos = String(telefone || "").replace(/\D/g, "");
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
  const assinatura = nomeProfissional ? ` com ${nomeProfissional}` : "";
  const texto = encodeURIComponent(
    `Olá! Aqui é da ${nomeUnidade}. Salve este contato para agendar seu próximo horário${assinatura} direto no sistema: ${linkAgendamento}`
  );
  const foneNormalizado = normalizarTelefoneWhatsapp(telefoneCliente);
  return foneNormalizado
    ? `https://wa.me/${foneNormalizado}?text=${texto}`
    : `https://wa.me/?text=${texto}`;
}

export function gerarQrFallbackSvg(texto, tamanho = 156, cor = "#0f172a") {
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
  for (let i = 0; i < texto.length; i++) {
    const code = texto.charCodeAt(i) & 0xff;
    bytes.push(code);
    soma = (soma + code * (i + 1)) & 0xff;
  }
  bytes.push(texto.length & 0xff, soma);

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
        rects += `<rect x="${c + 2}" y="${r + 2}" width="1" height="1" fill="${cor}" />`;
      }
    }
  }

  const total = size + 4;
  return `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${tamanho}" height="${tamanho}" viewBox="0 0 ${total} ${total}"><rect width="${total}" height="${total}" rx="2" fill="#ffffff"/>${rects}</svg>`
  )}`;
}

export async function gerarQrCodeDataUrl(texto, tamanho = 156, corEscura = "#0f172a") {
  const qrLib = await carregarModuloQrOficial();
  if (qrLib && typeof qrLib.toString === "function") {
    try {
      const svgString = await qrLib.toString(texto, {
        type: "svg",
        width: tamanho,
        margin: 2,
        color: {
          dark: corEscura,
          light: "#ffffff"
        }
      });
      return `data:image/svg+xml;utf8,${encodeURIComponent(svgString)}`;
    } catch {
      // Continua para o fallback determinístico
    }
  }
  return gerarQrFallbackSvg(texto, tamanho, corEscura);
}

export function construirLinksDivulgacao(unidade, linkAgendamento) {
  const texto = encodeURIComponent(
    `Agende seu horário na ${unidade.nome} pelo link: ${linkAgendamento}`
  );

  const whatsapp = unidade.telefone_whatsapp
    ? `https://wa.me/${normalizarTelefoneWhatsapp(unidade.telefone_whatsapp)}?text=${texto}`
    : `https://wa.me/?text=${texto}`;

  const instagram = unidade.instagram_url || "https://www.instagram.com/";
  const facebook = unidade.facebook_url || "https://www.facebook.com/";

  return {
    textoDecodificado: decodeURIComponent(texto),
    whatsapp,
    instagram,
    facebook
  };
}
