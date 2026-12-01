// Monta atalhos diretos de divulgação sem armazenar fotos pesadas no sistema
export function construirLinksDivulgacao(unidade, linkAgendamento) {
  const texto = encodeURIComponent(
    `Agende seu horário na ${unidade.nome} pelo link: ${linkAgendamento}`
  );

  const whatsapp = unidade.telefone_whatsapp
    ? `https://wa.me/${unidade.telefone_whatsapp.replace(/\D/g, "")}?text=${texto}`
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
