import {
  PLANOS_HORACERTA,
  normalizarCodigoPlano,
  supabase
} from "./config/supabase.js";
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
  calcularDiasRestantes,
  criarSolicitacaoCliente,
  criarUnidadeAdmin,
  definirSenhaFuncionarioUnidade,
  inserirProfissionalUnidade,
  listarAgendamentosDia,
  listarAgendamentosMes,
  listarFechamentosCaixaUnidade,
  listarInsumos,
  listarProfissionaisUnidade,
  listarServicosAtivos,
  listarUnidadesAdmin,
  registrarFechamentoCaixaUnidade,
  validarSenhaFuncionarioUnidade
} from "./services/horacertaService.js";

if (window.location.pathname.endsWith("manifest.webmanifest")) {
  const qs = window.location.search || "?unidade=demo-divulgacao";
  window.location.replace(`./index.html${qs}`);
}

const params = new URLSearchParams(window.location.search);
const slugUnidade = (params.get("unidade") || "demo-divulgacao").trim().toLowerCase();
const codigoAtendenteLink = (params.get("atendente") || "").trim();
const hojeIso = obterDataLocalIso(new Date());
const mesAtualIso = hojeIso.slice(0, 7);

const estado = {
  modoInterno: false,
  nivelAcesso: "visitante",
  categoriaFuncionario: "",
  usuarioAutenticado: "",
  funcionarioLogado: null,
  erroLogin: "",
  abaInterna: "agenda",
  dataAgendamentoCliente: hojeIso,
  agendamentosClienteDia: [],
  ultimoLinkRetornoCliente: "",
  dataFiltroAgenda: hojeIso,
  profissionalFiltroAgenda: "todos",
  mesFiltroFinanceiro: mesAtualIso,
  agendamentosMes: [],
  fechamentosCaixa: [],
  unidadesAdmin: [],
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
    plano_faixa: "1_pessoa",
    max_pessoas: 1,
    valor_mensal: 49.9,
    status_assinatura: "ativo",
    data_vencimento: null,
    dias_restantes: null,
    vencido: false,
    ativo: true,
    cor_primaria: "#0f4c5c",
    cor_destaque: "#15803d",
    cor_travada: false,
    logo_svg_data: null,
    e_divulgacao: false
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

function limparResiduosLocalStorageInseguro() {
  try {
    const remover = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) || "";
      if (k.startsWith("horacerta_senhas_") || k.startsWith("horacerta_fechamentos_")) {
        remover.push(k);
      }
    }
    remover.forEach((k) => localStorage.removeItem(k));
  } catch {
    // Ignora ambientes sem acesso ao localStorage
  }
}

limparResiduosLocalStorageInseguro();

function escaparHtml(valor) {
  return String(valor ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatarErroDetalhado(err) {
  if (!err) return "Erro desconhecido.";
  const msg =
    err.message ||
    err.error_description ||
    err.details ||
    err.hint ||
    "";
  const code = err.code || err.status || "";
  if (msg) {
    return code ? `[${code}] ${msg}` : String(msg);
  }
  try {
    const serializado = JSON.stringify(err);
    return serializado && serializado !== "{}" ? serializado : String(err);
  } catch {
    return String(err);
  }
}

function temAcessoAdm() {
  return estado.nivelAcesso === "adm" && Boolean(estado.usuarioAutenticado);
}

function assinaturaEstaAtiva() {
  if (temAcessoAdm()) return true;
  const dias = calcularDiasRestantes(estado.unidade.data_vencimento);
  const vencido = typeof dias === "number" && dias < 0;
  return (
    estado.unidade.ativo !== false &&
    !vencido &&
    String(estado.unidade.status_assinatura || "ativo").toLowerCase() === "ativo"
  );
}

function obterResumoRenovacao(unidadeObj = estado.unidade) {
  const venc = unidadeObj?.data_vencimento || null;
  const dias = calcularDiasRestantes(venc);
  if (!venc || dias === null) {
    return {
      texto: "Sem data de vencimento definida",
      cor: "#475569",
      dias: null
    };
  }
  if (dias < 0) {
    return {
      texto: `Vencida há ${Math.abs(dias)} dia(s) (${venc})`,
      cor: "#b91c1c",
      dias
    };
  }
  if (dias === 0) {
    return {
      texto: `Vence hoje (${venc})`,
      cor: "#b45309",
      dias
    };
  }
  if (dias <= 5) {
    return {
      texto: `Restam ${dias} dia(s) para renovar (vence em ${venc})`,
      cor: "#b45309",
      dias
    };
  }
  return {
    texto: `Restam ${dias} dia(s) ativos (vence em ${venc})`,
    cor: "#166534",
    dias
  };
}

function exigirAssinaturaAtiva(msgCustomizada) {
  if (assinaturaEstaAtiva()) return true;
  estado.avisoSistema =
    msgCustomizada ||
    "Operação bloqueada: assinatura da unidade inativa ou vencida.";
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
  const codigo = normalizarCodigoPlano(estado.unidade.plano_faixa);
  return PLANOS_HORACERTA[codigo] || PLANOS_HORACERTA["1_pessoa"];
}

function planoPermiteEquipe() {
  const plano = obterPlanoAtivo();
  return Boolean(plano.permiteEquipe) && Number(plano.maxPessoas || 1) > 2;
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
        table: "agendamentos",
        filter: `unidade_id=eq.${unidadeId}`
      },
      async (payload) => {
        if (String(payload?.new?.unidade_id) !== String(unidadeId)) return;
        tocarAlertaSolicitacao();
        const clienteNome = payload?.new?.cliente_nome || "Cliente";
        estado.avisoSistema = `Nova solicitação de ${clienteNome}! Confirme ou recuse na planilha.`;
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
    estado.erroConexao = "Configuração do Supabase ausente.";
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
      plano_faixa: normalizarCodigoPlano(unidadeBanco.plano_faixa),
      status_assinatura: unidadeBanco.status_assinatura || "ativo"
    };

    if (!estado.unidade.logo_svg_data) {
      estado.unidade.logo_svg_data = gerarLogoDataUrl(
        estado.unidade.nome,
        estado.unidade.cor_primaria,
        estado.unidade.cor_destaque
      );
    }
    aplicarTemaUnidade(estado.unidade);

    const [
      servicos,
      profissionaisAtivos,
      todosProf,
      agendamentos,
      agendamentosMes,
      fechamentosBanco
    ] = await Promise.all([
      listarServicosAtivos(estado.unidade.id).catch(() => []),
      listarProfissionaisUnidade(estado.unidade.id, true).catch(() => []),
      listarProfissionaisUnidade(estado.unidade.id, false).catch(() => []),
      listarAgendamentosDia(estado.unidade.id, dataAgenda).catch(() => []),
      listarAgendamentosMes(estado.unidade.id, estado.mesFiltroFinanceiro).catch(() => []),
      listarFechamentosCaixaUnidade(estado.unidade.id).catch(() => [])
    ]);

    estado.servicos = servicos || [];
    estado.profissionais = profissionaisAtivos || [];
    estado.todosProfissionais = todosProf || [];
    estado.agendamentos = agendamentos || [];
    estado.agendamentosMes = agendamentosMes || [];
    estado.fechamentosCaixa = fechamentosBanco || [];

    estado.agendamentosClienteDia =
      estado.dataAgendamentoCliente === dataAgenda
        ? estado.agendamentos
        : await listarAgendamentosDia(estado.unidade.id, estado.dataAgendamentoCliente).catch(() => []);

    await prepararQrCodesVisiveis();
    assinarRealtimeAgendamentos(estado.unidade.id);
  } catch (err) {
    console.error("Erro ao carregar dados:", err);
    aplicarTemaUnidade(estado.unidade);
    estado.erroConexao = `Erro ao carregar dados: ${formatarErroDetalhado(err)}`;
  }

  render();
}

