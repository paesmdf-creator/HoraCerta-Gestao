import { supabase, normalizarCodigoPlano, PLANOS_HORACERTA } from "../config/supabase.js";
import { obterDataLocalIso, obterLimitesDiaIso, obterLimitesMesIso } from "../utils/agenda.js";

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

export function calcularDiasRestantes(dataVencimentoIso) {
  if (!dataVencimentoIso) return null;
  const hojeStr = obterDataLocalIso(new Date());
  const vencStr = String(dataVencimentoIso).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(vencStr)) return null;

  const [a1, m1, d1] = hojeStr.split("-").map(Number);
  const [a2, m2, d2] = vencStr.split("-").map(Number);
  const utcHoje = Date.UTC(a1, m1 - 1, d1);
  const utcVenc = Date.UTC(a2, m2 - 1, d2);
  return Math.round((utcVenc - utcHoje) / 86400000);
}

function normalizarUnidade(unidade) {
  if (!unidade) return null;
  const planoCodigo = normalizarCodigoPlano(unidade.plano_faixa);
  const planoObj = PLANOS_HORACERTA[planoCodigo] || PLANOS_HORACERTA["1_pessoa"];
  const ativoFlag = unidade.ativo !== false;
  const diasRestantes = calcularDiasRestantes(unidade.data_vencimento);
  const vencido = typeof diasRestantes === "number" && diasRestantes < 0;
  const statusBase = String(unidade.status_assinatura || "ativo").toLowerCase();
  const statusLimpo =
    ativoFlag && !vencido && statusBase === "ativo" ? "ativo" : "bloqueado";

  return {
    ...unidade,
    plano_faixa: planoCodigo,
    max_pessoas: Number(unidade.max_pessoas) || planoObj.maxPessoas,
    valor_mensal: Number(unidade.valor_mensal) || planoObj.valorMensal,
    data_vencimento: unidade.data_vencimento ? String(unidade.data_vencimento).slice(0, 10) : null,
    dias_restantes: diasRestantes,
    vencido,
    ativo: ativoFlag,
    status_assinatura: statusLimpo
  };
}

export async function verificarAdminMasterAtivo() {
  if (!supabase) return { autorizado: false, email: "" };
  const { data: sessaoData, error: userErr } = await supabase.auth.getUser();
  const userAuth = sessaoData?.user || null;
  if (userErr || !userAuth?.email) {
    return { autorizado: false, email: "" };
  }
  const { data: ehMaster, error: rpcErr } = await supabase.rpc("hc_eh_admin_master");
  if (rpcErr || !ehMaster) {
    return { autorizado: false, email: userAuth.email };
  }
  return { autorizado: true, email: userAuth.email };
}

export async function buscarUnidadePorSlug(slug) {
  if (!supabase || !slug) return null;
  const slugLimpo = limparTexto(slug, 80).toLowerCase();

  const { data, error } = await supabase
    .from("unidades")
    .select("*")
    .eq("slug", slugLimpo)
    .eq("ativo", true)
    .limit(1);

  if (error) throw error;
  const linha = Array.isArray(data) ? data[0] : data;
  return normalizarUnidade(linha || null);
}

export async function listarUnidadesAdmin() {
  if (!supabase) return [];
  const check = await verificarAdminMasterAtivo();
  if (!check.autorizado) {
    throw new Error("Acesso restrito ao Admin Master autenticado.");
  }
  const { data, error } = await supabase
    .from("unidades")
    .select("*")
    .order("nome");
  if (error) throw error;
  return (data || []).map(normalizarUnidade);
}

