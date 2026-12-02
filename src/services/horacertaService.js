import { supabase } from "../config/supabase.js";

export async function buscarUnidadePorSlug(slug) {
  if (!supabase || !slug) return null;
  const { data, error } = await supabase
    .from("unidades")
    .select("*")
    .eq("slug", slug)
    .single();
  if (error) throw error;
  return data;
}

export async function atualizarEstilizacaoUnidade(unidadeId, dados) {
  if (!supabase || !unidadeId) throw new Error("Supabase ou unidade não informada.");
  const { data, error } = await supabase
    .from("unidades")
    .update(dados)
    .eq("id", unidadeId)
    .select("*")
    .single();
  if (error) throw error;
  return data;
}

export async function listarServicosAtivos(unidadeId) {
  if (!supabase || !unidadeId) return [];
  const { data, error } = await supabase
    .from("servicos")
    .select("*")
    .eq("unidade_id", unidadeId)
    .eq("ativo", true)
    .order("nome");
  if (error) throw error;
  return data || [];
}

export async function listarProfissionaisAtivos(unidadeId) {
  if (!supabase || !unidadeId) return [];
  const { data, error } = await supabase
    .from("profissionais")
    .select("*")
    .eq("unidade_id", unidadeId)
    .eq("ativo", true)
    .order("nome");
  if (error) throw error;
  return data || [];
}

export async function listarAgendamentosDia(unidadeId, dataIso) {
  if (!supabase || !unidadeId) return [];
  const inicio = `${dataIso}T00:00:00.000Z`;
  const fim = `${dataIso}T23:59:59.999Z`;
  const { data, error } = await supabase
    .from("agendamentos")
    .select("*")
    .eq("unidade_id", unidadeId)
    .gte("data_hora_inicio", inicio)
    .lte("data_hora_inicio", fim)
    .order("data_hora_inicio");
  if (error) throw error;
  return data || [];
}

export async function criarSolicitacaoCliente(payload) {
  if (!supabase) throw new Error("Supabase não configurado.");
  const { data, error } = await supabase
    .from("agendamentos")
    .insert({
      ...payload,
      status_interno: "solicitado"
    })
    .select("id, data_hora_inicio, duracao_total_minutos, valor_total, servicos_resumo")
    .single();
  if (error) throw error;
  return data;
}

export async function listarInsumos(unidadeId) {
  if (!supabase || !unidadeId) return [];
  const { data, error } = await supabase
    .from("insumos")
    .select("*")
    .eq("unidade_id", unidadeId)
    .order("nome");
  if (error) throw error;
  return data || [];
}

export async function atualizarQuantidadeInsumo(insumoId, novaQuantidade) {
  if (!supabase) throw new Error("Supabase não configurado.");
  const { data, error } = await supabase
    .from("insumos")
    .update({
      quantidade_atual: Math.max(0, Number(novaQuantidade)),
      atualizado_em: new Date().toISOString()
    })
    .eq("id", insumoId)
    .select("*")
    .single();
  if (error) throw error;
  return data;
}
