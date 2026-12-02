export function calcularTotaisServicos(servicosSelecionados = []) {
  const duracaoTotalMinutos = servicosSelecionados.reduce(
    (acc, item) => acc + Number(item.duracao_minutos || 0),
    0
  );
  const valorTotal = servicosSelecionados.reduce(
    (acc, item) => acc + Number(item.valor || 0),
    0
  );
  const resumo = servicosSelecionados.map((item) => item.nome).join(", ");

  return {
    duracaoTotalMinutos,
    valorTotal,
    resumo
  };
}

export function obterDataLocalIso(dataRef = new Date()) {
  const d = new Date(dataRef.getTime() - dataRef.getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 10);
}

export function criarDataLocalComHora(dataIso, horaStr = "08:00") {
  const [ano, mes, dia] = String(dataIso).split("-").map(Number);
  const [hh, mm] = String(horaStr).split(":").map(Number);
  return new Date(ano, (mes || 1) - 1, dia || 1, hh || 0, mm || 0, 0, 0);
}

export function obterLimitesDiaIso(dataIso) {
  const inicioLocal = criarDataLocalComHora(dataIso, "00:00");
  const fimLocal = new Date(
    criarDataLocalComHora(dataIso, "23:59").getTime() + 59999
  );
  return {
    inicioIso: inicioLocal.toISOString(),
    fimIso: fimLocal.toISOString()
  };
}

export function obterLimitesMesIso(anoMes) {
  const [ano, mes] = String(anoMes).split("-").map(Number);
  const ultimoDia = new Date(ano, mes, 0).getDate();
  const dataInicial = `${ano}-${String(mes).padStart(2, "0")}-01`;
  const dataFinal = `${ano}-${String(mes).padStart(2, "0")}-${String(ultimoDia).padStart(2, "0")}`;
  return {
    inicioIso: criarDataLocalComHora(dataInicial, "00:00").toISOString(),
    fimIso: new Date(criarDataLocalComHora(dataFinal, "23:59").getTime() + 59999).toISOString()
  };
}

export function gerarBlocos30Min(dataIso, horaInicio = 8, horaFim = 20) {
  const blocos = [];
  for (let h = horaInicio; h < horaFim; h++) {
    for (const min of [0, 30]) {
      const hh = String(h).padStart(2, "0");
      const mm = String(min).padStart(2, "0");
      const horaFormatada = `${hh}:${mm}`;
      const dataLocal = criarDataLocalComHora(dataIso, horaFormatada);
      blocos.push({
        hora: horaFormatada,
        iso: dataLocal.toISOString()
      });
    }
  }
  return blocos;
}

export function horarioOcupado(inicioIso, duracaoMinutos, agendamentosExistentes = []) {
  const novoInicio = new Date(inicioIso).getTime();
  const novoFim = novoInicio + Number(duracaoMinutos || 30) * 60000;

  return agendamentosExistentes.some((ag) => {
    if (!ag.data_hora_inicio || ag.status_interno === "cancelado") return false;
    const ini = new Date(ag.data_hora_inicio).getTime();
    const fim = ag.data_hora_fim
      ? new Date(ag.data_hora_fim).getTime()
      : ini + Number(ag.duracao_total_minutos || 30) * 60000;

    return novoInicio < fim && novoFim > ini;
  });
}

export function tocarAlertaSolicitacao() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const agora = ctx.currentTime;

    [880, 1174.66].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, agora + i * 0.16);
      gain.gain.setValueAtTime(0.001, agora + i * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.2, agora + i * 0.16 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, agora + i * 0.16 + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(agora + i * 0.16);
      osc.stop(agora + i * 0.16 + 0.3);
    });
  } catch {
    // Ignora bloqueio de áudio antes de interação do usuário
  }
}
