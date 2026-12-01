import { PLANOS_HORACERTA, supabase } from "./config/supabase.js";
import {
  calcularTotaisServicos,
  gerarBlocos30Min,
  horarioOcupado,
  tocarAlertaSolicitacao
} from "./utils/agenda.js";
import { aplicarTemaUnidade, gerarLogoDataUrl } from "./utils/branding.js";
import { construirLinksDivulgacao } from "./utils/divulgacao.js";
import {
  atualizarQuantidadeInsumo,
  buscarUnidadePorSlug,
  criarSolicitacaoCliente,
  listarAgendamentosDia,
  listarInsumos,
  listarProfissionaisAtivos,
  listarServicosAtivos
} from "./services/horacertaService.js";

const params = new URLSearchParams(window.location.search);
const slugUnidade = params.get("unidade") || "demo-unidade";
const codigoAtendenteLink = params.get("atendente") || "";
const hojeIso = new Date().toISOString().slice(0, 10);

const estado = {
  modoInterno: false,
  salvando: false,
  unidade: {
    id: "demo",
    slug: slugUnidade,
    nome: "HoraCerta Gestão",
    email_titular: "",
    plano_faixa: "1_a_2",
    valor_mensal: 49.9,
    carencia_meses: 6,
    cor_primaria: "#0f4c5c",
    cor_destaque: "#15803d",
    cor_travada: false,
    logo_svg_data: null
  },
  servicos: [],
  profissionais: [],
  agendamentos: [],
  insumos: [],
  mostrarInsumos: false,
  mostrarDivulgacao: false
};

const root = document.getElementById("app-root");
const btnAlternarVisao = document.getElementById("btn-alternar-visao");

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

btnAlternarVisao.addEventListener("click", () => {
  estado.modoInterno = !estado.modoInterno;
  btnAlternarVisao.textContent = estado.modoInterno ? "Visão do Cliente" : "Acesso Equipe / ADM";
  render();
});

async function carregarDados() {
  if (!supabase) {
    estado.unidade.logo_svg_data = gerarLogoDataUrl(estado.unidade.nome);
    aplicarTemaUnidade(estado.unidade);
    render();
    return;
  }

  try {
    const unidadeBanco = await buscarUnidadePorSlug(slugUnidade);
    if (unidadeBanco) estado.unidade = unidadeBanco;
    aplicarTemaUnidade(estado.unidade);

    const [servicos, profissionais, agendamentos] = await Promise.all([
      listarServicosAtivos(estado.unidade.id),
      listarProfissionaisAtivos(estado.unidade.id),
      listarAgendamentosDia(estado.unidade.id, hojeIso)
    ]);

    estado.servicos = servicos;
    estado.profissionais = profissionais;
    estado.agendamentos = agendamentos;
  } catch (err) {
    console.error("Erro ao carregar dados:", err.message);
  }

  render();
}

