import { PLANOS_HORACERTA, supabase } from "./config/supabase.js";
import {
  calcularTotaisServicos,
  gerarBlocos30Min,
  horarioOcupado,
  obterDataLocalIso,
  tocarAlertaSolicitacao
} from "./utils/agenda.js";
import { aplicarTemaUnidade, gerarLogoDataUrl } from "./utils/branding.js";
import {
  construirLinksDivulgacao,
  construirLinkWhatsappRetorno,
  construirUrlBaseUnidade,
  gerarQrCodeDataUrl,
  gerarQrFallbackSvg
} from "./utils/divulgacao.js";
import {
  atualizarEstilizacaoUnidade,
  atualizarQuantidadeInsumo,
  atualizarStatusAgendamentoUnidade,
  atualizarStatusProfissionalUnidade,
  buscarUnidadePorSlug,
  criarSolicitacaoCliente,
  inserirProfissionalUnidade,
  listarAgendamentosDia,
  listarAgendamentosMes,
  listarFechamentosCaixaUnidade,
  listarInsumos,
  listarProfissionaisUnidade,
  listarServicosAtivos,
  registrarFechamentoCaixaUnidade
} from "./services/horacertaService.js";

const CARENCIA_PADRAO_MESES = 6;
const TOLERANCIA_ATRASO_DIAS = 5;

const params = new URLSearchParams(window.location.search);
const slugUnidade = (params.get("unidade") || "demo-unidade").trim();
const codigoAtendenteLink = (params.get("atendente") || "").trim();
const hojeIso = obterDataLocalIso(new Date());
const mesAtualIso = hojeIso.slice(0, 7);

const estado = {
  modoInterno: false,
  nivelAcesso: "visitante", // "visitante" | "funcionario" | "titular" | "adm"
  usuarioAutenticado: "",
  funcionarioLogado: null,
  erroLogin: "",
  abaInterna: "agenda", // "agenda" | "equipe" | "financeiro" | "estilo" | "planos" | "divulgacao" | "insumos"
  dataAgendamentoCliente: hojeIso,
  agendamentosClienteDia: [],
  ultimoLinkRetornoCliente: "",
  dataFiltroAgenda: hojeIso,
  profissionalFiltroAgenda: "todos",
  mesFiltroFinanceiro: mesAtualIso,
  agendamentosMes: [],
  fechamentosCaixa: [],
  qrCache: {},
  todosProfissionais: [],
  salvando: false,
  erroConexao: "",
  avisoSistema: "",
  unidade: {
    id: "demo",
    slug: slugUnidade,
    nome: "HoraCerta Gestão",
    email_titular: "",
    plano_faixa: "1_a_2",
    valor_mensal: 49.9,
    carencia_meses: CARENCIA_PADRAO_MESES,
    data_inicio_ciclo: hojeIso,
    data_vencimento: null,
    status_assinatura: "ativo",
    bloqueado_por_atraso: false,
    cor_primaria: "#0f4c5c",
    cor_destaque: "#15803d",
    cor_travada: false,
    logo_svg_data: null
  },
  servicos: [],
  profissionais: [],
  agendamentos: [],
  insumos: []
};

const root = document.getElementById("app-root");
const btnAlternarVisao = document.getElementById("btn-alternar-visao");
const btnInstalarApp = document.getElementById("btn-instalar-app");
let eventoInstalacao = null;
let canalRealtimeAgendamentos = null;

function escaparHtml(valor) {
  return String(valor ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function temAcessoAdm() {
  return estado.nivelAcesso === "adm" && Boolean(estado.usuarioAutenticado);
}

function parseDataSegura(valor) {
  if (!valor) return null;
  if (valor instanceof Date && !Number.isNaN(valor.getTime())) return valor;
  const texto = String(valor).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(texto)) {
    const [ano, mes, dia] = texto.split("-").map(Number);
    const d = new Date(ano, mes - 1, dia, 12, 0, 0, 0);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(texto);
  return Number.isNaN(d.getTime()) ? null : d;
}

function adicionarMesesData(dataBase, meses) {
  const base = parseDataSegura(dataBase) || new Date();
  const copia = new Date(base.getTime());
  copia.setMonth(copia.getMonth() + Number(meses || 0));
  return copia;
}

function diferencaDiasCorridos(dataVencimento, dataReferencia = new Date()) {
  const venc = parseDataSegura(dataVencimento);
  const ref = parseDataSegura(dataReferencia) || new Date();
  if (!venc) return 0;

  const inicioDiaVenc = new Date(venc.getFullYear(), venc.getMonth(), venc.getDate()).getTime();
  const inicioDiaRef = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate()).getTime();
  return Math.floor((inicioDiaRef - inicioDiaVenc) / 86400000);
}

function avaliarSituacaoAssinatura(unidade = {}) {
  const carenciaMeses = Number(unidade.carencia_meses ?? CARENCIA_PADRAO_MESES) || CARENCIA_PADRAO_MESES;
  const statusExplicitado = String(unidade.status_assinatura || "").toLowerCase();

  const inicioCiclo = parseDataSegura(
    unidade.data_inicio_ciclo || unidade.criado_em || unidade.created_at
  );
  const fimCarencia = inicioCiclo ? adicionarMesesData(inicioCiclo, carenciaMeses) : null;

  const dataVencimento = parseDataSegura(
    unidade.data_vencimento || unidade.vencimento_em || unidade.proximo_vencimento
  );

  const diasAtraso = dataVencimento ? diferencaDiasCorridos(dataVencimento, new Date()) : 0;
  const diasRestantesTolerancia = Math.max(0, TOLERANCIA_ATRASO_DIAS - diasAtraso);

  const bloqueioManual =
    Boolean(unidade.bloqueado_por_atraso) ||
    ["bloqueado", "suspenso", "inadimplente", "cancelado"].includes(statusExplicitado);

  if (bloqueioManual || diasAtraso > TOLERANCIA_ATRASO_DIAS) {
    return {
      situacao: "bloqueado",
      bloqueada: true,
      emTolerancia: false,
      carenciaMeses,
      fimCarencia,
      dataVencimento,
      diasAtraso: Math.max(diasAtraso, TOLERANCIA_ATRASO_DIAS + 1),
      diasRestantesTolerancia: 0,
      mensagem:
        diasAtraso > TOLERANCIA_ATRASO_DIAS
          ? `Assinatura em atraso há ${diasAtraso} dia(s) (tolerância de ${TOLERANCIA_ATRASO_DIAS} dias expirada). Acesso bloqueado até regularização.`
          : "Acesso bloqueado por pendência na assinatura. Regularize para retomar a operação."
    };
  }

  if (diasAtraso >= 1 && diasAtraso <= TOLERANCIA_ATRASO_DIAS) {
    return {
      situacao: "tolerancia",
      bloqueada: false,
      emTolerancia: true,
      carenciaMeses,
      fimCarencia,
      dataVencimento,
      diasAtraso,
      diasRestantesTolerancia,
      mensagem: `Atenção: vencimento há ${diasAtraso} dia(s). Janela de tolerância de ${TOLERANCIA_ATRASO_DIAS} dias ativa (${diasRestantesTolerancia} dia(s) restante(s) antes do bloqueio automático).`
    };
  }

  return {
    situacao: "em_dia",
    bloqueada: false,
    emTolerancia: false,
    carenciaMeses,
    fimCarencia,
    dataVencimento,
    diasAtraso: 0,
    diasRestantesTolerancia: TOLERANCIA_ATRASO_DIAS,
    mensagem: fimCarencia
      ? `Assinatura regular • Carência mínima: ${carenciaMeses} meses (até ${fimCarencia.toLocaleDateString("pt-BR")}).`
      : `Assinatura regular • Carência mínima: ${carenciaMeses} meses.`
  };
}

function exigirAssinaturaLiberada(msgCustomizada) {
  const info = avaliarSituacaoAssinatura(estado.unidade);
  if (!info.bloqueada || temAcessoAdm()) return true;
  estado.avisoSistema =
    msgCustomizada ||
    info.mensagem ||
    "Operação bloqueada por atraso na assinatura após o prazo de tolerância de 5 dias.";
  render();
  return false;
}

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  eventoInstalacao = e;
  if (btnInstalarApp) btnInstalarApp.classList.remove("oculto");
});

if (btnInstalarApp) {
  btnInstalarApp.addEventListener("click", async () => {
    if (!eventoInstalacao) return;
    eventoInstalacao.prompt();
    await eventoInstalacao.userChoice;
    eventoInstalacao = null;
    btnInstalarApp.classList.add("oculto");
  });
}

window.addEventListener("appinstalled", () => {
  eventoInstalacao = null;
  if (btnInstalarApp) btnInstalarApp.classList.add("oculto");
});

btnAlternarVisao.addEventListener("click", () => {
  estado.modoInterno = !estado.modoInterno;
  estado.erroLogin = "";
  btnAlternarVisao.textContent = estado.modoInterno ? "Visão do Cliente" : "Acesso Equipe / ADM";
  render();
});

function formatarMoeda(valor) {
  const num = Number(valor || 0);
  return `R$ ${(Number.isFinite(num) ? num : 0).toFixed(2).replace(".", ",")}`;
}

