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

export function gerarQrMatrixSvg(texto, tamanho = 156, cor = "#0f172a") {
  // Gera matriz visual determinística estilizada em SVG (sem depender de API externa)
  const cells = 21;
  let hash = 2166136261;
  for (let i = 0; i < texto.length; i++) {
    hash ^= texto.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  const isFinder = (r, c) =>
    (r < 7 && c < 7) || (r < 7 && c >= cells - 7) || (r >= cells - 7 && c < 7);

  const finderFilled = (r, c) => {
    const lr = r >= cells - 7 ? r - (cells - 7) : r;
    const lc = c >= cells - 7 ? c - (cells - 7) : c;
    return (
      lr === 0 ||
      lr === 6 ||
      lc === 0 ||
      lc === 6 ||
      (lr >= 2 && lr <= 4 && lc >= 2 && lc <= 4)
    );
  };

  let rects = "";
  for (let r = 0; r < cells; r++) {
    for (let c = 0; c < cells; c++) {
      let ativo = false;
      if (isFinder(r, c)) {
        ativo = finderFilled(r, c);
      } else {
        const seed = (hash ^ (r * 73856093) ^ (c * 19349663) ^ texto.charCodeAt((r * cells + c) % texto.length)) >>> 0;
        ativo = (seed % 3) === 0;
      }
      if (ativo) {
        rects += `<rect x="${c + 2}" y="${r + 2}" width="1" height="1" fill="${cor}" />`;
      }
    }
  }

  const total = cells + 4;
  return `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${tamanho}" height="${tamanho}" viewBox="0 0 ${total} ${total}"><rect width="${total}" height="${total}" rx="2" fill="#ffffff"/>${rects}</svg>`
  )}`;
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