export async function criarUnidadeAdmin(dados) {
  if (!supabase) throw new Error("Supabase não configurado.");
  const check = await verificarAdminMasterAtivo();
  if (!check.autorizado) {
    throw new Error("Acesso restrito ao Admin Master autenticado.");
  }

  const slugLimpo = limparTexto(dados.slug, 80)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/(^-|-$)/g, "");

  if (!slugLimpo) throw new Error("Slug da unidade inválido.");

  const planoCodigo = normalizarCodigoPlano(dados.plano_faixa);
  const planoObj = PLANOS_HORACERTA[planoCodigo] || PLANOS_HORACERTA["1_pessoa"];

  const payload = {
    nome: limparTexto(dados.nome, 100),
    slug: slugLimpo,
    email_titular: dados.email_titular ? limparTexto(dados.email_titular, 120).toLowerCase() : null,
    plano_faixa: planoCodigo,
    max_pessoas: planoObj.maxPessoas,
    valor_mensal: planoObj.valorMensal,
    status_assinatura: dados.status_assinatura === "bloqueado" ? "bloqueado" : "ativo",
    data_vencimento: dados.data_vencimento || null,
    ativo: dados.ativo !== false,
    cor_primaria: "#0f4c5c",
    cor_destaque: "#15803d"
  };

  const { data, error } = await supabase
    .from("unidades")
    .insert(payload)
    .select("*")
    .maybeSingle();
  if (error) throw error;
  return normalizarUnidade(data);
}

export async function atualizarEstilizacaoUnidade(unidadeId, dados) {
  exigirUnidadeValida(unidadeId);
  const payload = {};

  if ("nome" in dados) payload.nome = limparTexto(dados.nome, 100);
  if ("email_titular" in dados) {
    payload.email_titular = dados.email_titular
      ? limparTexto(dados.email_titular, 120).toLowerCase()
      : null;
  }
  if ("cor_primaria" in dados) payload.cor_primaria = limparTexto(dados.cor_primaria, 20);
  if ("cor_destaque" in dados) payload.cor_destaque = limparTexto(dados.cor_destaque, 20);
  if ("cor_travada" in dados) payload.cor_travada = Boolean(dados.cor_travada);
  if ("logo_svg_data" in dados) payload.logo_svg_data = dados.logo_svg_data || null;
  if ("ativo" in dados) payload.ativo = Boolean(dados.ativo);
  if ("data_vencimento" in dados) {
    payload.data_vencimento = dados.data_vencimento
      ? String(dados.data_vencimento).slice(0, 10)
      : null;
  }
  if ("status_assinatura" in dados) {
    payload.status_assinatura = dados.status_assinatura === "ativo" ? "ativo" : "bloqueado";
  }
  if ("plano_faixa" in dados) {
    const planoCodigo = normalizarCodigoPlano(dados.plano_faixa);
    const planoObj = PLANOS_HORACERTA[planoCodigo] || PLANOS_HORACERTA["1_pessoa"];
    payload.plano_faixa = planoCodigo;
    payload.max_pessoas = planoObj.maxPessoas;
    payload.valor_mensal = planoObj.valorMensal;
  }

  const { data, error } = await supabase
    .from("unidades")
    .update(payload)
    .eq("id", unidadeId)
    .select("*")
    .maybeSingle();
  if (error) throw error;
  return normalizarUnidade(data);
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
    .select("id, nome, categoria, especialidade, codigo_link, ativo, unidade_id")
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

  const senhaLimpa = String(dadosProfissional.senha_acesso || "").trim();
  if (!senhaLimpa) {
    throw new Error("Senha individual obrigatória para cadastrar funcionário.");
  }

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
      senha_acesso: null,
      ativo: dadosProfissional.ativo !== false,
      unidade_id: unidadeId
    })
    .select("id, nome, categoria, especialidade, codigo_link, ativo, unidade_id")
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Falha ao inserir profissional.");

  const { data: okSenha, error: erroSenha } = await supabase.rpc(
    "hc_definir_senha_funcionario",
    {
      p_unidade_id: String(unidadeId),
      p_profissional_id: String(data.id),
      p_nova_senha: senhaLimpa
    }
  );
  if (erroSenha) throw erroSenha;
  if (!okSenha) throw new Error("Falha ao gravar hash da senha do funcionário.");

  return data;
}