function formatarHoraLocal(isoString) {
  if (!isoString) return "--:--";
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return escaparHtml(String(isoString).slice(11, 16));
  return d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

function obterPlanoAtivo() {
  return PLANOS_HORACERTA[estado.unidade.plano_faixa] || PLANOS_HORACERTA["1_a_2"];
}

function obterPinesFuncionarios() {
  try {
    return JSON.parse(localStorage.getItem(`horacerta_pines_${estado.unidade.slug}`) || "{}");
  } catch {
    return {};
  }
}

function salvarPinFuncionario(profissionalId, pin) {
  const atual = obterPinesFuncionarios();
  atual[profissionalId] = String(pin).trim();
  localStorage.setItem(`horacerta_pines_${estado.unidade.slug}`, JSON.stringify(atual));
}

function obterFechamentosLocais() {
  try {
    return JSON.parse(
      localStorage.getItem(`horacerta_fechamentos_${estado.unidade.slug}`) || "[]"
    );
  } catch {
    return [];
  }
}

function salvarFechamentoLocal(item) {
  const atual = obterFechamentosLocais();
  atual.unshift(item);
  const limitado = atual.slice(0, 15);
  localStorage.setItem(
    `horacerta_fechamentos_${estado.unidade.slug}`,
    JSON.stringify(limitado)
  );
  return limitado;
}

async function prepararQrCodesVisiveis() {
  const cor = estado.unidade.cor_primaria || "#0f172a";
  const alvos = [construirUrlBaseUnidade(estado.unidade.slug)];

  if (estado.funcionarioLogado?.codigo_link) {
    alvos.push(
      construirUrlBaseUnidade(estado.unidade.slug, estado.funcionarioLogado.codigo_link)
    );
  }

  for (const prof of estado.todosProfissionais || []) {
    if (prof.codigo_link) {
      alvos.push(construirUrlBaseUnidade(estado.unidade.slug, prof.codigo_link));
    }
  }

  const unicos = [...new Set(alvos)];
  await Promise.all(
    unicos.map(async (link) => {
      const chave = `${link}__${cor}`;
      if (!estado.qrCache[chave]) {
        estado.qrCache[chave] = await gerarQrCodeDataUrl(link, 140, cor);
      }
    })
  );
}

function lerQrEmCache(link) {
  const cor = estado.unidade.cor_primaria || "#0f172a";
  const chave = `${link}__${cor}`;
  return estado.qrCache[chave] || gerarQrFallbackSvg(link, 140, cor);
}

function assinarRealtimeAgendamentos(unidadeId) {
  if (!supabase || !unidadeId || unidadeId === "demo") return;
  if (canalRealtimeAgendamentos) {
    supabase.removeChannel(canalRealtimeAgendamentos);
    canalRealtimeAgendamentos = null;
  }

  canalRealtimeAgendamentos = supabase
    .channel(`agendamentos-unidade-${unidadeId}`)
    .on(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: "hc_agendamentos",
        filter: `loja_id=eq.${unidadeId}`
      },
      async (payload) => {
        if (String(payload?.new?.loja_id) !== String(unidadeId)) return;
        tocarAlertaSolicitacao();
        const clienteNome = payload?.new?.cliente_nome || "Cliente";
        estado.avisoSistema = `Nova solicitação prévia de ${clienteNome}! Confirme ou recuse na planilha.`;
        try {
          [estado.agendamentos, estado.agendamentosClienteDia, estado.agendamentosMes] =
            await Promise.all([
              listarAgendamentosDia(unidadeId, estado.dataFiltroAgenda),
              listarAgendamentosDia(unidadeId, estado.dataAgendamentoCliente),
              listarAgendamentosMes(unidadeId, estado.mesFiltroFinanceiro)
            ]);
        } catch {
          // Mantém o estado atual se houver falha momentânea de rede
        }
        render();
      }
    )
    .subscribe();
}

async function carregarDados(dataAgenda = estado.dataFiltroAgenda) {
  estado.erroConexao = "";
  estado.unidade.logo_svg_data = gerarLogoDataUrl(
    estado.unidade.nome,
    estado.unidade.cor_primaria,
    estado.unidade.cor_destaque
  );

  if (!supabase) {
    aplicarTemaUnidade(estado.unidade);
    estado.erroConexao = "Configuração do Supabase ausente (URL ou chave não definida).";
    render();
    return;
  }

  try {
    const unidadeBanco = await buscarUnidadePorSlug(slugUnidade);
    if (!unidadeBanco) {
      aplicarTemaUnidade(estado.unidade);
      estado.erroConexao = `Unidade "${slugUnidade}" não encontrada ou inativa.`;
      render();
      return;
    }

    estado.unidade = {
      ...estado.unidade,
      ...unidadeBanco,
      carencia_meses: Number(unidadeBanco.carencia_meses ?? CARENCIA_PADRAO_MESES) || CARENCIA_PADRAO_MESES,
      status_assinatura: unidadeBanco.status_assinatura || "ativo",
      bloqueado_por_atraso: Boolean(unidadeBanco.bloqueado_por_atraso)
    };

    if (!estado.unidade.logo_svg_data) {
      estado.unidade.logo_svg_data = gerarLogoDataUrl(
        estado.unidade.nome,
        estado.unidade.cor_primaria,
        estado.unidade.cor_destaque
      );
    }
    aplicarTemaUnidade(estado.unidade);

    const [servicos, profissionaisAtivos, todosProf, agendamentos, agendamentosMes, fechamentosBanco] =
      await Promise.all([
        listarServicosAtivos(estado.unidade.id),
        listarProfissionaisUnidade(estado.unidade.id, true),
        listarProfissionaisUnidade(estado.unidade.id, false),
        listarAgendamentosDia(estado.unidade.id, dataAgenda),
        listarAgendamentosMes(estado.unidade.id, estado.mesFiltroFinanceiro),
        listarFechamentosCaixaUnidade(estado.unidade.id)
      ]);

    estado.servicos = servicos || [];
    estado.profissionais = profissionaisAtivos || [];
    estado.todosProfissionais = todosProf || [];
    estado.agendamentos = agendamentos || [];
    estado.agendamentosMes = agendamentosMes || [];

    const locaisFech = obterFechamentosLocais();
    estado.fechamentosCaixa = fechamentosBanco.length ? fechamentosBanco : locaisFech;

    estado.agendamentosClienteDia =
      estado.dataAgendamentoCliente === dataAgenda
        ? estado.agendamentos
        : await listarAgendamentosDia(estado.unidade.id, estado.dataAgendamentoCliente);

    await prepararQrCodesVisiveis();
    assinarRealtimeAgendamentos(estado.unidade.id);
  } catch (err) {
    console.error("Erro ao carregar dados:", err);
    aplicarTemaUnidade(estado.unidade);
    estado.erroConexao = `Erro ao carregar dados: ${err.message || err}`;
  }

  render();
}

