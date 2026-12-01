// Gera blocos de 30 minutos no dia escolhido (ex.: 08:00 até 19:00)
export function gerarBlocos30Min(dataIso, horaInicio = "08:00", horaFim = "19:00") {
  const [hIni, mIni] = horaInicio.split(":").map(Number);
  const [hFim, mFim] = horaFim.split(":").map(Number);

  const inicioMin = hIni * 60 + mIni;
  const fimMin = hFim * 60 + mFim;
  const blocos = [];

  for (let min = inicioMin; min < fimMin; min += 30) {
    const hh = String(Math.floor(min / 60)).padStart(2, "0");
    const mm = String(min % 60).padStart(2, "0");
    blocos.push({
      hora: `${hh}:${mm}`,
      iso: `${dataIso}T${hh}:${mm}:00`
    });
  }
  return blocos;
}

// Soma tempo (múltiplos de 30 min) e valor dos serviços selecionados
export function calcularTotaisServicos(servicosSelecionados) {
  return servicosSelecionados.reduce(
    (acc, item) => {
      const duracao = Math.max(30, Number(item.duracao_minutos || 30));
      const valor = Number(item.valor || 0);
      return {
        duracaoTotalMinutos: acc.duracaoTotalMinutos + duracao,
        valorTotal: Number((acc.valorTotal + valor).toFixed(2)),
        resumo: [...acc.resumo, item.nome].join(" + ")
      };
    },
    { duracaoTotalMinutos: 0, valorTotal: 0, resumo: "" }
  );
}

// Verifica se um horário tem conflito com agendamentos já existentes do profissional
export function horarioOcupado(blocoIso, duracaoMinutos, agendamentosProfissional) {
  const inicioNovo = new Date(blocoIso).getTime();
  const fimNovo = inicioNovo + duracaoMinutos * 60 * 1000;

  return agendamentosProfissional.some((ag) => {
    if (ag.status_interno === "cancelado") return false;
    const iniExistente = new Date(ag.data_hora_inicio).getTime();
    const fimExistente = new Date(ag.data_hora_fim).getTime();
    return inicioNovo < fimExistente && fimNovo > iniExistente;
  });
}

// Alerta sonoro discreto ao entrar nova solicitação
export function tocarAlertaSolicitacao() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const ganho = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = 740;
    ganho.gain.value = 0.08;
    osc.connect(ganho);
    ganho.connect(ctx.destination);
    osc.start();
    setTimeout(() => {
      osc.stop();
      ctx.close();
    }, 220);
  } catch {
    // Ignora bloqueio de áudio antes de interação do usuário
  }
}
