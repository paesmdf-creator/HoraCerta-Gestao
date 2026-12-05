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
    ? createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
        auth: {
          persistSession: true,
          autoRefreshToken: true
        }
      })
    : null;

export const PLANOS_HORACERTA = {
  "1_pessoa": {
    codigo: "1_pessoa",
    label: "1 pessoa",
    maxPessoas: 1,
    valorMensal: 49.9,
    permiteEquipe: false,
    destaque: "Plano Individual",
    itens: [
      "Link de agendamento futuro com cálculo automático de tempo e valor",
      "Planilha de horários com confirmação/recusa e alerta sonoro",
      "Link e QR Code de retorno direto no WhatsApp"
    ]
  },
  "2_pessoas": {
    codigo: "2_pessoas",
    label: "2 pessoas",
    maxPessoas: 2,
    valorMensal: 79.9,
    permiteEquipe: false,
    destaque: "Plano Dupla",
    itens: [
      "Tudo do plano 1 pessoa para até 2 atendimentos simultâneos",
      "Financeiro diário e mensal com fechamento de caixa",
      "Identidade visual personalizada da unidade"
    ]
  },
  ate_5_pessoas: {
    codigo: "ate_5_pessoas",
    label: "Até 5 pessoas",
    maxPessoas: 5,
    valorMensal: 119.9,
    permiteEquipe: true,
    destaque: "Equipe até 5 pessoas",
    itens: [
      "Cadastro de funcionários com categorias (Profissional e Caixa)",
      "Senha individual para acesso por funcionário",
      "QR Code e link de retorno por profissional"
    ]
  },
  ate_12_pessoas: {
    codigo: "ate_12_pessoas",
    label: "Até 12 pessoas",
    maxPessoas: 12,
    valorMensal: 159.9,
    permiteEquipe: true,
    destaque: "Equipe até 12 pessoas",
    itens: [
      "Tudo do plano até 5 pessoas expandido para até 12 pessoas",
      "Gestão completa de categorias (Profissional e Caixa) e senhas individuais",
      "Fechamento de caixa, gráficos e controle de insumos"
    ]
  }
};

export function normalizarCodigoPlano(codigo) {
  const c = String(codigo || "").trim();
  if (PLANOS_HORACERTA[c]) return c;
  if (c === "1_a_2") return "1_pessoa";
  if (c === "ate_5") return "ate_5_pessoas";
  if (c === "acima_5") return "ate_12_pessoas";
  return "1_pessoa";
}