function renderVisaoCliente() {
  const assinatura = avaliarSituacaoAssinatura(estado.unidade);

  if (assinatura.bloqueada) {
    root.innerHTML = `
      ${
        estado.erroConexao
          ? `<section class="card" style="border-color:#b91c1c;color:#b91c1c;"><strong>Aviso:</strong> ${escaparHtml(estado.erroConexao)}</section>`
          : ""
      }
      <section class="card" style="border-color:#b91c1c;">
        <h2 style="margin-top:0;color:#b91c1c;">Agendamento Temporariamente Indisponível</h2>
        <p style="margin:0;color:var(--texto-suave);">${escaparHtml(assinatura.mensagem)}</p>
      </section>
    `;
    return;
  }

  const profissionalPreSelecionado =
    estado.profissionais.find((p) => p.codigo_link === codigoAtendenteLink) ||
    estado.profissionais[0] ||
    null;

  const profissionalAtivoId =
    profissionalPreSelecionado && codigoAtendenteLink
      ? profissionalPreSelecionado.id
      : estado.profissionais[0]?.id || "";

  const blocos = gerarBlocos30Min(estado.dataAgendamentoCliente);
  const linkUnidadeAtual = construirUrlBaseUnidade(estado.unidade.slug, codigoAtendenteLink);
  const whatsSalvarContato = construirLinkWhatsappRetorno({
    nomeUnidade: estado.unidade.nome,
    nomeProfissional:
      profissionalPreSelecionado && codigoAtendenteLink ? profissionalPreSelecionado.nome : "",
    linkAgendamento: linkUnidadeAtual
  });

  root.innerHTML = `
    ${
      estado.erroConexao
        ? `<section class="card" style="border-color:#b91c1c;color:#b91c1c;"><strong>Aviso:</strong> ${escaparHtml(estado.erroConexao)}</section>`
        : ""
    }
    <section class="card">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px;">
        <h2 style="margin:0;">Agendar horário</h2>
        <a class="btn btn-secundario" href="${escaparHtml(whatsSalvarContato)}" target="_blank" rel="noopener" style="font-size:13px;padding:7px 12px;">
          Salvar link de retorno no WhatsApp
        </a>
      </div>
      ${
        profissionalPreSelecionado && codigoAtendenteLink
          ? `<p style="margin:0 0 12px;padding:8px 10px;border-radius:8px;background:#f1f5f9;font-size:14px;">Atendimento direto vinculado a <strong>${escaparHtml(profissionalPreSelecionado.nome)}</strong>.</p>`
          : ""
      }
      <form id="form-cliente" class="grid-2">
        <div>
          <label for="cli-nome">Seu nome</label>
          <input type="text" id="cli-nome" required placeholder="Ex.: Maria Silva" />
        </div>
        <div>
          <label for="cli-contato">WhatsApp / contato</label>
          <input type="text" id="cli-contato" placeholder="(13) 99999-9999" />
        </div>
        <div>
          <label for="cli-data">Data desejada (hoje ou agendamento futuro)</label>
          <input type="date" id="cli-data" min="${escaparHtml(hojeIso)}" value="${escaparHtml(estado.dataAgendamentoCliente)}" required />
        </div>
        <div>
          <label for="cli-profissional">Profissional</label>
          <select id="cli-profissional" ${profissionalPreSelecionado && codigoAtendenteLink ? "disabled" : ""}>
            ${
              estado.profissionais.length
                ? estado.profissionais
                    .map(
                      (p) =>
                        `<option value="${escaparHtml(p.id)}" ${
                          String(p.id) === String(profissionalAtivoId) ? "selected" : ""
                        }>${escaparHtml(p.nome)}</option>`
                    )
                    .join("")
                : `<option value="">Nenhum profissional cadastrado</option>`
            }
          </select>
        </div>
        <div>
          <label for="cli-horario">Horário disponível (30 min)</label>
          <select id="cli-horario">
            ${blocos.map((b) => `<option value="${escaparHtml(b.iso)}">${escaparHtml(b.hora)}</option>`).join("")}
          </select>
        </div>
        <div style="grid-column:1 / -1;">
          <label>Serviços</label>
          <div style="display:flex;flex-wrap:wrap;gap:10px;margin-top:6px;">
            ${
              estado.servicos.length
                ? estado.servicos
                    .map(
                      (s) => `
              <label style="display:flex;align-items:center;gap:6px;border:1px solid var(--borda-suave);padding:8px 10px;border-radius:8px;margin-bottom:0;">
                <input type="checkbox" class="chk-servico" value="${escaparHtml(s.id)}" data-duracao="${Number(s.duracao_minutos || 30)}" data-valor="${Number(s.valor || 0)}" data-nome="${escaparHtml(s.nome)}" style="width:auto;" />
                <span>${escaparHtml(s.nome)} (${Number(s.duracao_minutos || 30)} min — ${formatarMoeda(s.valor)})</span>
              </label>
            `
                    )
                    .join("")
                : `<span>Nenhum serviço cadastrado para esta unidade.</span>`
            }
          </div>
          <p id="resumo-totais" style="margin-top:8px;font-weight:600;">Total: 0 min | R$ 0,00</p>
        </div>
        <div style="grid-column:1 / -1;">
          <button type="submit" id="btn-enviar-solic" class="btn">Solicitar agendamento</button>
          <span id="msg-cliente" style="margin-left:10px;"></span>
        </div>
      </form>
      ${
        estado.ultimoLinkRetornoCliente
          ? `<div style="margin-top:14px;padding:12px;border:1px solid var(--borda-suave);border-radius:10px;background:#f8fafc;">
              <strong>Pronto!</strong> Guarde seu link direto para reagendar em 15 ou 30 dias:
              <div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap;">
                <a class="btn" href="${escaparHtml(estado.ultimoLinkRetornoCliente)}" target="_blank" rel="noopener">Receber link no meu WhatsApp</a>
              </div>
            </div>`
          : ""
      }
    </section>
  `;

  const atualizarResumoEHorarios = () => {
    const marcados = [...document.querySelectorAll(".chk-servico:checked")].map((el) => ({
      id: el.value,
      nome: el.dataset.nome,
      duracao_minutos: Number(el.dataset.duracao),
      valor: Number(el.dataset.valor)
    }));
    const totais = calcularTotaisServicos(marcados);
    document.getElementById("resumo-totais").textContent =
      `Total: ${totais.duracaoTotalMinutos} min | ${formatarMoeda(totais.valorTotal)}`;

    const profSelecionado =
      profissionalPreSelecionado && codigoAtendenteLink
        ? profissionalPreSelecionado.id
        : document.getElementById("cli-profissional")?.value;

    const agsProf = estado.agendamentosClienteDia.filter(
      (a) => String(a.profissional_id) === String(profSelecionado)
    );
    const duracaoRef = totais.duracaoTotalMinutos > 0 ? totais.duracaoTotalMinutos : 30;
    const selectHorario = document.getElementById("cli-horario");
    if (selectHorario) {
      const valorAnterior = selectHorario.value;
      selectHorario.innerHTML = blocos
        .map((b) => {
          const ocupado = profSelecionado
            ? horarioOcupado(b.iso, duracaoRef, agsProf)
            : false;
          return `<option value="${escaparHtml(b.iso)}" ${ocupado ? "disabled" : ""}>${escaparHtml(b.hora)}${
            ocupado ? " (Ocupado)" : ""
          }</option>`;
        })
        .join("");

      const optAnterior = [...selectHorario.options].find(
        (o) => o.value === valorAnterior && !o.disabled
      );
      if (optAnterior) {
        selectHorario.value = valorAnterior;
      } else {
        const primeiraLivre = [...selectHorario.options].find((o) => !o.disabled);
        if (primeiraLivre) selectHorario.value = primeiraLivre.value;
      }
    }

    return { marcados, totais };
  };

  document.getElementById("cli-data").addEventListener("change", async (e) => {
    estado.dataAgendamentoCliente = e.target.value || hojeIso;
    try {
      estado.agendamentosClienteDia = await listarAgendamentosDia(
        estado.unidade.id,
        estado.dataAgendamentoCliente
      );
    } catch {
      estado.agendamentosClienteDia = [];
    }
    renderVisaoCliente();
  });

  document.getElementById("cli-profissional")?.addEventListener("change", () => {
    atualizarResumoEHorarios();
  });

  document.querySelectorAll(".chk-servico").forEach((el) => {
    el.addEventListener("change", atualizarResumoEHorarios);
  });

  atualizarResumoEHorarios();

  document.getElementById("form-cliente").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (estado.salvando) return;

    const infoAssinatura = avaliarSituacaoAssinatura(estado.unidade);
    if (infoAssinatura.bloqueada) {
      document.getElementById("msg-cliente").textContent = infoAssinatura.mensagem;
      return;
    }

    const nomeCliente = document.getElementById("cli-nome").value.trim();
    if (!nomeCliente) {
      document.getElementById("msg-cliente").textContent = "Informe seu nome.";
      return;
    }

    const { marcados, totais } = atualizarResumoEHorarios();
    if (!marcados.length) {
      document.getElementById("msg-cliente").textContent = "Selecione ao menos 1 serviço.";
      return;
    }

    const profissionalId =
      profissionalPreSelecionado && codigoAtendenteLink
        ? profissionalPreSelecionado.id
        : document.getElementById("cli-profissional").value;

    if (!profissionalId) {
      document.getElementById("msg-cliente").textContent = "Selecione um profissional.";
      return;
    }

    const inicioIso = document.getElementById("cli-horario").value;
    const agsProf = estado.agendamentosClienteDia.filter(
      (a) => String(a.profissional_id) === String(profissionalId)
    );

    if (horarioOcupado(inicioIso, totais.duracaoTotalMinutos, agsProf)) {
      document.getElementById("msg-cliente").textContent =
        "Esse horário já está ocupado nessa data para o profissional escolhido.";
      return;
    }

    estado.salvando = true;
    const btn = document.getElementById("btn-enviar-solic");
    btn.disabled = true;

    try {
      const fimDate = new Date(new Date(inicioIso).getTime() + totais.duracaoTotalMinutos * 60000);
      const contatoCliente = document.getElementById("cli-contato").value.trim();
      await criarSolicitacaoCliente(estado.unidade.id, {
        profissional_id: profissionalId,
        cliente_nome: nomeCliente,
        cliente_contato: contatoCliente || null,
        servicos_ids: marcados.map((m) => m.id),
        servicos_resumo: totais.resumo,
        valor_total: totais.valorTotal,
        duracao_total_minutos: totais.duracaoTotalMinutos,
        data_hora_inicio: inicioIso,
        data_hora_fim: fimDate.toISOString(),
        origem: codigoAtendenteLink ? "qr_profissional" : "link_cliente"
      });
      tocarAlertaSolicitacao();

      const profObj = estado.profissionais.find((p) => String(p.id) === String(profissionalId));
      const linkDiretoProf = construirUrlBaseUnidade(estado.unidade.slug, profObj?.codigo_link || "");
      estado.ultimoLinkRetornoCliente = construirLinkWhatsappRetorno({
        nomeUnidade: estado.unidade.nome,
        nomeProfissional: profObj?.nome || "",
        telefoneCliente: contatoCliente,
        linkAgendamento: linkDiretoProf
      });

      [estado.agendamentosClienteDia, estado.agendamentosMes] = await Promise.all([
        listarAgendamentosDia(estado.unidade.id, estado.dataAgendamentoCliente),
        listarAgendamentosMes(estado.unidade.id, estado.mesFiltroFinanceiro)
      ]);
      if (estado.dataFiltroAgenda === estado.dataAgendamentoCliente) {
        estado.agendamentos = estado.agendamentosClienteDia;
      }
      render();
      const msgEl = document.getElementById("msg-cliente");
      if (msgEl) msgEl.textContent = "Solicitação enviada para confirmação.";
    } catch (err) {
      const msgEl = document.getElementById("msg-cliente");
      if (msgEl) msgEl.textContent = `Falha ao enviar: ${err.message}`;
    } finally {
      estado.salvando = false;
      const btnAtual = document.getElementById("btn-enviar-solic");
      if (btnAtual) btnAtual.disabled = false;
    }
  });
}

async function validarAdmMasterSupabase(credencial) {
  if (!supabase || !credencial) return null;
  const termo = String(credencial).trim();
  if (!termo) return null;

  const { data, error } = await supabase
    .from("platform_admins")
    .select("user_id, email")
    .limit(50);

  if (!error && Array.isArray(data) && data.length) {
    const encontrado = data.find(
      (row) => row.email && String(row.email).trim().toLowerCase() === termo.toLowerCase()
    );
    if (encontrado) return encontrado.email;
  }

  return null;
}

function renderTelaAutenticacaoInterna() {
  const listaProf = estado.todosProfissionais.length ? estado.todosProfissionais : estado.profissionais;

  root.innerHTML = `
    <section class="card">
      <h2>Acesso ao Sistema — ${escaparHtml(estado.unidade.nome)}</h2>
      <p style="color:var(--texto-suave);margin:6px 0 14px;">
        Selecione o perfil: funcionário (apenas login/PIN individual), titular da unidade ou ADM Master.
      </p>
      <form id="form-acesso-interno" class="grid-2">
        <div>
          <label for="login-perfil">Tipo de acesso</label>
          <select id="login-perfil">
            <option value="funcionario">Funcionário (Login / PIN individual)</option>
            <option value="titular">Titular da Unidade</option>
            <option value="adm">ADM Master</option>
          </select>
        </div>
        <div id="campo-funcionario-select">
          <label for="login-funcionario-id">Funcionário cadastrado</label>
          <select id="login-funcionario-id">
            ${
              listaProf.length
                ? listaProf
                    .map(
                      (p) =>
                        `<option value="${escaparHtml(p.id)}">${escaparHtml(p.nome)} (${escaparHtml(p.codigo_link || "sem código")})</option>`
                    )
                    .join("")
                : `<option value="">Nenhum funcionário cadastrado</option>`
            }
          </select>
        </div>
        <div>
          <label id="label-credencial" for="login-credencial">PIN individual do funcionário</label>
          <input type="password" id="login-credencial" required placeholder="Digite o PIN (ex.: 1234)" />
        </div>
        <div style="grid-column:1 / -1;display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <button type="submit" class="btn">Entrar</button>
        </div>
        ${
          estado.erroLogin
            ? `<div style="grid-column:1 / -1;color:#b91c1c;font-weight:600;">${escaparHtml(estado.erroLogin)}</div>`
            : ""
        }
      </form>
    </section>
  `;

  const selectPerfil = document.getElementById("login-perfil");
  const campoFunc = document.getElementById("campo-funcionario-select");
  const labelCred = document.getElementById("label-credencial");
  const inputCred = document.getElementById("login-credencial");

  const atualizarCamposLogin = () => {
    const perfil = selectPerfil.value;
    if (perfil === "funcionario") {
      campoFunc.classList.remove("oculto");
      labelCred.textContent = "PIN / Código individual do funcionário";
      inputCred.type = "password";
      inputCred.placeholder = "Ex.: 1234";
    } else if (perfil === "titular") {
      campoFunc.classList.add("oculto");
      labelCred.textContent = "E-mail do titular da unidade";
      inputCred.type = "text";
      inputCred.placeholder = "Ex.: titular@unidade.com";
    } else {
      campoFunc.classList.add("oculto");
      labelCred.textContent = "E-mail do ADM Master";
      inputCred.type = "email";
      inputCred.placeholder = "Ex.: admin@plataforma.com";
    }
  };

  selectPerfil.addEventListener("change", atualizarCamposLogin);
  atualizarCamposLogin();

  document.getElementById("form-acesso-interno").addEventListener("submit", async (e) => {
    e.preventDefault();
    const perfil = selectPerfil.value;
    const credencial = inputCred.value.trim();
    estado.erroLogin = "";

    if (perfil === "adm") {
      const emailValidado = await validarAdmMasterSupabase(credencial);
      if (emailValidado) {
        estado.nivelAcesso = "adm";
        estado.usuarioAutenticado = emailValidado;
        estado.funcionarioLogado = null;
        estado.abaInterna = "agenda";
        await prepararQrCodesVisiveis();
        render();
        return;
      }
      estado.erroLogin = "Acesso ADM Master não autorizado para este e-mail.";
      render();
      return;
    }

    if (perfil === "titular") {
      const emailDigitado = credencial.toLowerCase();
      const emailTitular = (estado.unidade.email_titular || "").trim().toLowerCase();
      const valido = emailTitular
        ? emailDigitado === emailTitular
        : emailDigitado.includes("@");

      if (valido) {
        estado.nivelAcesso = "titular";
        estado.usuarioAutenticado = credencial;
        estado.funcionarioLogado = null;
        estado.abaInterna = "agenda";
        await prepararQrCodesVisiveis();
        render();
        return;
      }
      estado.erroLogin = "E-mail não corresponde ao titular cadastrado para esta unidade.";
      render();
      return;
    }

    const funcId = document.getElementById("login-funcionario-id")?.value;
    const profEscolhido = listaProf.find((p) => String(p.id) === String(funcId));
    if (!profEscolhido) {
      estado.erroLogin = "Selecione um funcionário cadastrado.";
      render();
      return;
    }

    const pines = obterPinesFuncionarios();
    const pinEsperado = pines[profEscolhido.id] || profEscolhido.pin || "1234";
    if (credencial !== String(pinEsperado) && credencial !== String(profEscolhido.codigo_link || "")) {
      estado.erroLogin = `PIN inválido para ${profEscolhido.nome}.`;
      render();
      return;
    }

    estado.nivelAcesso = "funcionario";
    estado.funcionarioLogado = profEscolhido;
    estado.usuarioAutenticado = profEscolhido.nome;
    estado.abaInterna = "agenda";
    await prepararQrCodesVisiveis();
    render();
  });
}

