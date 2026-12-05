import { supabase, normalizarCodigoPlano, PLANOS_HORACERTA } from "../config/supabase.js";
import { obterLimitesDiaIso, obterLimitesMesIso } from "../utils/agenda.js";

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

function limparTexto(valor, maxLen = 160) {
  return String(valor ?? "").trim().slice(0, maxLen);
}

function normalizarUnidade(unidade) {
  if (!unidade) return null;
  const planoCodigo = normalizarCodigoPlano(unidade.plano_faixa);
  const planoObj = PLANOS_HORACERTA[planoCodigo];
  const ativoFlag = unidade.ativo !== false;
  const statusLimpo =
    ativoFlag && String(unidade.status_assinatura || "ativo").toLowerCase() === "ativo"
      ? "ativo"
      : "bloqueado";

  return {
    ...unidade,
    plano_faixa: planoCodigo,
    max_pessoas: Number(unidade.max_pessoas) || planoObj.maxPessoas,
    valor_mensal: Number(unidade.valor_mensal) || planoObj.valorMensal,
    ativo: ativoFlag,
    status_assinatura: statusLimpo
  };
}

export async function buscarUnidadePorSlug(slug) {
  if (!supabase || !slug) return null;
  const slugLimpo = limparTexto(slug, 80).toLowerCase();
  const { data, error } = await supabase
    .from("unidades")
    .select("*")
    .eq("slug", slugLimpo)
    .eq("ativo", true)
    .single();
  if (error) throw error;
  return normalizarUnidade(data);
}

export async function atualizarEstilizacaoUnidade(unidadeId, dados) {
  exigirUnidadeValida(unidadeId);
  const payload = {};

  if ("nome" in dados) payload.nome = limparTexto(dados.nome, 100);
  if ("email_titular" in dados) {
    payload.email_titular = dados.email_titular ? limparTexto(dados.email_titular, 120) : null;
  }
  if ("cor_primaria" in dados) payload.cor_primaria = limparTexto(dados.cor_primaria, 20);
  if ("cor_destaque" in dados) payload.cor_destaque = limparTexto(dados.cor_destaque, 20);
  if ("cor_travada" in dados) payload.cor_travada = Boolean(dados.cor_travada);
  if ("logo_svg_data" in dados) payload.logo_svg_data = dados.logo_svg_data || null;
  if ("status_assinatura" in dados) {
    payload.status_assinatura = dados.status_assinatura === "ativo" ? "ativo" : "bloqueado";
  }
  if ("plano_faixa" in dados) {
    const planoCodigo = normalizarCodigoPlano(dados.plano_faixa);
    const planoObj = PLANOS_HORACERTA[planoCodigo];
    payload.plano_faixa = planoCodigo;
    payload.max_pessoas = planoObj.maxPessoas;
    payload.valor_mensal = planoObj.valorMensal;
  }

  const { data, error } = await supabase
    .from("unidades")
    .update(payload)
    .eq("id", unidadeId)
    .select("*")
    .single();
  if (error) throw error;
  return normalizarUnidade({ ...data, ...payload });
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
  const categoriaLimpa = ["profissional", "caixa"].includes(
    String(dadosProfissional.categoria || "").toLowerCase()
  )
    ? String(dadosProfissional.categoria).toLowerCase()
    : "profissional";

  const { data, error } = await supabase
    .from("profissionais")
    .insert({
      nome: limparTexto(dadosProfissional.nome, 100),
      categoria: categoriaLimpa,
      especialidade: dadosProfissional.especialidade
        ? limparTexto(dadosProfissional.especialidade, 80)
        : null,
      codigo_link: dadosProfissional.codigo_link
        ? limparTexto(dadosProfissional.codigo_link, 60)
        : null,
      senha_acesso: dadosProfissional.senha_acesso
        ? limparTexto(dadosProfissional.senha_acesso, 40)
        : null,
      ativo: dadosProfissional.ativo !== false,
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
  const idEvento =
    payload.id_evento ||
    (typeof crypto !== "undefined" && crypto.randomUUID
      ? `hc-ag-${crypto.randomUUID()}`
      : `hc-ag-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);

  const servicosIds = Array.isArray(payload.servicos_ids) ? payload.servicos_ids : [];

  const { data, error } = await supabase.rpc("hc_criar_solicitacao_cliente", {
    p_unidade_id: unidadeId,
    p_profissional_id: payload.profissional_id || null,
    p_cliente_nome: limparTexto(payload.cliente_nome, 120),
    p_cliente_contato: payload.cliente_contato
      ? limparTexto(payload.cliente_contato, 60)
      : null,
    p_servicos_ids: servicosIds,
    p_data_hora_inicio: payload.data_hora_inicio,
    p_origem: limparTexto(payload.origem || "link_cliente", 40),
    p_id_evento: idEvento
  });

  if (error) throw error;
  const linha = Array.isArray(data) ? data[0] : data;
  return {
    ...(linha || {}),
    id_evento: idEvento
  };
}

export async function registrarFechamentoCaixaUnidade(unidadeId, registro) {
  if (!supabase || !unidadeId || unidadeId === "demo") return null;
  try {
    const idEvento =
      registro.id_evento ||
      `hc-cx-${unidadeId}-${registro.data_referencia}-${Date.now()}`;

    const { data, error } = await supabase
      .from("fechamentos_caixa")
      .upsert(
        {
          unidade_id: unidadeId,
          ...registro,
          id_evento: idEvento
        },
        { onConflict: "id_evento", ignoreDuplicates: true }
      )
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
