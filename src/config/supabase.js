import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

const SUPABASE_URL = "https://blnrlwqazfvtbtqbadnd.supabase.co";
const SUPABASE_ANON_KEY = "SUA_ANON_KEY_DO_PROJETO_blnrlwqazfvtbtqbadnd";

export const supabase =
  SUPABASE_URL &&
  SUPABASE_ANON_KEY &&
  !SUPABASE_ANON_KEY.includes("SUA_ANON_KEY_DO_PROJETO")
    ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
    : null;

export const PLANOS_HORACERTA = {
  "1_pessoa": {
    codigo: "1_pessoa",
    label: "1 pessoa",
    maxPessoas: 1,
    valorMensal: 49.9,
    permiteEquipe: false,
    destaque: "Essencial",
    itens: [
      "Agenda online para clientes",
      "Controle financeiro diário e mensal",
      "Gestão de insumos e divulgação"
    ]
  },
  "ate_5_pessoas": {
    codigo: "ate_5_pessoas",
    label: "Até 5 pessoas",
    maxPessoas: 5,
    valorMensal: 99.9,
    permiteEquipe: true,
    destaque: "Equipe",
    itens: [
      "Tudo do plano individual",
      "Cadastro de equipe (Profissional e Caixa)",
      "Senha individual e QR Code por profissional"
    ]
  },
  "ate_12_pessoas": {
    codigo: "ate_12_pessoas",
    label: "Até 12 pessoas",
    maxPessoas: 12,
    valorMensal: 179.9,
    permiteEquipe: true,
    destaque: "Operação Ampliada",
    itens: [
      "Tudo do plano Até 5 pessoas",
      "Maior capacidade de equipe ativa",
      "Fechamento de caixa e relatórios completos"
    ]
  }
};

export function normalizarCodigoPlano(codigo) {
  const limpo = String(codigo || "").trim().toLowerCase();
  if (PLANOS_HORACERTA[limpo]) return limpo;
  if (limpo.includes("12")) return "ate_12_pessoas";
  if (limpo.includes("5") || limpo.includes("equipe")) return "ate_5_pessoas";
  return "1_pessoa";
}