function renderGraficoBarrasSvg(titulo, itens) {
  const maxValor = Math.max(...itens.map((i) => i.valor), 100);
  const larguraBarra = 46;
  const espaco = 16;
  const alturaGrafico = 165;
  const larguraSvg = Math.max(320, itens.length * (larguraBarra + espaco) + 40);

  const barras = itens
    .map((item, idx) => {
      const altura = Math.round((item.valor / maxValor) * (alturaGrafico - 38));
      const x = 20 + idx * (larguraBarra + espaco);
      const y = alturaGrafico - 22 - altura;
      return `
        <g>
          <rect x="${x}" y="${y}" width="${larguraBarra}" height="${Math.max(altura, 2)}" rx="6" fill="${escaparHtml(item.cor || "var(--cor-primaria)")}" />
          <text x="${x + larguraBarra / 2}" y="${alturaGrafico - 6}" text-anchor="middle" font-size="11" fill="#475569">${escaparHtml(item.rotulo)}</text>
          <text x="${x + larguraBarra / 2}" y="${Math.max(y - 4, 12)}" text-anchor="middle" font-size="10" fill="#0f172a">${Math.round(item.valor)}</text>
        </g>
      `;
    })
    .join("");

  return `
    <div style="overflow-x:auto;border:1px solid var(--borda-suave);border-radius:10px;padding:10px;background:#fff;">
      <strong style="display:block;margin-bottom:8px;">${escaparHtml(titulo)}</strong>
      <svg width="${larguraSvg}" height="${alturaGrafico}" viewBox="0 0 ${larguraSvg} ${alturaGrafico}" role="img" aria-label="${escaparHtml(titulo)}">
        <line x1="12" y1="${alturaGrafico - 20}" x2="${larguraSvg - 12}" y2="${alturaGrafico - 20}" stroke="#cbd5e1" stroke-width="1" />
        ${barras}
      </svg>
    </div>
  `;
}

function renderAbaAgenda() {
  const ehFuncionario = estado.nivelAcesso === "funcionario" && estado.funcionarioLogado;
  const baseAgendamentos = ehFuncionario
    ? estado.agendamentos.filter((a) => String(a.profissional_id) === String(estado.funcionarioLogado.id))
    : estado.profissionalFiltroAgenda !== "todos"
    ? estado.agendamentos.filter((a) => String(a.profissional_id) === String(estado.profissionalFiltroAgenda))
    : estado.agendamentos;

  const linhas = baseAgendamentos.length
    ? baseAgendamentos
        .map((ag) => {
          const profObj =
            estado.profissionais.find((p) => String(p.id) === String(ag.profissional_id)) ||
            estado.todosProfissionais.find((p) => String(p.id) === String(ag.profissional_id));
          const profNome = profObj?.nome || "Profissional";
          const linkRetornoProf = construirUrlBaseUnidade(estado.unidade.slug, profObj?.codigo_link || "");
          const whatsRetorno = construirLinkWhatsappRetorno({
            nomeUnidade: estado.unidade.nome,
            nomeProfissional: profNome,
            telefoneCliente: ag.cliente_contato || "",
            linkAgendamento: linkRetornoProf
          });
          const statusAtual = ag.status_interno || "solicitado";

          return `
            <tr>
              <td style="padding:8px;border-bottom:1px solid var(--borda-suave);">${formatarHoraLocal(ag.data_hora_inicio)}</td>
              <td style="padding:8px;border-bottom:1px solid var(--borda-suave);"><strong>${escaparHtml(ag.cliente_nome || "Cliente")}</strong><br><small style="color:var(--texto-suave);">${escaparHtml(ag.cliente_contato || "")}</small></td>
              <td style="padding:8px;border-bottom:1px solid var(--borda-suave);">${escaparHtml(profNome)}</td>
              <td style="padding:8px;border-bottom:1px solid var(--borda-suave);">${escaparHtml(ag.servicos_resumo || "-")}</td>
              <td style="padding:8px;border-bottom:1px solid var(--borda-suave);">${formatarMoeda(ag.valor_total)}</td>
              <td style="padding:8px;border-bottom:1px solid var(--borda-suave);"><strong>${escaparHtml(statusAtual)}</strong></td>
              <td style="padding:8px;border-bottom:1px solid var(--borda-suave);white-space:nowrap;">
                <button type="button" class="btn btn-status-ag" data-id="${escaparHtml(ag.id)}" data-status="confirmado" style="padding:6px 10px;font-size:13px;">Confirmar</button>
                <button type="button" class="btn btn-status-ag" data-id="${escaparHtml(ag.id)}" data-status="concluido" style="padding:6px 10px;font-size:13px;background:#0f4c5c;">Concluir</button>
                <button type="button" class="btn btn-secundario btn-status-ag" data-id="${escaparHtml(ag.id)}" data-status="cancelado" style="padding:6px 10px;font-size:13px;">Recusar</button>
                <a class="btn btn-secundario" href="${escaparHtml(whatsRetorno)}" target="_blank" rel="noopener" style="padding:6px 10px;font-size:13px;">WhatsApp Retorno</a>
              </td>
            </tr>
          `;
        })
        .join("")
    : `<tr><td colspan="7" style="padding:12px;color:var(--texto-suave);">Nenhum agendamento para ${escaparHtml(estado.dataFiltroAgenda)}.</td></tr>`;

  const cartaoQrFuncionario = ehFuncionario
    ? (() => {
        const linkFunc = construirUrlBaseUnidade(
          estado.unidade.slug,
          estado.funcionarioLogado.codigo_link || ""
        );
        const qrFunc = lerQrEmCache(linkFunc);
        const whatsFunc = construirLinkWhatsappRetorno({
          nomeUnidade: estado.unidade.nome,
          nomeProfissional: estado.funcionarioLogado.nome,
          linkAgendamento: linkFunc
        });
        return `
          <div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap;padding:12px;margin-bottom:14px;border:1px solid var(--borda-suave);border-radius:10px;background:#f8fafc;">
            <img src="${escaparHtml(qrFunc)}" alt="QR Code do profissional" width="120" height="120" style="border-radius:8px;border:1px solid var(--borda-suave);" />
            <div style="flex:1;min-width:220px;">
              <strong>Seu QR Code / Link de Retorno (${escaparHtml(estado.funcionarioLogado.nome)})</strong>
              <p style="margin:4px 0 8px;font-size:13px;color:var(--texto-suave);">Mostre o QR Code ou envie no WhatsApp do cliente para ele marcar retornos futuros direto com você.</p>
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                <a class="btn" href="${escaparHtml(whatsFunc)}" target="_blank" rel="noopener" style="font-size:13px;padding:7px 12px;">Enviar no WhatsApp</a>
                <button type="button" class="btn btn-secundario btn-copiar-link" data-link="${escaparHtml(linkFunc)}" style="font-size:13px;padding:7px 12px;">Copiar link</button>
              </div>
            </div>
          </div>
        `;
      })()
    : "";

  return `
    <section class="card">
      ${cartaoQrFuncionario}
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:12px;">
        <h3 style="margin:0;">Planilha de Horários ${
          ehFuncionario ? `— ${escaparHtml(estado.funcionarioLogado.nome)}` : ""
        }</h3>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          ${
            !ehFuncionario
              ? `<select id="filtro-prof-agenda" style="width:auto;padding:7px 10px;font-size:13px;">
                   <option value="todos" ${estado.profissionalFiltroAgenda === "todos" ? "selected" : ""}>Todos os profissionais</option>
                   ${estado.todosProfissionais
                     .map(
                       (p) =>
                         `<option value="${escaparHtml(p.id)}" ${
                           String(estado.profissionalFiltroAgenda) === String(p.id) ? "selected" : ""
                         }>${escaparHtml(p.nome)}</option>`
                     )
                     .join("")}
                 </select>`
              : ""
          }
          <button type="button" id="btn-testar-som" class="btn btn-secundario" style="padding:7px 12px;font-size:13px;">Testar alerta sonoro</button>
          <label for="filtro-data-agenda" style="font-size:14px;margin-bottom:0;">Data:</label>
          <input type="date" id="filtro-data-agenda" value="${escaparHtml(estado.dataFiltroAgenda)}" style="width:auto;" />
        </div>
      </div>
      <div style="overflow-x:auto;">
        <table style="width:100%;border-collapse:collapse;font-size:14px;">
          <thead>
            <tr style="text-align:left;background:#f1f5f9;">
              <th style="padding:8px;">Hora</th>
              <th style="padding:8px;">Cliente</th>
              <th style="padding:8px;">Profissional</th>
              <th style="padding:8px;">Serviços</th>
              <th style="padding:8px;">Valor</th>
              <th style="padding:8px;">Status</th>
              <th style="padding:8px;">Ações</th>
            </tr>
          </thead>
          <tbody>${linhas}</tbody>
        </table>
      </div>
    </section>
  `;
}