export async function definirSenhaFuncionarioUnidade(unidadeId, profissionalId, novaSenha) {
  exigirUnidadeValida(unidadeId);
  const senhaLimpa = String(novaSenha || "").trim();
  if (!senhaLimpa) throw new Error("Informe a nova senha.");

  const { data, error } = await supabase.rpc("hc_definir_senha_funcionario", {
    p_unidade_id: String(unidadeId),
    p_profissional_id: String(profissionalId),
    p_nova_senha: senhaLimpa
  });
  if (error) throw error;
  if (!data) throw new Error("Não foi possível atualizar a senha.");
  return true;
}

export async function validarSenhaFuncionarioUnidade(unidadeId, profissionalId, senha) {
  exigirUnidadeValida(unidadeId);
  const { data, error } = await supabase.rpc("hc_validar_senha_funcionario", {
    p_unidade_id: String(unidadeId),
    p_profissional_id: String(profissionalId),
    p_senha: String(senha || "")
  });
  if (error) throw error;
  const linha = Array.isArray(data) ? data[0] : data;
  return linha || { valido: false };
}

export async function atualizarStatusProfissionalUnidade(unidadeId, profissionalId, ativo) {
  exigirUnidadeValida(unidadeId);
  const { data, error } = await supabase
    .from("profissionais")
    .update({ ativo: Boolean(ativo) })
    .eq("id", profissionalId)
    .eq("unidade_id", unidadeId)
    .select("id, nome, categoria, especialidade, codigo_link, ativo, unidade_id")
    .maybeSingle();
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
    .maybeSingle();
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
    p_unidade_id: String(unidadeId),
    p_profissional_id: payload.profissional_id ? String(payload.profissional_id) : null,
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
  exigirUnidadeValida(unidadeId);
  const idEvento =
    registro.id_evento ||
    `hc-cx-${unidadeId}-${registro.data_referencia}`;

  const { data, error } = await supabase
    .from("fechamentos_caixa")
    .upsert(
      {
        unidade_id: unidadeId,
        data_referencia: registro.data_referencia,
        valor_concluido: numeroSeguro(registro.valor_concluido, 0),
        valor_previsto: numeroSeguro(registro.valor_previsto, 0),
        total_atendimentos: Math.max(0, Math.floor(numeroSeguro(registro.total_atendimentos, 0))),
        responsavel: limparTexto(registro.responsavel || "Operação", 120),
        id_evento: idEvento,
        criado_em: registro.criado_em || new Date().toISOString()
      },
      { onConflict: "id_evento", ignoreDuplicates: true }
    )
    .select("*")
    .maybeSingle();

  if (error) throw error;
  if (data) return data;

  const { data: existente, error: erroBusca } = await supabase
    .from("fechamentos_caixa")
    .select("*")
    .eq("unidade_id", unidadeId)
    .eq("id_evento", idEvento)
    .maybeSingle();
  if (erroBusca) throw erroBusca;
  return existente;
}

export async function listarFechamentosCaixaUnidade(unidadeId) {
  if (!supabase || !unidadeId || unidadeId === "demo") return [];
  const { data, error } = await supabase
    .from("fechamentos_caixa")
    .select("*")
    .eq("unidade_id", unidadeId)
    .order("criado_em", { ascending: false })
    .limit(10);
  if (error) throw error;
  return data || [];
}

export async function listarInsumos(unidadeId) {
  if (!supabase || !unidadeId || unidadeId === "demo") return [];
  const { data, error } = await supabase
    .from("insumos")
    .select("*")
    .eq("unidade_id", String(unidadeId))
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
    .eq("unidade_id", String(unidadeId))
    .maybeSingle();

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
    .eq("unidade_id", String(unidadeId))
    .select("*")
    .maybeSingle();
  if (error) throw error;
  return data;
}
