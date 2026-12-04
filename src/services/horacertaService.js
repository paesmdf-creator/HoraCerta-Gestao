import { supabase } from "../config/supabase.js";
import { obterLimitesDiaIso, obterLimitesMesIso } from "../utils/agenda.js";

const CARENCIA_PADRAO_MESES = 6;
const CAMPOS_ASSINATURA_OPCIONAIS = [
  "data_vencimento",
  "status_assinatura",
  "bloqueado_por_atraso",
  "data_inicio_ciclo"
];

function exigirUnidadeValida(unidadeId) {
  if (!supabase) throw new Error("Supabase não configurado.");
  if (!unidadeId || String(unidadeId).trim() === "" || unidadeId === "demo") {
    throw new Error("Unidade multi-tenant inválida ou não carregada.");
  }
}

function numeroSeguro(valor, padrao = 0) {
  const n = Number(valor);
  return Number.isFinite(n) ? n : padrao;
}

function normalizarUnidadeAssinatura(unidade) {
  if (!unidade) return null;
  const carenciaNum = Number(unidade.carencia_meses);
  return {
    ...unidade,
    carencia_meses: Number.isFinite(carenciaNum) && carenciaNum >= 0 ? carenciaNum : CARENCIA_PADRAO_MESES,
    status_assinatura: unidade.status_assinatura || "ativo",
    bloqueado_por_atraso: Boolean(unidade.bloqueado_por_atraso)
  };
}

function removerCamposAssinaturaOpcionais(payload = {}) {
  const copia = { ...payload };
  for (const campo of CAMPOS_ASSINATURA_OPCIONAIS) {
    delete copia[campo];
  }
  return copia;
}

export async function buscarUnidadePorSlug(slug) {
  if (!supabase || !slug) return null;
  const { data, error } = await supabase
    .from("unidades")
    .select("*")
    .eq("slug", String(slug).trim())
    .eq("ativo", true)
    .single();
  if (error) throw error;
  return normalizarUnidadeAssinatura(data);
}

export async function atualizarEstilizacaoUnidade(unidadeId, dados) {
  exigirUnidadeValida(unidadeId);
  const payload = { ...dados };

  if ("carencia_meses" in payload) {
    const c = Number(payload.carencia_meses);
    payload.carencia_meses = Number.isFinite(c) && c >= 0 ? c : CARENCIA_PADRAO_MESES;
  }

  let { data, error } = await supabase
    .from("unidades")
    .update(payload)
    .eq("id", unidadeId)
    .select("*")
    .single();

  if (error && CAMPOS_ASSINATURA_OPCIONAIS.some((c) => c in payload)) {
    const payloadSemOpcionais = removerCamposAssinaturaOpcionais(payload);
    const retry = await supabase
      .from("unidades")
      .update(payloadSemOpcionais)
      .eq("id", unidadeId)
      .select("*")
      .single();

    if (!retry.error) {
      return normalizarUnidadeAssinatura({
        ...retry.data,
        ...payload
      });
    }
    throw retry.error;
  }

  if (error) throw error;
  return normalizarUnidadeAssinatura({
    ...data,
    ...payload
  });
}

export async function listarServicosAtivos(unidadeId) {
  if (!supabase || !unidadeId || unidadeId === "demo") return [];
  const { data, error } = await supabase
    .from("servicos")
    .select("*")
    .eq("unidade_id", unidadeId)
    .eq("ativo", true)
    .order("nome");
  if (error) throw error;
  return data || [];
}

export async function listarProfissionaisUnidade(unidadeId, apenasAtivos = true) {
  if (!supabase || !unidadeId || unidadeId === "demo") return [];
  let query = supabase
    .from("profissionais")
    .select("*")
    .eq("unidade_id", unidadeId);

  if (apenasAtivos) {
    query = query.eq("ativo", true);
  }

  const { data, error } = await query.order("nome");
  if (error) throw error;
  return data || [];
}

export async function inserirProfissionalUnidade(unidadeId, dadosProfissional) {
  exigirUnidadeValida(unidadeId);
  const { data, error } = await supabase
    .from("profissionais")
    .insert({
      ...dadosProfissional,
      unidade_id: unidadeId
    })
    .select("*")
    .single();
  if (error) throw error;
  return data;
}

export async function atualizarStatusProfissionalUnidade(unidadeId, profissionalId, ativo) {
  exigirUnidadeValida(unidadeId);
  const { data, error } = await supabase
    .from("profissionais")
    .update({ ativo: Boolean(ativo) })
    .eq("id", profissionalId)
    .eq("unidade_id", unidadeId)
    .select("*")
    .single();
  if (error) throw error;
  return data;
}