function renderAbaEquipe() {
  const pines = obterPinesFuncionarios();
  const planoAtual = obterPlanoAtivo();
  const ativosCount = estado.todosProfissionais.filter((p) => p.ativo !== false).length;
  const limiteAtingido = ativosCount >= planoAtual.maxProfissionais;

  const lista = estado.todosProfissionais.length
    ? estado.todosProfissionais
        .map((p) => {
          const pinAtual = pines[p.id] || p.pin || "1234";
          const linkProf = construirUrlBaseUnidade(estado.unidade.slug, p.codigo_link || "");
          const qrProf = lerQrEmCache(linkProf);
          const whatsProf = construirLinkWhatsappRetorno({
            nomeUnidade: estado.unidade.nome,
            nomeProfissional: p.nome,
            linkAgendamento: linkProf
          });

          return `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 0;border-bottom:1px solid var(--borda-suave);flex-wrap:wrap;">
            <div style="display:flex;align-items:center;gap:12px;">
              <img src="${escaparHtml(qrProf)}" alt="QR ${escaparHtml(p.nome)}" width="84" height="84" style="border-radius:8px;border:1px solid var(--borda-suave);" />
              <div>
                <strong>${escaparHtml(p.nome)}</strong>
                <span style="color:var(--texto-suave);font-size:13px;"> • ${escaparHtml(p.especialidade || "Atendimento")}</span>
                <div style="font-size:12px;color:var(--texto-suave);margin:4px 0;">
                  Login/Código: <code>${escaparHtml(p.codigo_link || "-")}</code> • PIN: <code>${escaparHtml(pinAtual)}</code> • Status: <strong>${p.ativo === false ? "Inativo" : "Ativo"}</strong>
                </div>
                <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;">
                  <a class="btn" href="${escaparHtml(whatsProf)}" target="_blank" rel="noopener" style="padding:5px 10px;font-size:12px;">Enviar QR/Link no WhatsApp</a>
                  <button type="button" class="btn btn-secundario btn-copiar-link" data-link="${escaparHtml(linkProf)}" style="padding:5px 10px;font-size:12px;">Copiar link</button>
                </div>
              </div>
            </div>
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
              <input type="text" class="input-novo-pin" data-id="${escaparHtml(p.id)}" placeholder="Novo PIN" style="width:96px;padding:6px 8px;font-size:13px;" />
              <button type="button" class="btn btn-secundario btn-salvar-pin" data-id="${escaparHtml(p.id)}" style="padding:6px 10px;font-size:13px;">Salvar PIN</button>
              <button type="button" class="btn btn-secundario btn-toggle-prof" data-id="${escaparHtml(p.id)}" data-ativo="${p.ativo === false ? "false" : "true"}" style="padding:6px 10px;font-size:13px;">
                ${p.ativo === false ? "Ativar" : "Desativar"}
              </button>
            </div>
          </div>
        `;
        })
        .join("")
    : `<p style="color:var(--texto-suave);">Nenhum funcionário cadastrado ainda.</p>`;

  return `
    <section class="card">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:8px;">
        <h3 style="margin:0;">Cadastro de Funcionários, PIN Individual e QR Code de Retorno</h3>
        <span style="font-size:13px;color:var(--texto-suave);">
          Ativos no plano (${escaparHtml(planoAtual.label)}): <strong>${ativosCount}/${
            planoAtual.maxProfissionais >= 999 ? "Ilimitado" : planoAtual.maxProfissionais
          }</strong>
        </span>
      </div>
      ${
        limiteAtingido
          ? `<p style="margin:0 0 12px;padding:8px 12px;border-radius:8px;background:#fef3c7;color:#92400e;font-size:13px;">
               Limite de profissionais ativos do plano <strong>${escaparHtml(planoAtual.label)}</strong> atingido. Desative um profissional ou atualize a faixa do plano para adicionar mais.
             </p>`
          : ""
      }
      <form id="form-novo-profissional" class="grid-2" style="margin-bottom:16px;">
        <div>
          <label for="prof-nome">Nome do funcionário</label>
          <input type="text" id="prof-nome" required placeholder="Ex.: Ana Souza" />
        </div>
        <div>
          <label for="prof-especialidade">Especialidade / função</label>
          <input type="text" id="prof-especialidade" placeholder="Ex.: Barbeiro / Cabeleireira / Tosador" />
        </div>
        <div>
          <label for="prof-codigo">Login / código individual</label>
          <input type="text" id="prof-codigo" placeholder="Ex.: ana-souza" />
        </div>
        <div>
          <label for="prof-pin">PIN individual (acesso exclusivo do funcionário)</label>
          <input type="text" id="prof-pin" required placeholder="Ex.: 1234" value="1234" />
        </div>
        <div style="grid-column:1 / -1;">
          <button type="submit" class="btn" ${limiteAtingido ? "disabled" : ""}>Cadastrar funcionário e gerar QR/Link</button>
        </div>
      </form>
      <h4>Equipe cadastrada e links individuais</h4>
      <div>${lista}</div>
    </section>
  `;
}

function renderAbaFinanceiro() {
  const agendamentosDiaAtivos = estado.agendamentos.filter((a) => a.status_interno !== "cancelado");
  const totalDiaPrevisto = agendamentosDiaAtivos.reduce((acc, a) => acc + Number(a.valor_total || 0), 0);
  const totalDiaConcluido = estado.agendamentos
    .filter((a) => a.status_interno === "concluido")
    .reduce((acc, a) => acc + Number(a.valor_total || 0), 0);

  const agendamentosMesAtivos = estado.agendamentosMes.filter((a) => a.status_interno !== "cancelado");
  const totalMesPrevisto = agendamentosMesAtivos.reduce((acc, a) => acc + Number(a.valor_total || 0), 0);
  const totalMesConcluido = estado.agendamentosMes
    .filter((a) => a.status_interno === "concluido")
    .reduce((acc, a) => acc + Number(a.valor_total || 0), 0);

  const porDiaMes = {};
  agendamentosMesAtivos.forEach((a) => {
    const dia = obterDataLocalIso(new Date(a.data_hora_inicio)).slice(8, 10) || "01";
    porDiaMes[dia] = (porDiaMes[dia] || 0) + Number(a.valor_total || 0);
  });

  const dadosGraficoDiario = Object.keys(porDiaMes).length
    ? Object.entries(porDiaMes)
        .sort((a, b) => Number(a[0]) - Number(b[0]))
        .map(([dia, valor]) => ({
          rotulo: `D${dia}`,
          valor,
          cor: "#0f4c5c"
        }))
    : [
        { rotulo: "Dia Prev", valor: totalDiaPrevisto, cor: "#0f4c5c" },
        { rotulo: "Dia Caixa", valor: totalDiaConcluido, cor: "#15803d" }
      ];

  const dadosGraficoMensal = [
    { rotulo: "Mês Prev", valor: totalMesPrevisto, cor: "#0f4c5c" },
    { rotulo: "Mês Caixa", valor: totalMesConcluido, cor: "#15803d" },
    { rotulo: "Hoje Caixa", valor: totalDiaConcluido, cor: "#0284c7" }
  ];

  const historicoHtml = estado.fechamentosCaixa.length
    ? estado.fechamentosCaixa
        .slice(0, 5)
        .map(
          (f) => `
          <li style="padding:6px 0;border-bottom:1px solid var(--borda-suave);font-size:13px;">
            <strong>${escaparHtml(f.data_referencia)}</strong> — Caixa concluído: <strong>${formatarMoeda(f.valor_concluido)}</strong> (Previsto: ${formatarMoeda(f.valor_previsto)} • ${Number(f.total_atendimentos || 0)} atend.) • Por: ${escaparHtml(f.responsavel || estado.usuarioAutenticado || "Operação")}
          </li>
        `
        )
        .join("")
    : `<li style="font-size:13px;color:var(--texto-suave);">Nenhum fechamento registrado ainda.</li>`;

  return `
    <section class="card">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:12px;">
        <h3 style="margin:0;">Financeiro Diário, Mensal e Fechamento de Caixa</h3>
        <div style="display:flex;align-items:center;gap:8px;">
          <label for="filtro-mes-fin" style="font-size:14px;margin-bottom:0;">Mês:</label>
          <input type="month" id="filtro-mes-fin" value="${escaparHtml(estado.mesFiltroFinanceiro)}" style="width:auto;" />
        </div>
      </div>

      <div class="grid-2" style="margin-bottom:14px;">
        <div style="border:1px solid var(--borda-suave);border-radius:10px;padding:12px;">
          <div style="font-size:13px;color:var(--texto-suave);">Fechamento de Caixa do Dia (${escaparHtml(estado.dataFiltroAgenda)})</div>
          <div style="font-size:20px;font-weight:700;margin:6px 0;color:#15803d;">Concluído: ${formatarMoeda(totalDiaConcluido)}</div>
          <div style="font-size:14px;">Previsto no dia: <strong>${formatarMoeda(totalDiaPrevisto)}</strong> (${agendamentosDiaAtivos.length} atendimentos)</div>
        </div>
        <div style="border:1px solid var(--borda-suave);border-radius:10px;padding:12px;">
          <div style="font-size:13px;color:var(--texto-suave);">Fechamento Mensal (${escaparHtml(estado.mesFiltroFinanceiro)})</div>
          <div style="font-size:20px;font-weight:700;margin:6px 0;color:#0f4c5c;">Fechado: ${formatarMoeda(totalMesConcluido)}</div>
          <div style="font-size:14px;">Previsto no mês: <strong>${formatarMoeda(totalMesPrevisto)}</strong> (${agendamentosMesAtivos.length} atendimentos)</div>
        </div>
      </div>

      <div style="margin-bottom:14px;">
        <button type="button" id="btn-fechar-caixa" class="btn">Registrar fechamento de caixa do dia</button>
      </div>

      <div class="grid-2" style="margin-bottom:16px;">
        ${renderGraficoBarrasSvg("Gráfico Financeiro Diário (R$)", dadosGraficoDiario)}
        ${renderGraficoBarrasSvg("Gráfico Financeiro Mensal (R$)", dadosGraficoMensal)}
      </div>

      <div>
        <h4 style="margin:0 0 8px;">Histórico de fechamentos</h4>
        <ul style="margin:0;padding-left:18px;">${historicoHtml}</ul>
      </div>
    </section>
  `;
}