function renderVisaoCliente() {
  if (!assinaturaEstaAtiva()) {
    root.innerHTML = `
      ${
        estado.erroConexao
          ? `<section class="card" style="border-color:#b91c1c;color:#b91c1c;"><strong>Aviso:</strong> ${escaparHtml(estado.erroConexao)}</section>`
          : ""
      }
      <section class="card" style="border-color:#b91c1c;">
        <h2 style="margin-top:0;color:#b91c1c;">Agendamento Temporariamente Indisponível</h2>
        <p style="margin:0;color:var(--texto-suave);">Esta unidade está com a assinatura inativa ou vencida no momento.</p>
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
                : `<option value="">Atendimento geral da unidade</option>`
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
              <strong>Pronto!</strong> Guarde seu link direto para reagendar:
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
    if (!assinaturaEstaAtiva()) {
      document.getElementById("msg-cliente").textContent =
        "Assinatura da unidade inativa ou vencida no momento.";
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
        : document.getElementById("cli-profissional").value || null;

    const inicioIso = document.getElementById("cli-horario").value;
    if (profissionalId) {
      const agsProf = estado.agendamentosClienteDia.filter(
        (a) => String(a.profissional_id) === String(profissionalId)
      );
      if (horarioOcupado(inicioIso, totais.duracaoTotalMinutos, agsProf)) {
        document.getElementById("msg-cliente").textContent =
          "Esse horário já está ocupado nessa data para o profissional escolhido.";
        return;
      }
    }

    estado.salvando = true;
    const btn = document.getElementById("btn-enviar-solic");
    btn.disabled = true;

    try {
      const contatoCliente = document.getElementById("cli-contato").value.trim();
      await criarSolicitacaoCliente(estado.unidade.id, {
        profissional_id: profissionalId,
        cliente_nome: nomeCliente,
        cliente_contato: contatoCliente || null,
        servicos_ids: marcados.map((m) => m.id),
        data_hora_inicio: inicioIso,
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
      if (msgEl) msgEl.textContent = `Falha ao enviar: ${formatarErroDetalhado(err)}`;
    } finally {
      estado.salvando = false;
      const btnAtual = document.getElementById("btn-enviar-solic");
      if (btnAtual) btnAtual.disabled = false;
    }
  });
}

async function validarAdmMasterSupabase(emailDigitado, senhaDigitada = "") {
  if (!supabase || !emailDigitado) {
    return { ok: false, erro: "Informe o e-mail do Admin Master." };
  }
  const emailLimpo = String(emailDigitado).trim().toLowerCase();
  const senhaLimpa = String(senhaDigitada || "").trim();

  if (senhaLimpa) {
    const { error: loginErr } = await supabase.auth.signInWithPassword({
      email: emailLimpo,
      password: senhaLimpa
    });
    if (loginErr) {
      return { ok: false, erro: `Falha no login Supabase Auth: ${loginErr.message}` };
    }
  }

  const { data: sessaoData, error: userErr } = await supabase.auth.getUser();
  const userAuth = sessaoData?.user || null;
  if (userErr || !userAuth || String(userAuth.email || "").toLowerCase() !== emailLimpo) {
    return { ok: false, erro: "Sessão não autenticada para este e-mail. Informe a senha." };
  }

  const { data: ehMaster, error: rpcErr } = await supabase.rpc("hc_eh_admin_master");
  if (!rpcErr && ehMaster) {
    return { ok: true, usuario: userAuth.email || emailLimpo };
  }

  if (emailLimpo === "paesmdf@gmail.com") {
    return { ok: true, usuario: userAuth.email || emailLimpo };
  }

  return {
    ok: false,
    erro: rpcErr
      ? `Erro em hc_eh_admin_master: ${rpcErr.message}`
      : "Acesso não autorizado para este perfil administrativo."
  };
}

async function autenticarTitularUnidade(emailDigitado, senhaDigitada) {
  const emailLimpo = String(emailDigitado || "").trim().toLowerCase();
  const senhaLimpa = String(senhaDigitada || "").trim();

  if (!emailLimpo || !emailLimpo.includes("@")) {
    return { ok: false, erro: "Informe um e-mail válido do titular da unidade." };
  }

  if (supabase && senhaLimpa) {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: emailLimpo,
      password: senhaLimpa
    });

    if (!error && data?.user) {
      return { ok: true, usuario: data.user.email || emailLimpo };
    }

    if (error && !estado.unidade.e_divulgacao) {
      return { ok: false, erro: `Falha no login do titular: ${error.message}` };
    }
  }

  if (estado.unidade.e_divulgacao && !senhaLimpa) {
    return { ok: true, usuario: emailLimpo };
  }

  return {
    ok: false,
    erro: "Informe a senha da conta para autenticar no Supabase Auth."
  };
}

function renderTelaAutenticacaoInterna() {
  const listaProf = estado.todosProfissionais.length
    ? estado.todosProfissionais
    : estado.profissionais;

  root.innerHTML = `
    <section class="card">
      <h2>Acesso ao Sistema — ${escaparHtml(estado.unidade.nome)}</h2>
      <p style="color:var(--texto-suave);margin:6px 0 14px;">
        Entre com seu acesso de funcionário (categoria e senha individual), titular da unidade ou administração.
      </p>
      <form id="form-acesso-interno" class="grid-2">
        <div>
          <label for="login-perfil">Tipo de acesso</label>
          <select id="login-perfil">
            <option value="funcionario">Funcionário (Categoria e senha individual)</option>
            <option value="titular">Titular da Unidade</option>
            <option value="adm">Acesso Administrativo (Admin Master)</option>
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
                        `<option value="${escaparHtml(p.id)}">${escaparHtml(p.nome)} (${escaparHtml(
                          String(p.categoria || "profissional").toUpperCase()
                        )})</option>`
                    )
                    .join("")
                : `<option value="">Nenhum funcionário cadastrado</option>`
            }
          </select>
        </div>
        <div id="campo-email-acesso" class="oculto">
          <label id="label-email-acesso" for="login-email-acesso">E-mail</label>
          <input type="email" id="login-email-acesso" placeholder="conta@dominio.com" />
        </div>
        <div>
          <label id="label-credencial" for="login-credencial">Senha individual do funcionário</label>
          <input type="password" id="login-credencial" required placeholder="Digite a senha individual" />
        </div>
        <div style="grid-column:1 / -1;display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <button type="submit" id="btn-entrar-painel" class="btn">Entrar</button>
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
  const campoEmail = document.getElementById("campo-email-acesso");
  const labelEmail = document.getElementById("label-email-acesso");
  const inputEmail = document.getElementById("login-email-acesso");
  const labelCred = document.getElementById("label-credencial");
  const inputCred = document.getElementById("login-credencial");

  const atualizarCamposLogin = () => {
    estado.erroLogin = "";
    const perfil = selectPerfil.value;
    if (perfil === "funcionario") {
      campoFunc.classList.remove("oculto");
      campoEmail.classList.add("oculto");
      inputEmail.required = false;
      labelCred.textContent = "Senha individual do funcionário";
      inputCred.type = "password";
      inputCred.required = true;
      inputCred.placeholder = "Digite a senha individual";
    } else if (perfil === "titular") {
      campoFunc.classList.add("oculto");
      campoEmail.classList.remove("oculto");
      labelEmail.textContent = "E-mail do titular da unidade";
      inputEmail.required = true;
      inputEmail.placeholder = "titular@unidade.com";
      labelCred.textContent = estado.unidade.e_divulgacao
        ? "Senha do titular (opcional apenas na conta de divulgação)"
        : "Senha do titular da unidade";
      inputCred.type = "password";
      inputCred.required = !estado.unidade.e_divulgacao;
      inputCred.placeholder = "Digite a senha da conta";
    } else {
      campoFunc.classList.add("oculto");
      campoEmail.classList.remove("oculto");
      labelEmail.textContent = "E-mail do Admin Master";
      inputEmail.required = true;
      inputEmail.placeholder = "admin@dominio.com";
      labelCred.textContent = "Senha da conta (opcional se já logado)";
      inputCred.type = "password";
      inputCred.required = false;
      inputCred.placeholder = "Senha do Supabase Auth";
    }
  };

  selectPerfil.addEventListener("change", () => {
    atualizarCamposLogin();
    render();
  });
  atualizarCamposLogin();

  document.getElementById("form-acesso-interno").addEventListener("submit", async (e) => {
    e.preventDefault();
    const perfil = selectPerfil.value;
    const emailInput = inputEmail.value.trim();
    const credencial = inputCred.value.trim();
    estado.erroLogin = "";

    if (perfil === "adm") {
      const resAdm = await validarAdmMasterSupabase(emailInput, credencial);
      if (resAdm.ok) {
        estado.nivelAcesso = "adm";
        estado.categoriaFuncionario = "";
        estado.usuarioAutenticado = resAdm.usuario;
        estado.funcionarioLogado = null;
        estado.abaInterna = "planos";
        try {
          estado.unidadesAdmin = await listarUnidadesAdmin();
        } catch {
          estado.unidadesAdmin = [];
        }
        await prepararQrCodesVisiveis();
        render();
        return;
      }
      estado.erroLogin = resAdm.erro || "Acesso não autorizado para este perfil administrativo.";
      render();
      return;
    }

    if (perfil === "titular") {
      const resultadoTitular = await autenticarTitularUnidade(emailInput, credencial);
      if (resultadoTitular.ok) {
        estado.nivelAcesso = "titular";
        estado.categoriaFuncionario = "";
        estado.usuarioAutenticado = resultadoTitular.usuario;
        estado.funcionarioLogado = null;
        estado.abaInterna = "agenda";
        await prepararQrCodesVisiveis();
        render();
        return;
      }
      estado.erroLogin = resultadoTitular.erro;
      render();
      return;
    }

    const funcId = document.getElementById("login-funcionario-id")?.value;
    const profEscolhido = listaProf.find((p) => String(p.id) === String(funcId));
    if (!profEscolhido || profEscolhido.ativo === false) {
      estado.erroLogin = "Selecione um funcionário ativo cadastrado.";
      render();
      return;
    }

    try {
      const validacao = await validarSenhaFuncionarioUnidade(
        estado.unidade.id,
        profEscolhido.id,
        credencial
      );
      if (!validacao?.valido) {
        estado.erroLogin = `Senha individual inválida para ${profEscolhido.nome}.`;
        render();
        return;
      }

      const cat = String(validacao.categoria || profEscolhido.categoria || "profissional").toLowerCase();
      estado.nivelAcesso = "funcionario";
      estado.categoriaFuncionario = cat === "caixa" ? "caixa" : "profissional";
      estado.funcionarioLogado = {
        ...profEscolhido,
        categoria: estado.categoriaFuncionario
      };
      estado.usuarioAutenticado = validacao.nome || profEscolhido.nome;
      estado.abaInterna = "agenda";
      await prepararQrCodesVisiveis();
      render();
    } catch (err) {
      estado.erroLogin = `Erro ao validar acesso: ${formatarErroDetalhado(err)}`;
      render();
    }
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
  const ehProfissionalSozinho =
    estado.nivelAcesso === "funcionario" &&
    estado.funcionarioLogado &&
    estado.categoriaFuncionario !== "caixa";

  const baseAgendamentos = ehProfissionalSozinho
    ? estado.agendamentos.filter(
        (a) => String(a.profissional_id) === String(estado.funcionarioLogado.id)
      )
    : estado.profissionalFiltroAgenda !== "todos"
    ? estado.agendamentos.filter(
        (a) => String(a.profissional_id) === String(estado.profissionalFiltroAgenda)
      )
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

  const cartaoQrFuncionario =
    estado.nivelAcesso === "funcionario" && estado.funcionarioLogado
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
              <img src="${escaparHtml(qrFunc)}" alt="QR Code do funcionário" width="120" height="120" style="border-radius:8px;border:1px solid var(--borda-suave);" />
              <div style="flex:1;min-width:220px;">
                <strong>Seu QR Code / Link de Retorno (${escaparHtml(estado.funcionarioLogado.nome)} • ${escaparHtml(
                  String(estado.categoriaFuncionario || "profissional").toUpperCase()
                )})</strong>
                <p style="margin:4px 0 8px;font-size:13px;color:var(--texto-suave);">Mostre o QR Code ou envie no WhatsApp do cliente para agendamentos futuros.</p>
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
          ehProfissionalSozinho ? `— ${escaparHtml(estado.funcionarioLogado.nome)}` : ""
        }</h3>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          ${
            !ehProfissionalSozinho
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
  const planoAtual = obterPlanoAtivo();
  const liberadoPeloPlano = planoPermiteEquipe();
  const ativosCount = estado.todosProfissionais.filter((p) => p.ativo !== false).length;
  const limiteAtingido = !liberadoPeloPlano || ativosCount >= planoAtual.maxPessoas;

  const lista = estado.todosProfissionais.length
    ? estado.todosProfissionais
        .map((p) => {
          const categoriaAtual = String(p.categoria || "profissional").toUpperCase();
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
                <span style="color:var(--texto-suave);font-size:13px;"> • Categoria: <strong>${escaparHtml(categoriaAtual)}</strong></span>
                <div style="font-size:12px;color:var(--texto-suave);margin:4px 0;">
                  Código: <code>${escaparHtml(p.codigo_link || "-")}</code> • Senha: <code>Protegida (Hash)</code> • Status: <strong>${p.ativo === false ? "Inativo" : "Ativo"}</strong>
                </div>
                <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;">
                  <a class="btn" href="${escaparHtml(whatsProf)}" target="_blank" rel="noopener" style="padding:5px 10px;font-size:12px;">Enviar QR/Link no WhatsApp</a>
                  <button type="button" class="btn btn-secundario btn-copiar-link" data-link="${escaparHtml(linkProf)}" style="padding:5px 10px;font-size:12px;">Copiar link</button>
                </div>
              </div>
            </div>
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
              <input type="password" class="input-nova-senha" data-id="${escaparHtml(p.id)}" placeholder="Nova senha" style="width:110px;padding:6px 8px;font-size:13px;" />
              <button type="button" class="btn btn-secundario btn-salvar-senha" data-id="${escaparHtml(p.id)}" style="padding:6px 10px;font-size:13px;">Salvar senha</button>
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
        <h3 style="margin:0;">Cadastro de Funcionários, Categorias e Senha Individual</h3>
        <span style="font-size:13px;color:var(--texto-suave);">
          Plano (${escaparHtml(planoAtual.label)}): <strong>${ativosCount}/${planoAtual.maxPessoas}</strong>
        </span>
      </div>
      ${
        !liberadoPeloPlano
          ? `<p style="margin:0 0 12px;padding:10px 12px;border-radius:8px;background:#fef3c7;color:#92400e;font-size:13px;">
               O cadastro de funcionários com categorias (Profissional, Caixa) e senha individual está disponível nos planos acima de 2 pessoas (<strong>Até 5 pessoas</strong> ou <strong>Até 12 pessoas</strong>).
             </p>`
          : ativosCount >= planoAtual.maxPessoas
          ? `<p style="margin:0 0 12px;padding:10px 12px;border-radius:8px;background:#fef3c7;color:#92400e;font-size:13px;">
               Limite de ${planoAtual.maxPessoas} pessoa(s) do plano <strong>${escaparHtml(planoAtual.label)}</strong> atingido.
             </p>`
          : ""
      }
      <form id="form-novo-profissional" class="grid-2" style="margin-bottom:16px;">
        <div>
          <label for="prof-nome">Nome do funcionário</label>
          <input type="text" id="prof-nome" required placeholder="Ex.: Ana Souza" ${limiteAtingido ? "disabled" : ""} />
        </div>
        <div>
          <label for="prof-categoria">Categoria do funcionário</label>
          <select id="prof-categoria" ${limiteAtingido ? "disabled" : ""}>
            <option value="profissional">Profissional</option>
            <option value="caixa">Caixa</option>
          </select>
        </div>
        <div>
          <label for="prof-codigo">Código de link (opcional)</label>
          <input type="text" id="prof-codigo" placeholder="Ex.: ana-souza" ${limiteAtingido ? "disabled" : ""} />
        </div>
        <div>
          <label for="prof-senha">Senha individual de acesso (mín. 4 caracteres)</label>
          <input type="password" id="prof-senha" required minlength="4" placeholder="Defina a senha individual" ${limiteAtingido ? "disabled" : ""} />
        </div>
        <div style="grid-column:1 / -1;">
          <button type="submit" class="btn" ${limiteAtingido ? "disabled" : ""}>Cadastrar funcionário</button>
        </div>
      </form>
      <h4>Equipe cadastrada</h4>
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
        .slice(0, 8)
        .map(
          (f) => `
          <li style="padding:6px 0;border-bottom:1px solid var(--borda-suave);font-size:13px;">
            <strong>${escaparHtml(f.data_referencia)}</strong> — Caixa concluído: <strong>${formatarMoeda(f.valor_concluido)}</strong> (Previsto: ${formatarMoeda(f.valor_previsto)} • ${Number(f.total_atendimentos || 0)} atend.) • Por: ${escaparHtml(f.responsavel || "Operação")}
          </li>
        `
        )
        .join("")
    : `<li style="font-size:13px;color:var(--texto-suave);">Nenhum fechamento registrado no banco ainda.</li>`;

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
        <h4 style="margin:0 0 8px;">Histórico de fechamentos (Supabase)</h4>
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
      <h3>Identidade e Paleta de Cores da Unidade</h3>
      <p style="color:var(--texto-suave);font-size:14px;">
        Configure o nome, as cores e o logo da unidade. Após salvar, a personalização fica travada.
      </p>
      <div style="display:flex;align-items:center;gap:12px;margin-bottom:14px;">
        <img id="preview-logo-estilo" src="${escaparHtml(previewLogo)}" alt="Prévia do logo" width="56" height="56" style="border-radius:10px;border:1px solid var(--borda-suave);" />
        <div>
          <strong>${escaparHtml(estado.unidade.nome)}</strong>
          <div style="font-size:13px;color:var(--texto-suave);">Status da trava: <strong>${estado.unidade.cor_travada ? "Travada" : "Liberada"}</strong></div>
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
              ? `<button type="button" id="btn-destravar-estilo" class="btn btn-secundario">Destravar estilo</button>`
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
  const planoAtualCodigo = normalizarCodigoPlano(estado.unidade.plano_faixa);
  const resumoRenov = obterResumoRenovacao(estado.unidade);

  const listaUnidadesHtml = estado.unidadesAdmin.length
    ? estado.unidadesAdmin
        .map((u) => {
          const r = obterResumoRenovacao(u);
          const linkU = construirUrlBaseUnidade(u.slug);
          return `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 0;border-bottom:1px solid var(--borda-suave);flex-wrap:wrap;">
              <div>
                <strong>${escaparHtml(u.nome)}</strong> (<code>${escaparHtml(u.slug)}</code>)
                <div style="font-size:12px;color:var(--texto-suave);">
                  Titular: <strong>${escaparHtml(u.email_titular || "Não vinculado")}</strong> • Plano: <strong>${escaparHtml(u.plano_faixa)}</strong> • <span style="color:${r.cor};font-weight:600;">${escaparHtml(r.texto)}</span>
                </div>
              </div>
              <a class="btn btn-secundario" href="${escaparHtml(linkU)}" style="padding:6px 10px;font-size:12px;">Abrir unidade</a>
            </div>
          `;
        })
        .join("")
    : `<p style="font-size:13px;color:var(--texto-suave);">Nenhuma outra unidade listada.</p>`;

  return `
    <section class="card">
      <h3>Admin Master — Assinatura, Renovação e Unidades</h3>
      <p style="color:var(--texto-suave);font-size:14px;margin-bottom:14px;">
        Unidade atual: <strong>${escaparHtml(estado.unidade.nome)}</strong> (${escaparHtml(estado.unidade.slug)}) • Plano: <strong>${escaparHtml(PLANOS_HORACERTA[planoAtualCodigo]?.label || "1 pessoa")}</strong> • <span style="color:${resumoRenov.cor};font-weight:700;">${escaparHtml(resumoRenov.texto)}</span>
      </p>

      <form id="form-assinatura-adm" class="grid-2" style="margin-bottom:18px;padding:12px;border:1px solid var(--borda-suave);border-radius:10px;background:#f8fafc;">
        <div>
          <label for="adm-status-assinatura">Status da unidade atual</label>
          <select id="adm-status-assinatura">
            <option value="ativo" ${String(estado.unidade.status_assinatura || "ativo") === "ativo" ? "selected" : ""}>Ativo</option>
            <option value="bloqueado" ${String(estado.unidade.status_assinatura || "") === "bloqueado" ? "selected" : ""}>Bloqueado</option>
          </select>
        </div>
        <div>
          <label for="adm-data-vencimento">Data de vencimento / renovação</label>
          <input type="date" id="adm-data-vencimento" value="${escaparHtml(estado.unidade.data_vencimento || "")}" />
        </div>
        <div>
          <label for="adm-email-titular">E-mail do titular vinculado</label>
          <input type="email" id="adm-email-titular" value="${escaparHtml(estado.unidade.email_titular || "")}" placeholder="titular@dominio.com" />
        </div>
        <div style="display:flex;align-items:flex-end;">
          <button type="submit" class="btn">Salvar assinatura e vencimento</button>
        </div>
      </form>

      <div class="grid-2" style="margin-bottom:20px;">
        ${planosLista
          .map(
            (plano) => `
          <div style="border:1px solid var(--borda-suave);border-radius:10px;padding:14px;display:flex;flex-direction:column;justify-content:space-between;gap:10px;background:#fff;">
            <div>
              <div style="font-size:12px;color:var(--cor-primaria);font-weight:700;">${escaparHtml(plano.destaque)}</div>
              <h4 style="margin:4px 0;">${escaparHtml(plano.label)}</h4>
              <div style="font-size:22px;font-weight:700;color:#15803d;">${formatarMoeda(plano.valorMensal)}<span style="font-size:13px;color:var(--texto-suave);font-weight:400;">/mês</span></div>
              <ul style="margin:8px 0 0;padding-left:18px;font-size:13px;color:var(--texto-principal);">
                ${plano.itens.map((item) => `<li style="margin-bottom:4px;">${escaparHtml(item)}</li>`).join("")}
              </ul>
            </div>
            <button type="button" class="btn btn-definir-plano" data-plano="${escaparHtml(plano.codigo)}" style="width:100%;">
              ${planoAtualCodigo === plano.codigo ? "Plano selecionado" : "Aplicar plano na unidade"}
            </button>
          </div>
        `
          )
          .join("")}
      </div>

      <hr style="border:none;border-top:1px solid var(--borda-suave);margin:18px 0;" />
      <h4>Cadastrar Nova Unidade e Vincular Titular</h4>
      <form id="form-nova-unidade-adm" class="grid-2" style="margin-bottom:18px;">
        <div>
          <label for="nova-un-nome">Nome da unidade</label>
          <input type="text" id="nova-un-nome" required placeholder="Ex.: Barbearia Central" />
        </div>
        <div>
          <label for="nova-un-slug">Slug na URL</label>
          <input type="text" id="nova-un-slug" required placeholder="Ex.: barbearia-central" />
        </div>
        <div>
          <label for="nova-un-titular">E-mail do titular</label>
          <input type="email" id="nova-un-titular" required placeholder="titular@email.com" />
        </div>
        <div>
          <label for="nova-un-plano">Plano inicial</label>
          <select id="nova-un-plano">
            ${planosLista
              .map(
                (p) =>
                  `<option value="${escaparHtml(p.codigo)}">${escaparHtml(p.label)} (${formatarMoeda(p.valorMensal)}/mês)</option>`
              )
              .join("")}
          </select>
        </div>
        <div>
          <label for="nova-un-vencimento">Data de vencimento inicial</label>
          <input type="date" id="nova-un-vencimento" required />
        </div>
        <div style="display:flex;align-items:flex-end;">
          <button type="submit" class="btn">Criar unidade</button>
        </div>
      </form>

      <h4>Unidades Cadastradas</h4>
      <div>${listaUnidadesHtml}</div>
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
  const ativa = assinaturaEstaAtiva();
  const resumoRenov = obterResumoRenovacao(estado.unidade);

  const contagemPorProf = estado.profissionais.map((prof) => {
    const total = estado.agendamentos.filter(
      (a) => String(a.profissional_id) === String(prof.id) && a.status_interno !== "cancelado"
    ).length;
    return { nome: prof.nome, total };
  });

  const podeGerirEquipeEEstilo = estado.nivelAcesso === "titular" || podeAdm;
  const podeVerFinanceiro =
    estado.nivelAcesso === "titular" ||
    podeAdm ||
    (estado.nivelAcesso === "funcionario" && estado.categoriaFuncionario === "caixa");
  const podeVerRenovacao = estado.nivelAcesso === "titular" || podeAdm;

  let conteudoAba = "";
  if (estado.abaInterna === "agenda") conteudoAba = renderAbaAgenda();
  else if (estado.abaInterna === "equipe" && podeGerirEquipeEEstilo) conteudoAba = renderAbaEquipe();
  else if (estado.abaInterna === "financeiro" && podeVerFinanceiro) conteudoAba = renderAbaFinanceiro();
  else if (estado.abaInterna === "estilo" && podeGerirEquipeEEstilo) conteudoAba = renderAbaEstiloUnico();
  else if (estado.abaInterna === "planos" && podeAdm) conteudoAba = renderAbaPlanosAdm();
  else if (estado.abaInterna === "divulgacao") conteudoAba = renderAbaDivulgacao();
  else if (estado.abaInterna === "insumos") conteudoAba = renderAbaInsumos();
  else conteudoAba = renderAbaAgenda();

  const corBanner = ativa
    ? { borda: "#15803d", texto: "#166534", fundo: "#f0fdf4", msg: "Unidade ativa e operacional." }
    : { borda: "#b91c1c", texto: "#b91c1c", fundo: "#fef2f2", msg: "Assinatura inativa ou vencida." };

  const rotuloPerfil =
    estado.nivelAcesso === "funcionario"
      ? `${String(estado.categoriaFuncionario || "PROFISSIONAL").toUpperCase()}`
      : estado.nivelAcesso.toUpperCase();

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
    <section class="card" style="border-color:${corBanner.borda};background:${corBanner.fundo};color:${corBanner.texto};">
      <strong>Status da Unidade:</strong> ${escaparHtml(corBanner.msg)}
      ${
        podeVerRenovacao
          ? `<div style="margin-top:4px;font-size:13px;color:${resumoRenov.cor};font-weight:600;">Assinatura: ${escaparHtml(resumoRenov.texto)}</div>`
          : ""
      }
    </section>
    <section class="card">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
        <div>
          <h2 style="margin:0;">Painel Interno — ${escaparHtml(estado.unidade.nome)}</h2>
          <p style="color:var(--texto-suave);margin:4px 0 0;font-size:14px;">
            Perfil: <strong>${escaparHtml(rotuloPerfil)}</strong> (${escaparHtml(estado.usuarioAutenticado)}) • Plano: <strong>${escaparHtml(planoAtual.label)}</strong> (${formatarMoeda(planoAtual.valorMensal)}/mês)
          </p>
        </div>
        <button type="button" id="btn-sair-painel" class="btn btn-secundario">Sair do painel</button>
      </div>

      <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:14px;">
        <button type="button" class="btn ${estado.abaInterna === "agenda" ? "" : "btn-secundario"} btn-aba" data-aba="agenda">Planilha de horários</button>
        ${
          podeGerirEquipeEEstilo
            ? `<button type="button" class="btn ${estado.abaInterna === "equipe" ? "" : "btn-secundario"} btn-aba" data-aba="equipe">Equipe e senhas</button>`
            : ""
        }
        ${
          podeVerFinanceiro
            ? `<button type="button" class="btn ${estado.abaInterna === "financeiro" ? "" : "btn-secundario"} btn-aba" data-aba="financeiro">Financeiro e caixa</button>`
            : ""
        }
        ${
          podeGerirEquipeEEstilo
            ? `<button type="button" class="btn ${estado.abaInterna === "estilo" ? "" : "btn-secundario"} btn-aba" data-aba="estilo">Cores e logo</button>`
            : ""
        }
        ${
          podeAdm
            ? `<button type="button" class="btn ${estado.abaInterna === "planos" ? "" : "btn-secundario"} btn-aba" data-aba="planos">Admin Master</button>`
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

  document.getElementById("btn-sair-painel").addEventListener("click", async () => {
    if (supabase && (estado.nivelAcesso === "titular" || estado.nivelAcesso === "adm")) {
      await supabase.auth.signOut().catch(() => {});
    }
    estado.nivelAcesso = "visitante";
    estado.categoriaFuncionario = "";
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
          estado.fechamentosCaixa = fechBanco || [];
        } else if (estado.abaInterna === "planos" && podeAdm) {
          estado.unidadesAdmin = await listarUnidadesAdmin();
        } else if (estado.abaInterna === "divulgacao" || estado.abaInterna === "agenda") {
          await prepararQrCodesVisiveis();
        }
      } catch (err) {
        estado.avisoSistema = `Erro ao carregar aba: ${formatarErroDetalhado(err)}`;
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
        estado.avisoSistema = `Erro ao filtrar agenda: ${formatarErroDetalhado(err)}`;
      }
      render();
    });
  }

  document.querySelectorAll(".btn-status-ag").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!exigirAssinaturaAtiva()) return;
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
        estado.avisoSistema = `Erro ao atualizar status: ${formatarErroDetalhado(err)}`;
      }
      render();
    });
  });

  const formProf = document.getElementById("form-novo-profissional");
  if (formProf) {
    formProf.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!exigirAssinaturaAtiva()) return;

      const planoAtual = obterPlanoAtivo();
      if (!planoPermiteEquipe()) {
        estado.avisoSistema =
          "Cadastro de funcionários e categorias exige plano acima de 2 pessoas (Até 5 ou Até 12 pessoas).";
        render();
        return;
      }

      const ativosCount = estado.todosProfissionais.filter((p) => p.ativo !== false).length;
      if (ativosCount >= planoAtual.maxPessoas) {
        estado.avisoSistema = `Limite do plano ${planoAtual.label} (${planoAtual.maxPessoas} ativos) atingido.`;
        render();
        return;
      }

      const nome = document.getElementById("prof-nome").value.trim();
      const categoria = document.getElementById("prof-categoria").value || "profissional";
      const senha = document.getElementById("prof-senha").value.trim();
      if (!senha || senha.length < 4) {
        estado.avisoSistema = "Defina uma senha individual com pelo menos 4 caracteres.";
        render();
        return;
      }

      const codigoLink =
        document.getElementById("prof-codigo").value.trim() ||
        nome
          .toLowerCase()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/(^-|-$)/g, "");

      try {
        await inserirProfissionalUnidade(estado.unidade.id, {
          nome,
          categoria,
          especialidade: categoria === "caixa" ? "Caixa" : "Atendimento",
          codigo_link: codigoLink,
          senha_acesso: senha,
          ativo: true
        });
        estado.avisoSistema = `Funcionário "${nome}" (${categoria}) cadastrado com senha protegida no banco.`;
        [estado.profissionais, estado.todosProfissionais] = await Promise.all([
          listarProfissionaisUnidade(estado.unidade.id, true),
          listarProfissionaisUnidade(estado.unidade.id, false)
        ]);
        await prepararQrCodesVisiveis();
      } catch (err) {
        estado.avisoSistema = `Erro ao cadastrar funcionário: ${formatarErroDetalhado(err)}`;
      }
      render();
    });
  }

  document.querySelectorAll(".btn-salvar-senha").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!exigirAssinaturaAtiva()) return;
      const id = btn.dataset.id;
      const inputSenha = document.querySelector(`.input-nova-senha[data-id="${id}"]`);
      const novaSenha = (inputSenha?.value || "").trim();
      if (!novaSenha || novaSenha.length < 4) {
        estado.avisoSistema = "Digite uma nova senha com pelo menos 4 caracteres.";
        render();
        return;
      }
      try {
        await definirSenhaFuncionarioUnidade(estado.unidade.id, id, novaSenha);
        estado.avisoSistema = "Senha individual atualizada com hash no banco.";
      } catch (err) {
        estado.avisoSistema = `Erro ao atualizar senha: ${formatarErroDetalhado(err)}`;
      }
      render();
    });
  });

  document.querySelectorAll(".btn-toggle-prof").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!exigirAssinaturaAtiva()) return;
      const id = btn.dataset.id;
      const ativoAtual = btn.dataset.ativo === "true";
      if (!ativoAtual) {
        const planoAtual = obterPlanoAtivo();
        if (!planoPermiteEquipe()) {
          estado.avisoSistema =
            "Ativação de equipe exige plano acima de 2 pessoas (Até 5 ou Até 12 pessoas).";
          render();
          return;
        }
        const ativosCount = estado.todosProfissionais.filter((p) => p.ativo !== false).length;
        if (ativosCount >= planoAtual.maxPessoas) {
          estado.avisoSistema = `Limite do plano ${planoAtual.label} (${planoAtual.maxPessoas} ativos) atingido.`;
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
        estado.avisoSistema = `Erro ao alterar status: ${formatarErroDetalhado(err)}`;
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
        estado.avisoSistema = `Erro ao carregar mês financeiro: ${formatarErroDetalhado(err)}`;
      }
      render();
    });
  }

  const btnFecharCaixa = document.getElementById("btn-fechar-caixa");
  if (btnFecharCaixa) {
    btnFecharCaixa.addEventListener("click", async () => {
      if (!exigirAssinaturaAtiva()) return;

      const ativosDia = estado.agendamentos.filter((a) => a.status_interno !== "cancelado");
      const totalDiaPrevisto = ativosDia.reduce((acc, a) => acc + Number(a.valor_total || 0), 0);
      const totalDiaConcluido = estado.agendamentos
        .filter((a) => a.status_interno === "concluido")
        .reduce((acc, a) => acc + Number(a.valor_total || 0), 0);

      const idEvento = `hc-cx-${estado.unidade.id}-${estado.dataFiltroAgenda}`;
      const registro = {
        data_referencia: estado.dataFiltroAgenda,
        valor_concluido: totalDiaConcluido,
        valor_previsto: totalDiaPrevisto,
        total_atendimentos: ativosDia.length,
        responsavel: estado.usuarioAutenticado || estado.nivelAcesso.toUpperCase(),
        id_evento: idEvento,
        criado_em: new Date().toISOString()
      };

      try {
        await registrarFechamentoCaixaUnidade(estado.unidade.id, registro);
        estado.fechamentosCaixa = await listarFechamentosCaixaUnidade(estado.unidade.id);
        estado.avisoSistema = `Fechamento de caixa registrado no Supabase para ${estado.dataFiltroAgenda}: ${formatarMoeda(totalDiaConcluido)}.`;
      } catch (err) {
        estado.avisoSistema = `Erro ao registrar fechamento no Supabase: ${formatarErroDetalhado(err)}`;
      }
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
      if (!exigirAssinaturaAtiva()) return;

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
        estado.avisoSistema = `Erro ao salvar estilo: ${formatarErroDetalhado(err)}`;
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
        estado.avisoSistema = "Estilo destravado para nova personalização.";
      } catch (err) {
        estado.avisoSistema = `Erro ao destravar estilo: ${formatarErroDetalhado(err)}`;
      }
      render();
    });
  }

  const formAssinaturaAdm = document.getElementById("form-assinatura-adm");
  if (formAssinaturaAdm) {
    formAssinaturaAdm.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!temAcessoAdm()) return;

      const statusAssinatura = document.getElementById("adm-status-assinatura")?.value || "ativo";
      const dataVencimento = document.getElementById("adm-data-vencimento")?.value || null;
      const emailTitular = document.getElementById("adm-email-titular")?.value.trim() || null;

      try {
        const atualizada = await atualizarEstilizacaoUnidade(estado.unidade.id, {
          status_assinatura: statusAssinatura,
          data_vencimento: dataVencimento,
          email_titular: emailTitular
        });
        estado.unidade = {
          ...estado.unidade,
          ...(atualizada || {})
        };
        estado.unidadesAdmin = await listarUnidadesAdmin();
        estado.avisoSistema = `Assinatura da unidade atualizada (Status: ${estado.unidade.status_assinatura}, Vencimento: ${estado.unidade.data_vencimento || "não definido"}).`;
      } catch (err) {
        estado.avisoSistema = `Erro ao salvar assinatura: ${formatarErroDetalhado(err)}`;
      }
      render();
    });
  }

  const formNovaUnidadeAdm = document.getElementById("form-nova-unidade-adm");
  if (formNovaUnidadeAdm) {
    formNovaUnidadeAdm.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!temAcessoAdm()) return;

      const nome = document.getElementById("nova-un-nome")?.value.trim();
      const slug = document.getElementById("nova-un-slug")?.value.trim();
      const emailTitular = document.getElementById("nova-un-titular")?.value.trim();
      const planoFaixa = document.getElementById("nova-un-plano")?.value || "1_pessoa";
      const dataVencimento = document.getElementById("nova-un-vencimento")?.value || null;

      try {
        const criada = await criarUnidadeAdmin({
          nome,
          slug,
          email_titular: emailTitular,
          plano_faixa: planoFaixa,
          data_vencimento: dataVencimento,
          status_assinatura: "ativo",
          ativo: true
        });
        estado.unidadesAdmin = await listarUnidadesAdmin();
        estado.avisoSistema = `Unidade "${criada?.nome || nome}" criada com sucesso.`;
      } catch (err) {
        estado.avisoSistema = `Erro ao criar unidade: ${formatarErroDetalhado(err)}`;
      }
      render();
    });
  }

  document.querySelectorAll(".btn-definir-plano").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!temAcessoAdm()) return;
      const planoCodigo = normalizarCodigoPlano(btn.dataset.plano);
      const planoObj = PLANOS_HORACERTA[planoCodigo] || PLANOS_HORACERTA["1_pessoa"];
      try {
        const atualizada = await atualizarEstilizacaoUnidade(estado.unidade.id, {
          plano_faixa: planoObj.codigo,
          max_pessoas: planoObj.maxPessoas,
          valor_mensal: planoObj.valorMensal
        });
        estado.unidade = {
          ...estado.unidade,
          ...(atualizada || {}),
          plano_faixa: planoObj.codigo,
          max_pessoas: planoObj.maxPessoas,
          valor_mensal: planoObj.valorMensal
        };
        estado.unidadesAdmin = await listarUnidadesAdmin();
        estado.avisoSistema = `Plano "${planoObj.label}" aplicado na unidade.`;
      } catch (err) {
        estado.avisoSistema = `Erro ao aplicar plano: ${formatarErroDetalhado(err)}`;
      }
      render();
    });
  });

  document.querySelectorAll(".btn-baixar-insumo").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!exigirAssinaturaAtiva()) return;
      const id = btn.dataset.id;
      const saldoAtual = Number(btn.dataset.qtd || 0);
      if (saldoAtual <= 0) return;
      try {
        await atualizarQuantidadeInsumo(estado.unidade.id, id, saldoAtual - 1);
        estado.insumos = await listarInsumos(estado.unidade.id);
        estado.avisoSistema = "Insumo atualizado (-1).";
      } catch (err) {
        estado.avisoSistema = `Erro ao atualizar insumo: ${formatarErroDetalhado(err)}`;
      }
      render();
    });
  });
}

function render() {
  if (!root) return;
  if (estado.modoInterno) {
    renderVisaoInterna();
  } else {
    renderVisaoCliente();
  }
}

carregarDados();
