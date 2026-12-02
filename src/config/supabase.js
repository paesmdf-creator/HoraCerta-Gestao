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
  "1_a_2": { label: "1 a 2 pessoas", valorMensal: 49.9, carenciaMeses: 6 },
  ate_5: { label: "Até 5 membros", valorMensal: 89.9, carenciaMeses: 6 },
  acima_5: { label: "Mais de 5 membros", valorMensal: 139.9, carenciaMeses: 6 }
};