function renderAbaEstiloUnico() {
  const podeAdm = temAcessoAdm();
  const travado = Boolean(estado.unidade.cor_travada) && !podeAdm;
  const previewLogo = gerarLogoDataUrl(
    estado.unidade.nome,
    estado.unidade.cor_primaria || "#0f4c5c",
    estado.unidade.cor_destaque || "#15803d"
  );

  return `
    <section class="card">
      <h3>Identidade e Paleta de Cores da Unidade (Configuração Única do Titular)</h3>
      <p style="color:var(--texto-suave);font-size:14px;">
        O titular personaliza o nome, as cores e o logo da unidade uma única vez; após salvar, a estilização fica travada e acompanha tanto o sistema quanto o ícone de instalação PWA.
      </p>
      <div style="display:flex;align-items:center;gap:12px;margin-bottom:14px;">
        <img id="preview-logo-estilo" src="${escaparHtml(previewLogo)}" alt="Prévia do logo" width="56" height="56" style="border-radius:10px;border:1px solid var(--borda-suave);" />
        <div>
          <strong>${escaparHtml(estado.unidade.nome)}</strong>
          <div style="font-size:13px;color:var(--texto-suave);">Status da trava: <strong>${estado.unidade.cor_travada ? "Travada (já personalizada)" : "Liberada para primeira configuração"}</strong></div>
        </div>
      </div>
      <form id="form-estilo-titular" class="grid-2">
        <div>
          <label for="estilo-nome">Nome da unidade</label>
          <input type="text" id="estilo-nome" value="${escaparHtml(estado.unidade.nome || "")}" ${travado ? "disabled" : ""} required />
        </div>
        <div>
          <label for="estilo-email">E-mail do titular</label>
          <input type="email" id="estilo-email" value="${escaparHtml(estado.unidade.email_titular || "")}" ${travado ? "disabled" : ""} placeholder="titular@unidade.com" />
        </div>
        <div>
          <label for="estilo-cor-primaria">Cor primária</label>
          <input type="color" id="estilo-cor-primaria" value="${escaparHtml(estado.unidade.cor_primaria || "#0f4c5c")}" ${travado ? "disabled" : ""} />
        </div>
        <div>
          <label for="estilo-cor-destaque">Cor de destaque</label>
          <input type="color" id="estilo-cor-destaque" value="${escaparHtml(estado.unidade.cor_destaque || "#15803d")}" ${travado ? "disabled" : ""} />
        </div>
        <div style="grid-column:1 / -1;display:flex;gap:10px;flex-wrap:wrap;">
          ${
            !travado
              ? `<button type="submit" id="btn-salvar-estilo" class="btn">Salvar identidade e travar personalização</button>`
              : `<span style="color:var(--texto-suave);font-weight:600;">Personalização já salva e travada.</span>`
          }
          ${
            podeAdm && estado.unidade.cor_travada
              ? `<button type="button" id="btn-destravar-estilo" class="btn btn-secundario">ADM Master: Destravar estilo</button>`
              : ""
          }
        </div>
      </form>
    </section>
  `;
}

function renderAbaPlanosAdm() {
  if (!temAcessoAdm()) return renderAbaAgenda();
  const planosLista = Object.values(PLANOS_HORACERTA);
  const assinatura = avaliarSituacaoAssinatura(estado.unidade);
  const vencIso = assinatura.dataVencimento ? obterDataLocalIso(assinatura.dataVencimento) : "";

  return `
    <section class="card">
      <h3>Planos, Carência (6 Meses) e Controle de Vencimento / Tolerância (5 Dias)</h3>
      <p style="color:var(--texto-suave);font-size:14px;margin-bottom:14px;">
        Unidade atual: <strong>${escaparHtml(estado.unidade.nome)}</strong> (${escaparHtml(estado.unidade.slug)}) • Plano ativo: <strong>${escaparHtml(PLANOS_HORACERTA[estado.unidade.plano_faixa]?.label || "1 a 2 pessoas")}</strong> • Carência: <strong>${Number(estado.unidade.carencia_meses ?? CARENCIA_PADRAO_MESES)} meses</strong> • Tolerância: <strong>${TOLERANCIA_ATRASO_DIAS} dias</strong>.
      </p>

      <form id="form-assinatura-adm" class="grid-2" style="margin-bottom:18px;padding:12px;border:1px solid var(--borda-suave);border-radius:10px;background:#f8fafc;">
        <div>
          <label for="adm-carencia-meses">Carência mínima (meses)</label>
          <input type="number" id="adm-carencia-meses" min="0" max="36" value="${escaparHtml(String(estado.unidade.carencia_meses ?? CARENCIA_PADRAO_MESES))}" />
        </div>
        <div>
          <label for="adm-data-vencimento">Data de vencimento do ciclo</label>
          <input type="date" id="adm-data-vencimento" value="${escaparHtml(vencIso)}" />
        </div>
        <div>
          <label for="adm-status-assinatura">Status da assinatura</label>
          <select id="adm-status-assinatura">
            <option value="ativo" ${String(estado.unidade.status_assinatura || "ativo") === "ativo" ? "selected" : ""}>Ativo</option>
            <option value="bloqueado" ${String(estado.unidade.status_assinatura || "") === "bloqueado" ? "selected" : ""}>Bloqueado / Suspenso</option>
          </select>
        </div>
        <div style="display:flex;align-items:flex-end;">
          <label style="display:flex;align-items:center;gap:8px;margin-bottom:8px;">
            <input type="checkbox" id="adm-bloqueio-manual" ${estado.unidade.bloqueado_por_atraso ? "checked" : ""} style="width:auto;" />
            <span>Forçar bloqueio por atraso</span>
          </label>
        </div>
        <div style="grid-column:1 / -1;">
          <button type="submit" class="btn">Salvar regras de assinatura e vencimento</button>
        </div>
      </form>

      <div class="grid-3">
        ${planosLista
          .map(
            (plano) => `
          <div style="border:1px solid var(--borda-suave);border-radius:10px;padding:14px;display:flex;flex-direction:column;justify-content:space-between;gap:10px;background:#fff;">
            <div>
              <div style="font-size:12px;color:var(--cor-primaria);font-weight:700;">${escaparHtml(plano.destaque)}</div>
              <h4 style="margin:4px 0;">${escaparHtml(plano.label)}</h4>
              <div style="font-size:22px;font-weight:700;color:#15803d;">${formatarMoeda(plano.valorMensal)}<span style="font-size:13px;color:var(--texto-suave);font-weight:400;">/mês</span></div>
              <div style="font-size:13px;color:var(--texto-suave);margin:6px 0;">Carência inicial: <strong>${Number(plano.carenciaMeses ?? CARENCIA_PADRAO_MESES)} meses</strong> • Limite: <strong>${plano.maxProfissionais >= 999 ? "Ilimitado (5+)" : `${plano.maxProfissionais} prof.`}</strong></div>
              <ul style="margin:8px 0 0;padding-left:18px;font-size:13px;color:var(--texto-principal);">
                ${plano.itens.map((item) => `<li style="margin-bottom:4px;">${escaparHtml(item)}</li>`).join("")}
              </ul>
            </div>
            <button type="button" class="btn btn-definir-plano" data-plano="${escaparHtml(plano.codigo)}" style="width:100%;">
              ${estado.unidade.plano_faixa === plano.codigo ? "Plano selecionado" : "Aplicar plano na unidade"}
            </button>
          </div>
        `
          )
          .join("")}
      </div>
    </section>
  `;
}

function renderAbaDivulgacao() {
  const linkUnidade = construirUrlBaseUnidade(estado.unidade.slug);
  const qrUnidade = lerQrEmCache(linkUnidade);
  const linksDiv = construirLinksDivulgacao(estado.unidade, linkUnidade);

  return `
    <section class="card">
      <h3>Divulgação Direta e QR Code da Unidade</h3>
      <div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap;margin-bottom:12px;">
        <img src="${escaparHtml(qrUnidade)}" alt="QR Code da unidade" width="110" height="110" style="border-radius:8px;border:1px solid var(--borda-suave);" />
        <div style="flex:1;min-width:220px;">
          <p style="font-size:14px;color:var(--texto-suave);margin:0 0 10px;">${escaparHtml(linksDiv.textoDecodificado)}</p>
          <div style="display:flex;flex-wrap:wrap;gap:8px;">
            <a class="btn" href="${escaparHtml(linksDiv.whatsapp)}" target="_blank" rel="noopener">WhatsApp</a>
            <button type="button" class="btn btn-secundario btn-copiar-link" data-link="${escaparHtml(linkUnidade)}">Copiar link</button>
            <a class="btn btn-secundario" href="${escaparHtml(linksDiv.instagram)}" target="_blank" rel="noopener">Instagram</a>
            <a class="btn btn-secundario" href="${escaparHtml(linksDiv.facebook)}" target="_blank" rel="noopener">Facebook</a>
          </div>
        </div>
      </div>
    </section>
  `;
}

function renderAbaInsumos() {
  const itensHtml = estado.insumos.length
    ? estado.insumos
        .map((ins) => {
          const saldoAtual = Math.max(0, Number(ins.saldo ?? 0));
          const consumidoAtual = Math.max(0, Number(ins.consumido ?? 0));
          return `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 0;border-bottom:1px solid var(--borda-suave);flex-wrap:wrap;">
            <span>
              <strong>${escaparHtml(ins.nome)}</strong> — Restam: <strong>${saldoAtual}</strong> ${escaparHtml(ins.unidade || "")}
              <small style="color:var(--texto-suave);"> (Consumido: ${consumidoAtual})</small>
            </span>
            <button type="button" class="btn btn-secundario btn-baixar-insumo" data-id="${escaparHtml(ins.id)}" data-qtd="${saldoAtual}" ${
              saldoAtual <= 0 ? "disabled" : ""
            }>Vender / Baixar 1</button>
          </div>
        `;
        })
        .join("")
    : "<p>Nenhum insumo cadastrado ainda para esta unidade.</p>";

  return `
    <section class="card">
      <h3>Setor Insumos</h3>
      <div id="lista-insumos">${itensHtml}</div>
    </section>
  `;
}