function renderVisaoCliente() {
  const profissionalPreSelecionado =
    estado.profissionais.find((p) => p.codigo_link === codigoAtendenteLink) ||
    estado.profissionais[0] ||
    null;

  const blocos = gerarBlocos30Min(hojeIso);

  root.innerHTML = `
    <section class="card">
      <h2>Agendar horário (${hojeIso})</h2>
      <form id="form-cliente" class="grid-2">
        <div>
          <label>Seu nome</label>
          <input type="text" id="cli-nome" required placeholder="Ex.: Maria Silva" />
        </div>
        <div>
          <label>WhatsApp / contato</label>
          <input type="text" id="cli-contato" placeholder="(13) 99999-9999" />
        </div>
        <div>
          <label>Profissional</label>
          <select id="cli-profissional" ${profissionalPreSelecionado && codigoAtendenteLink ? "disabled" : ""}>
            ${estado.profissionais
              .map(
                (p) =>
                  `<option value="${p.id}" ${
                    profissionalPreSelecionado?.id === p.id ? "selected" : ""
                  }>${p.nome}</option>`
              )
              .join("")}
          </select>
        </div>
        <div>
          <label>Horário disponível (30 min)</label>
          <select id="cli-horario">
            ${blocos
              .map((b) => `<option value="${b.iso}">${b.hora}</option>`)
              .join("")}
          </select>
        </div>
        <div style="grid-column:1 / -1;">
          <label>Serviços</label>
          <div style="display:flex;flex-wrap:wrap;gap:10px;margin-top:6px;">
            ${estado.servicos
              .map(
                (s) => `
              <label style="display:flex;align-items:center;gap:6px;border:1px solid var(--borda-suave);padding:8px 10px;border-radius:8px;">
                <input type="checkbox" class="chk-servico" value="${s.id}" data-duracao="${s.duracao_minutos}" data-valor="${s.valor}" data-nome="${s.nome}" />
                <span>${s.nome} (${s.duracao_minutos} min — R$ ${Number(s.valor).toFixed(2)})</span>
              </label>
            `
              )
              .join("")}
          </div>
          <p id="resumo-totais" style="margin-top:8px;font-weight:600;">Total: 0 min | R$ 0,00</p>
        </div>
        <div style="grid-column:1 / -1;">
          <button type="submit" id="btn-enviar-solic" class="btn">Solicitar agendamento</button>
          <span id="msg-cliente" style="margin-left:10px;"></span>
        </div>
      </form>
    </section>
  `;

  const atualizarResumo = () => {
    const marcados = [...document.querySelectorAll(".chk-servico:checked")].map((el) => ({
      id: el.value,
      nome: el.dataset.nome,
      duracao_minutos: Number(el.dataset.duracao),
      valor: Number(el.dataset.valor)
    }));
    const totais = calcularTotaisServicos(marcados);
    document.getElementById("resumo-totais").textContent =
      `Total: ${totais.duracaoTotalMinutos} min | R$ ${totais.valorTotal.toFixed(2)}`;
    return { marcados, totais };
  };

  document.querySelectorAll(".chk-servico").forEach((el) => {
    el.addEventListener("change", atualizarResumo);
  });

  document.getElementById("form-cliente").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (estado.salvando) return;

    const { marcados, totais } = atualizarResumo();
    if (!marcados.length) {
      document.getElementById("msg-cliente").textContent = "Selecione ao menos 1 serviço.";
      return;
    }

    const profissionalId =
      profissionalPreSelecionado && codigoAtendenteLink
        ? profissionalPreSelecionado.id
        : document.getElementById("cli-profissional").value;

    const inicioIso = document.getElementById("cli-horario").value;
    const agsProf = estado.agendamentos.filter((a) => a.profissional_id === profissionalId);

    if (horarioOcupado(inicioIso, totais.duracaoTotalMinutos, agsProf)) {
      document.getElementById("msg-cliente").textContent =
        "Esse horário já está ocupado para o profissional escolhido.";
      return;
    }

    estado.salvando = true;
    const btn = document.getElementById("btn-enviar-solic");
    btn.disabled = true;

    try {
      const fimDate = new Date(new Date(inicioIso).getTime() + totais.duracaoTotalMinutos * 60000);
      await criarSolicitacaoCliente({
        unidade_id: estado.unidade.id,
        profissional_id: profissionalId,
        cliente_nome: document.getElementById("cli-nome").value.trim(),
        cliente_contato: document.getElementById("cli-contato").value.trim() || null,
        servicos_ids: marcados.map((m) => m.id),
        servicos_resumo: totais.resumo,
        valor_total: totais.valorTotal,
        duracao_total_minutos: totais.duracaoTotalMinutos,
        data_hora_inicio: inicioIso,
        data_hora_fim: fimDate.toISOString(),
        origem: codigoAtendenteLink ? "qr_profissional" : "link_cliente"
      });
      tocarAlertaSolicitacao();
      document.getElementById("msg-cliente").textContent = "Solicitação enviada com sucesso.";
      e.target.reset();
      atualizarResumo();
    } catch (err) {
      document.getElementById("msg-cliente").textContent = `Falha ao enviar: ${err.message}`;
    } finally {
      estado.salvando = false;
      btn.disabled = false;
    }
  });
}