export async function listarAgendamentosDia(unidadeId, dataIso) {
  if (!supabase || !unidadeId || unidadeId === "demo") return [];
  const { inicioIso, fimIso } = obterLimitesDiaIso(dataIso);
  const { data, error } = await supabase
    .from("agendamentos")
    .select("*")
    .eq("unidade_id", unidadeId)
    .gte("data_hora_inicio", inicioIso)
    .lte("data_hora_inicio", fimIso)
    .order("data_hora_inicio");
  if (error) throw error;
  return data || [];
}

export async function listarAgendamentosMes(unidadeId, anoMes) {
  if (!supabase || !unidadeId || unidadeId === "demo") return [];
  const { inicioIso, fimIso } = obterLimitesMesIso(anoMes);
  const { data, error } = await supabase
    .from("agendamentos")
    .select("*")
    .eq("unidade_id", unidadeId)
    .gte("data_hora_inicio", inicioIso)
    .lte("data_hora_inicio", fimIso)
    .order("data_hora_inicio");
  if (error) throw error;
  return data || [];
}

export async function atualizarStatusAgendamentoUnidade(unidadeId, agendamentoId, statusInterno) {
  exigirUnidadeValida(unidadeId);
  const permitidos = ["solicitado", "confirmado", "concluido", "cancelado"];
  if (!permitidos.includes(statusInterno)) {
    throw new Error("Status de agendamento inválido.");
  }
  const { data, error } = await supabase
    .from("agendamentos")
    .update({ status_interno: statusInterno })
    .eq("id", agendamentoId)
    .eq("unidade_id", unidadeId)
    .select("*")
    .single();
  if (error) throw error;
  return data;
}

export async function criarSolicitacaoCliente(unidadeId, payload) {
  exigirUnidadeValida(unidadeId);
  const { data, error } = await supabase
    .from("agendamentos")
    .insert({
      ...payload,
      unidade_id: unidadeId,
      status_interno: "solicitado"
    })
    .select("id, data_hora_inicio, duracao_total_minutos, valor_total, servicos_resumo")
    .single();
  if (error) throw error;
  return data;
}

export async function registrarFechamentoCaixaUnidade(unidadeId, registro) {
  if (!supabase || !unidadeId || unidadeId === "demo") return null;
  try {
    const { data, error } = await supabase
      .from("fechamentos_caixa")
      .insert({
        unidade_id: unidadeId,
        ...registro
      })
      .select("*")
      .single();
    if (error) return null;
    return data;
  } catch {
    return null;
  }
}

export async function listarFechamentosCaixaUnidade(unidadeId) {
  if (!supabase || !unidadeId || unidadeId === "demo") return [];
  try {
    const { data, error } = await supabase
      .from("fechamentos_caixa")
      .select("*")
      .eq("unidade_id", unidadeId)
      .order("criado_em", { ascending: false })
      .limit(10);
    if (error) return [];
    return data || [];
  } catch {
    return [];
  }
}

export async function listarInsumos(unidadeId) {
  if (!supabase || !unidadeId || unidadeId === "demo") return [];
  const { data, error } = await supabase
    .from("insumos")
    .select("*")
    .eq("loja_id", String(unidadeId))
    .order("nome");
  if (error) throw error;
  return data || [];
}

export async function atualizarQuantidadeInsumo(unidadeId, insumoId, novoSaldo) {
  exigirUnidadeValida(unidadeId);
  if (!insumoId) throw new Error("Insumo inválido.");

  const saldoLimpo = Math.max(0, numeroSeguro(novoSaldo, 0));

  const { data: atualRow, error: erroLeitura } = await supabase
    .from("insumos")
    .select("saldo, consumido")
    .eq("id", String(insumoId))
    .eq("loja_id", String(unidadeId))
    .single();

  if (erroLeitura) throw erroLeitura;

  const saldoAnterior = numeroSeguro(atualRow?.saldo, saldoLimpo + 1);
  const deltaBaixado = Math.max(0, saldoAnterior - saldoLimpo);
  const consumidoAtual = numeroSeguro(atualRow?.consumido, 0);

  const { data, error } = await supabase
    .from("insumos")
    .update({
      saldo: saldoLimpo,
      consumido: consumidoAtual + deltaBaixado,
      atualizado_em: new Date().toISOString()
    })
    .eq("id", String(insumoId))
    .eq("loja_id", String(unidadeId))
    .select("*")
    .single();
  if (error) throw error;
  return data;
}