function renderVisaoInterna() {
  if (estado.nivelAcesso === "visitante") {
    renderTelaAutenticacaoInterna();
    return;
  }

  const podeAdm = temAcessoAdm();
  const planoAtual = obterPlanoAtivo();
  const assinatura = avaliarSituacaoAssinatura(estado.unidade);

  const contagemPorProf = estado.profissionais.map((prof) => {
    const total = estado.agendamentos.filter(
      (a) => String(a.profissional_id) === String(prof.id) && a.status_interno !== "cancelado"
    ).length;
    return { nome: prof.nome, total };
  });

  const podeGerirEquipeEEstilo = estado.nivelAcesso === "titular" || podeAdm;

  let conteudoAba = "";
  if (estado.abaInterna === "agenda") conteudoAba = renderAbaAgenda();
  else if (estado.abaInterna === "equipe" && podeGerirEquipeEEstilo) conteudoAba = renderAbaEquipe();
  else if (estado.abaInterna === "financeiro" && podeGerirEquipeEEstilo) conteudoAba = renderAbaFinanceiro();
  else if (estado.abaInterna === "estilo" && podeGerirEquipeEEstilo) conteudoAba = renderAbaEstiloUnico();
  else if (estado.abaInterna === "planos" && podeAdm) conteudoAba = renderAbaPlanosAdm();
  else if (estado.abaInterna === "divulgacao") conteudoAba = renderAbaDivulgacao();
  else if (estado.abaInterna === "insumos") conteudoAba = renderAbaInsumos();
  else conteudoAba = renderAbaAgenda();

  const corBannerAssinatura = assinatura.bloqueada
    ? { borda: "#b91c1c", texto: "#b91c1c", fundo: "#fef2f2" }
    : assinatura.emTolerancia
    ? { borda: "#d97706", texto: "#92400e", fundo: "#fffbeb" }
    : { borda: "#15803d", texto: "#166534", fundo: "#f0fdf4" };

  root.innerHTML = `
    ${
      estado.erroConexao
        ? `<section class="card" style="border-color:#b91c1c;color:#b91c1c;"><strong>Aviso:</strong> ${escaparHtml(estado.erroConexao)}</section>`
        : ""
    }
    ${
      estado.avisoSistema
        ? `<section class="card" style="border-color:#15803d;color:#15803d;">${escaparHtml(estado.avisoSistema)}</section>`
        : ""
    }
    <section class="card" style="border-color:${corBannerAssinatura.borda};background:${corBannerAssinatura.fundo};color:${corBannerAssinatura.texto};">
      <strong>Assinatura e Carência:</strong> ${escaparHtml(assinatura.mensagem)}
    </section>
    <section class="card">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
        <div>
          <h2 style="margin:0;">Painel Interno — ${escaparHtml(estado.unidade.nome)}</h2>
          <p style="color:var(--texto-suave);margin:4px 0 0;font-size:14px;">
            Perfil: <strong>${escaparHtml(estado.nivelAcesso.toUpperCase())}</strong> (${escaparHtml(estado.usuarioAutenticado)}) • Plano: <strong>${escaparHtml(planoAtual.label)}</strong> (${formatarMoeda(planoAtual.valorMensal)}/mês) • Carência: <strong>${Number(estado.unidade.carencia_meses ?? CARENCIA_PADRAO_MESES)} meses</strong>
          </p>
        </div>
        <button type="button" id="btn-sair-painel" class="btn btn-secundario">Sair do painel</button>
      </div>

      <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:14px;">
        <button type="button" class="btn ${estado.abaInterna === "agenda" ? "" : "btn-secundario"} btn-aba" data-aba="agenda">Planilha de horários</button>
        ${
          podeGerirEquipeEEstilo
            ? `<button type="button" class="btn ${estado.abaInterna === "equipe" ? "" : "btn-secundario"} btn-aba" data-aba="equipe">Funcionários / PIN / QR</button>
               <button type="button" class="btn ${estado.abaInterna === "financeiro" ? "" : "btn-secundario"} btn-aba" data-aba="financeiro">Financeiro e caixa</button>
               <button type="button" class="btn ${estado.abaInterna === "estilo" ? "" : "btn-secundario"} btn-aba" data-aba="estilo">Cores e logo</button>`
            : ""
        }
        ${
          podeAdm
            ? `<button type="button" class="btn ${estado.abaInterna === "planos" ? "" : "btn-secundario"} btn-aba" data-aba="planos">Planos ADM</button>`
            : ""
        }
        <button type="button" class="btn ${estado.abaInterna === "divulgacao" ? "" : "btn-secundario"} btn-aba" data-aba="divulgacao">Divulgação direta</button>
        <button type="button" class="btn ${estado.abaInterna === "insumos" ? "" : "btn-secundario"} btn-aba" data-aba="insumos">Insumos</button>
      </div>
    </section>

    <section class="card">
      <h3 style="margin-top:0;">Atendimentos do dia por profissional (${escaparHtml(estado.dataFiltroAgenda)})</h3>
      <ul style="margin:0;padding-left:18px;">
        ${
          contagemPorProf.length
            ? contagemPorProf
                .map((item) => `<li><strong>${escaparHtml(item.nome)}:</strong> ${item.total} atendimento(s)</li>`)
                .join("")
            : "<li>Nenhum profissional ativo encontrado.</li>"
        }
      </ul>
    </section>

    ${conteudoAba}
  `;

  document.getElementById("btn-sair-painel").addEventListener("click", () => {
    estado.nivelAcesso = "visitante";
    estado.usuarioAutenticado = "";
    estado.funcionarioLogado = null;
    estado.profissionalFiltroAgenda = "todos";
    estado.avisoSistema = "";
    render();
  });

  document.querySelectorAll(".btn-aba").forEach((btn) => {
    btn.addEventListener("click", async () => {
      estado.abaInterna = btn.dataset.aba;
      estado.avisoSistema = "";
      try {
        if (estado.abaInterna === "insumos") {
          estado.insumos = await listarInsumos(estado.unidade.id);
        } else if (estado.abaInterna === "equipe") {
          estado.todosProfissionais = await listarProfissionaisUnidade(estado.unidade.id, false);
          await prepararQrCodesVisiveis();
        } else if (estado.abaInterna === "financeiro") {
          const [agsMes, fechBanco] = await Promise.all([
            listarAgendamentosMes(estado.unidade.id, estado.mesFiltroFinanceiro),
            listarFechamentosCaixaUnidade(estado.unidade.id)
          ]);
          estado.agendamentosMes = agsMes || [];
          const locais = obterFechamentosLocais();
          estado.fechamentosCaixa = fechBanco.length ? fechBanco : locais;
        } else if (estado.abaInterna === "divulgacao" || estado.abaInterna === "agenda") {
          await prepararQrCodesVisiveis();
        }
      } catch (err) {
        estado.avisoSistema = `Erro ao carregar aba: ${err.message}`;
      }
      render();
    });
  });

  document.querySelectorAll(".btn-copiar-link").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const link = btn.dataset.link || "";
      if (!link) return;
      try {
        await navigator.clipboard.writeText(link);
        estado.avisoSistema = `Link copiado: ${link}`;
      } catch {
        estado.avisoSistema = `Link direto: ${link}`;
      }
      render();
    });
  });

  const btnSom = document.getElementById("btn-testar-som");
  if (btnSom) {
    btnSom.addEventListener("click", () => {
      tocarAlertaSolicitacao();
      estado.avisoSistema = "Alerta sonoro testado.";
      render();
    });
  }

  const filtroProfAgenda = document.getElementById("filtro-prof-agenda");
  if (filtroProfAgenda) {
    filtroProfAgenda.addEventListener("change", (e) => {
      estado.profissionalFiltroAgenda = e.target.value || "todos";
      render();
    });
  }

  const filtroData = document.getElementById("filtro-data-agenda");
  if (filtroData) {
    filtroData.addEventListener("change", async (e) => {
      estado.dataFiltroAgenda = e.target.value || hojeIso;
      try {
        estado.agendamentos = await listarAgendamentosDia(estado.unidade.id, estado.dataFiltroAgenda);
      } catch (err) {
        estado.avisoSistema = `Erro ao filtrar agenda: ${err.message}`;
      }
      render();
    });
  }

  document.querySelectorAll(".btn-status-ag").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!exigirAssinaturaLiberada()) return;
      const id = btn.dataset.id;
      const novoStatus = btn.dataset.status;
      try {
        await atualizarStatusAgendamentoUnidade(estado.unidade.id, id, novoStatus);
        estado.avisoSistema = `Agendamento atualizado para "${novoStatus}".`;
        [estado.agendamentos, estado.agendamentosMes] = await Promise.all([
          listarAgendamentosDia(estado.unidade.id, estado.dataFiltroAgenda),
          listarAgendamentosMes(estado.unidade.id, estado.mesFiltroFinanceiro)
        ]);
      } catch (err) {
        estado.avisoSistema = `Erro ao atualizar status: ${err.message}`;
      }
      render();
    });
  });

  const formProf = document.getElementById("form-novo-profissional");
  if (formProf) {
    formProf.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!exigirAssinaturaLiberada()) return;

      const planoAtual = obterPlanoAtivo();
      const ativosCount = estado.todosProfissionais.filter((p) => p.ativo !== false).length;
      if (ativosCount >= planoAtual.maxProfissionais) {
        estado.avisoSistema = `Limite do plano ${planoAtual.label} (${planoAtual.maxProfissionais} ativos) atingido.`;
        render();
        return;
      }

      const nome = document.getElementById("prof-nome").value.trim();
      const especialidade = document.getElementById("prof-especialidade").value.trim();
      const pin = document.getElementById("prof-pin").value.trim() || "1234";
      const codigoLink =
        document.getElementById("prof-codigo").value.trim() ||
        nome
          .toLowerCase()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/(^-|-$)/g, "");

      try {
        const criado = await inserirProfissionalUnidade(estado.unidade.id, {
          nome,
          especialidade: especialidade || null,
          codigo_link: codigoLink,
          ativo: true
        });
        if (criado?.id) salvarPinFuncionario(criado.id, pin);
        estado.avisoSistema = `Funcionário "${nome}" cadastrado com PIN "${pin}" e link/QR individual.`;
        [estado.profissionais, estado.todosProfissionais] = await Promise.all([
          listarProfissionaisUnidade(estado.unidade.id, true),
          listarProfissionaisUnidade(estado.unidade.id, false)
        ]);
        await prepararQrCodesVisiveis();
      } catch (err) {
        estado.avisoSistema = `Erro ao cadastrar funcionário: ${err.message}`;
      }
      render();
    });
  }

  document.querySelectorAll(".btn-salvar-pin").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (!exigirAssinaturaLiberada()) return;
      const id = btn.dataset.id;
      const inputPin = document.querySelector(`.input-novo-pin[data-id="${id}"]`);
      const novoPin = (inputPin?.value || "").trim();
      if (!novoPin) {
        estado.avisoSistema = "Digite um PIN antes de salvar.";
        render();
        return;
      }
      salvarPinFuncionario(id, novoPin);
      estado.avisoSistema = `PIN atualizado para "${novoPin}".`;
      render();
    });
  });

  document.querySelectorAll(".btn-toggle-prof").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!exigirAssinaturaLiberada()) return;
      const id = btn.dataset.id;
      const ativoAtual = btn.dataset.ativo === "true";
      if (!ativoAtual) {
        const planoAtual = obterPlanoAtivo();
        const ativosCount = estado.todosProfissionais.filter((p) => p.ativo !== false).length;
        if (ativosCount >= planoAtual.maxProfissionais) {
          estado.avisoSistema = `Limite do plano ${planoAtual.label} (${planoAtual.maxProfissionais} ativos) atingido para reativar.`;
          render();
          return;
        }
      }

      try {
        await atualizarStatusProfissionalUnidade(estado.unidade.id, id, !ativoAtual);
        [estado.profissionais, estado.todosProfissionais] = await Promise.all([
          listarProfissionaisUnidade(estado.unidade.id, true),
          listarProfissionaisUnidade(estado.unidade.id, false)
        ]);
      } catch (err) {
        estado.avisoSistema = `Erro ao alterar status: ${err.message}`;
      }
      render();
    });
  });

  const filtroMesFin = document.getElementById("filtro-mes-fin");
  if (filtroMesFin) {
    filtroMesFin.addEventListener("change", async (e) => {
      estado.mesFiltroFinanceiro = e.target.value || mesAtualIso;
      try {
        estado.agendamentosMes = await listarAgendamentosMes(
          estado.unidade.id,
          estado.mesFiltroFinanceiro
        );
      } catch (err) {
        estado.avisoSistema = `Erro ao carregar mês financeiro: ${err.message}`;
      }
      render();
    });
  }

  const btnFecharCaixa = document.getElementById("btn-fechar-caixa");
  if (btnFecharCaixa) {
    btnFecharCaixa.addEventListener("click", async () => {
      if (!exigirAssinaturaLiberada()) return;

      const ativosDia = estado.agendamentos.filter((a) => a.status_interno !== "cancelado");
      const totalDiaPrevisto = ativosDia.reduce((acc, a) => acc + Number(a.valor_total || 0), 0);
      const totalDiaConcluido = estado.agendamentos
        .filter((a) => a.status_interno === "concluido")
        .reduce((acc, a) => acc + Number(a.valor_total || 0), 0);

      const registro = {
        data_referencia: estado.dataFiltroAgenda,
        valor_concluido: totalDiaConcluido,
        valor_previsto: totalDiaPrevisto,
        total_atendimentos: ativosDia.length,
        responsavel: estado.usuarioAutenticado || estado.nivelAcesso.toUpperCase(),
        criado_em: new Date().toISOString()
      };

      const salvoBanco = await registrarFechamentoCaixaUnidade(estado.unidade.id, registro);
      const listaAtualizada = salvarFechamentoLocal(salvoBanco || registro);
      estado.fechamentosCaixa = salvoBanco
        ? [salvoBanco, ...listaAtualizada.filter((x) => x.criado_em !== salvoBanco.criado_em)]
        : listaAtualizada;

      estado.avisoSistema = `Fechamento de caixa registrado para ${estado.dataFiltroAgenda}: ${formatarMoeda(totalDiaConcluido)}.`;
      render();
    });
  }

  const formEstilo = document.getElementById("form-estilo-titular");
  if (formEstilo) {
    const atualizarPrevia = () => {
      const n = document.getElementById("estilo-nome")?.value || estado.unidade.nome;
      const cp = document.getElementById("estilo-cor-primaria")?.value || "#0f4c5c";
      const cd = document.getElementById("estilo-cor-destaque")?.value || "#15803d";
      const imgPrev = document.getElementById("preview-logo-estilo");
      if (imgPrev) imgPrev.src = gerarLogoDataUrl(n, cp, cd);
    };

    document.getElementById("estilo-nome")?.addEventListener("input", atualizarPrevia);
    document.getElementById("estilo-cor-primaria")?.addEventListener("input", atualizarPrevia);
    document.getElementById("estilo-cor-destaque")?.addEventListener("input", atualizarPrevia);

    formEstilo.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!exigirAssinaturaLiberada()) return;

      const nome = document.getElementById("estilo-nome").value.trim();
      const emailTitular = document.getElementById("estilo-email").value.trim();
      const corPrimaria = document.getElementById("estilo-cor-primaria").value;
      const corDestaque = document.getElementById("estilo-cor-destaque").value;
      const logoSvg = gerarLogoDataUrl(nome, corPrimaria, corDestaque);

      try {
        const atualizada = await atualizarEstilizacaoUnidade(estado.unidade.id, {
          nome,
          email_titular: emailTitular || estado.unidade.email_titular || null,
          cor_primaria: corPrimaria,
          cor_destaque: corDestaque,
          logo_svg_data: logoSvg,
          cor_travada: true
        });
        estado.unidade = {
          ...estado.unidade,
          ...atualizada
        };
        estado.qrCache = {};
        aplicarTemaUnidade(estado.unidade);
        await prepararQrCodesVisiveis();
        estado.avisoSistema = "Identidade, cores e logo salvos e travados com sucesso.";
      } catch (err) {
        estado.avisoSistema = `Erro ao salvar estilo: ${err.message}`;
      }
      render();
    });
  }

  const btnDestravar = document.getElementById("btn-destravar-estilo");
  if (btnDestravar) {
    btnDestravar.addEventListener("click", async () => {
      try {
        const atualizada = await atualizarEstilizacaoUnidade(estado.unidade.id, {
          cor_travada: false
        });
        estado.unidade = {
          ...estado.unidade,
          ...atualizada
        };
        estado.avisoSistema = "Estilo destravado pelo ADM Master para nova personalização.";
      } catch (err) {
        estado.avisoSistema = `Erro ao destravar estilo: ${err.message}`;
      }
      render();
    });
  }

  const formAssinaturaAdm = document.getElementById("form-assinatura-adm");
  if (formAssinaturaAdm) {
    formAssinaturaAdm.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!temAcessoAdm()) return;

      const carenciaMeses = Math.max(
        0,
        parseInt(document.getElementById("adm-carencia-meses")?.value || String(CARENCIA_PADRAO_MESES), 10)
      );
      const dataVencimento = (document.getElementById("adm-data-vencimento")?.value || "").trim() || null;
      const statusAssinatura = document.getElementById("adm-status-assinatura")?.value || "ativo";
      const bloqueadoPorAtraso = Boolean(document.getElementById("adm-bloqueio-manual")?.checked);

      try {
        const atualizada = await atualizarEstilizacaoUnidade(estado.unidade.id, {
          carencia_meses: carenciaMeses,
          data_vencimento: dataVencimento,
          status_assinatura: statusAssinatura,
          bloqueado_por_atraso: bloqueadoPorAtraso
        });
        estado.unidade = {
          ...estado.unidade,
          ...(atualizada || {}),
          carencia_meses: carenciaMeses,
          data_vencimento: dataVencimento,
          status_assinatura: statusAssinatura,
          bloqueado_por_atraso: bloqueadoPorAtraso
        };
        estado.avisoSistema = `Regras de assinatura atualizadas (Carência: ${carenciaMeses} meses • Tolerância: ${TOLERANCIA_ATRASO_DIAS} dias).`;
      } catch (err) {
        estado.avisoSistema = `Erro ao salvar regras de assinatura: ${err.message}`;
      }
      render();
    });
  }

  document.querySelectorAll(".btn-definir-plano").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!temAcessoAdm()) return;
      const codigoPlano = btn.dataset.plano;
      const planoObj = PLANOS_HORACERTA[codigoPlano];
      if (!planoObj) return;
      const carenciaAplicada = Number(planoObj.carenciaMeses ?? CARENCIA_PADRAO_MESES) || CARENCIA_PADRAO_MESES;

      try {
        const atualizada = await atualizarEstilizacaoUnidade(estado.unidade.id, {
          plano_faixa: planoObj.codigo,
          valor_mensal: planoObj.valorMensal,
          carencia_meses: carenciaAplicada
        });
        estado.unidade = {
          ...estado.unidade,
          ...(atualizada || {}),
          plano_faixa: planoObj.codigo,
          valor_mensal: planoObj.valorMensal,
          carencia_meses: carenciaAplicada
        };
        estado.avisoSistema = `Plano "${planoObj.label}" (${formatarMoeda(planoObj.valorMensal)}/mês • Carência: ${carenciaAplicada} meses) aplicado à unidade.`;
      } catch (err) {
        estado.avisoSistema = `Erro ao atualizar plano: ${err.message}`;
      }
      render();
    });
  });

  document.querySelectorAll(".btn-baixar-insumo").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!exigirAssinaturaLiberada()) return;
      const id = btn.dataset.id;
      const atual = Number(btn.dataset.qtd);
      if (atual <= 0) return;
      try {
        const atualizado = await atualizarQuantidadeInsumo(estado.unidade.id, id, atual - 1);
        estado.insumos = estado.insumos.map((item) =>
          String(item.id) === String(id) ? atualizado : item
        );
      } catch (err) {
        estado.avisoSistema = `Erro ao baixar insumo: ${err.message}`;
      }
      render();
    });
  });
}

function render() {
  if (estado.modoInterno) {
    renderVisaoInterna();
  } else {
    renderVisaoCliente();
  }
}

carregarDados();