function renderVisaoInterna() {
  const planoAtual = PLANOS_HORACERTA[estado.unidade.plano_faixa] || PLANOS_HORACERTA["1_a_2"];
  const linksDiv = construirLinksDivulgacao(estado.unidade, window.location.href.split("?")[0] + `?unidade=${estado.unidade.slug}`);

  // Contagem simples de atendimentos por profissional no dia
  const contagemPorProf = estado.profissionais.map((prof) => {
    const total = estado.agendamentos.filter(
      (a) => a.profissional_id === prof.id && a.status_interno !== "cancelado"
    ).length;
    return { nome: prof.nome, total };
  });

  root.innerHTML = `
    <section class="card">
      <h2>Painel Interno — ${estado.unidade.nome}</h2>
      <p style="color:var(--texto-suave);margin:4px 0 12px;">
        Plano: <strong>${planoAtual.label}</strong> (R$ ${planoAtual.valorMensal.toFixed(2)}/mês) • Carência: <strong>${estado.unidade.carencia_meses} meses</strong>
      </p>
      <div style="display:flex;flex-wrap:wrap;gap:8px;">
        <button id="btn-toggle-divulgacao" class="btn">Divulgação direta</button>
        <button id="btn-toggle-insumos" class="btn btn-secundario">Insumos (opcional)</button>
      </div>
    </section>

    <section class="card">
      <h3>Atendimentos do dia por profissional</h3>
      <ul>
        ${contagemPorProf.map((item) => `<li><strong>${item.nome}:</strong> ${item.total} atendimento(s)</li>`).join("")}
      </ul>
    </section>

    <section id="box-divulgacao" class="card ${estado.mostrarDivulgacao ? "" : "oculto"}">
      <h3>Divulgação direta (sem armazenar fotos no sistema)</h3>
      <p style="font-size:14px;color:var(--texto-suave);">${linksDiv.textoDecodificado}</p>
      <div style="display:flex;flex-wrap:wrap;gap:8px;">
        <a class="btn" href="${linksDiv.whatsapp}" target="_blank" rel="noopener">WhatsApp</a>
        <a class="btn btn-secundario" href="${linksDiv.instagram}" target="_blank" rel="noopener">Instagram</a>
        <a class="btn btn-secundario" href="${linksDiv.facebook}" target="_blank" rel="noopener">Facebook</a>
      </div>
    </section>

    <section id="box-insumos" class="card ${estado.mostrarInsumos ? "" : "oculto"}">
      <h3>Setor Insumos</h3>
      <div id="lista-insumos">Carregando insumos...</div>
    </section>
  `;

  document.getElementById("btn-toggle-divulgacao").addEventListener("click", () => {
    estado.mostrarDivulgacao = !estado.mostrarDivulgacao;
    render();
  });

  document.getElementById("btn-toggle-insumos").addEventListener("click", async () => {
    estado.mostrarInsumos = !estado.mostrarInsumos;
    if (estado.mostrarInsumos && estado.insumos.length === 0) {
      estado.insumos = await listarInsumos(estado.unidade.id);
    }
    render();
  });

  if (estado.mostrarInsumos) {
    const listaEl = document.getElementById("lista-insumos");
    listaEl.innerHTML = estado.insumos.length
      ? estado.insumos
          .map(
            (ins) => `
          <div style="display:flex;align-items:center;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--borda-suave);">
            <span><strong>${ins.nome}</strong> — Restam: <strong>${ins.quantidade_atual}</strong> ${ins.unidade_medida}</span>
            <button class="btn btn-secundario btn-baixar-insumo" data-id="${ins.id}" data-qtd="${ins.quantidade_atual}">Vender / Baixar 1</button>
          </div>
        `
          )
          .join("")
      : "<p>Nenhum insumo cadastrado ainda.</p>";

    document.querySelectorAll(".btn-baixar-insumo").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.dataset.id;
        const atual = Number(btn.dataset.qtd);
        if (atual <= 0) return;
        const atualizado = await atualizarQuantidadeInsumo(id, atual - 1);
        estado.insumos = estado.insumos.map((item) => (item.id === id ? atualizado : item));
        render();
      });
    });
  }
}

function render() {
  if (estado.modoInterno) {
    renderVisaoInterna();
  } else {
    renderVisaoCliente();
  }
}

carregarDados();
