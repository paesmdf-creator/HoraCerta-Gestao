import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const PARAMETROS_URL = new URLSearchParams(window.location.search);

const SUPABASE_URL =
  window.__HORACERTA_ENV__?.SUPABASE_URL ||
  PARAMETROS_URL.get("sb_url") ||
  "https://mvilkhhjldjiimficdec.supabase.co";

const SUPABASE_PUBLISHABLE_KEY =
  window.__HORACERTA_ENV__?.SUPABASE_PUBLISHABLE_KEY ||
  PARAMETROS_URL.get("sb_key") ||
  "sb_publishable_xwdsFxSCzEtY2cnxPxTL5g_b9Iu3_D2";

export const supabase =
  SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY
    ? createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY)
    : null;

export const PLANOS_HORACERTA = {
  "1_a_2": {
    codigo: "1_a_2",
    label: "1 a 2 pessoas",
    valorMensal: 49.9,
    carenciaMeses: 6,
    maxProfissionais: 2,
    destaque: "Ideal para autônomo ou dupla",
    itens: [
      "Link de agendamento futuro com cálculo automático de tempo e valor",
      "Planilha de horários com confirmação/recusa e alerta sonoro",
      "Link e QR Code individual + envio direto de retorno no WhatsApp"
    ]
  },
  ate_5: {
    codigo: "ate_5",
    label: "Até 5 membros",
    valorMensal: 89.9,
    carenciaMeses: 6,
    maxProfissionais: 5,
    destaque: "Para pequenas equipes e estúdios",
    itens: [
      "Tudo do plano 1 a 2 pessoas para até 5 profissionais ativos",
      "Login/PIN individual para cada funcionário cadastrado",
      "Gráfico financeiro diário/mensal e fechamento de caixa"
    ]
  },
  acima_5: {
    codigo: "acima_5",
    label: "Mais de 5 membros",
    valorMensal: 139.9,
    carenciaMeses: 6,
    maxProfissionais: 999,
    destaque: "Para operações maiores com múltiplos atendentes",
    itens: [
      "Equipe expandida acima de 5 membros com links e QR Codes individuais",
      "Relatórios consolidados de fechamento diário e mensal",
      "Gestão completa de agenda, insumos e identidade visual travada"
    ]
  }
};
