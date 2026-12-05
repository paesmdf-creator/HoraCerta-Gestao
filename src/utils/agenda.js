export function calcularTotaisServicos(servicosSelecionados = []) {
  const lista = Array.isArray(servicosSelecionados) ? servicosSelecionados : [];
  const duracaoTotalMinutos = lista.reduce((acc, item) => {
    const dur = Number(item?.duracao_minutos);
    return acc + (Number.isFinite(dur) && dur > 0 ? dur : 0);
  }, 0);
  const valorTotal = lista.reduce((acc, item) => {
    const val = Number(item?.valor);
    return acc + (Number.isFinite(val) && val >= 0 ? val : 0);
  }, 0);
  const resumo = lista
    .map((item) => String(item?.nome || "").trim())
    .filter(Boolean)
    .join(", ");

  return {
    duracaoTotalMinutos,
    valorTotal: Number(valorTotal.toFixed(2)),
    resumo
  };
}

export function obterDataLocalIso(dataRef = new Date()) {
  const base = dataRef instanceof Date ? dataRef : new Date(dataRef);
  const valida = Number.isNaN(base.getTime()) ? new Date() : base;
  const d = new Date(valida.getTime() - valida.getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 10);
}

export function criarDataLocalComHora(dataIso, horaStr = "08:00") {
  const partesData = String(dataIso || "").split("-").map(Number);
  const ano = Number.isFinite(partesData[0]) && partesData[0] > 1900 ? partesData[0] : new Date().getFullYear();
  const mes = Number.isFinite(partesData[1]) && partesData[1] >= 1 && partesData[1] <= 12 ? partesData[1] : 1;
  const dia = Number.isFinite(partesData[2]) && partesData[2] >= 1 && partesData[2] <= 31 ? partesData[2] : 1;

  const partesHora = String(horaStr || "08:00").split(":").map(Number);
  const hh = Number.isFinite(partesHora[0]) && partesHora[0] >= 0 && partesHora[0] <= 23 ? partesHora[0] : 8;
  const mm = Number.isFinite(partesHora[1]) && partesHora[1] >= 0 && partesHora[1] <= 59 ? partesHora[1] : 0;

  return new Date(ano, mes - 1, dia, hh, mm, 0, 0);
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
  const partes = String(anoMes || "").split("-").map(Number);
  const hoje = new Date();
  const ano = Number.isFinite(partes[0]) && partes[0] > 1900 ? partes[0] : hoje.getFullYear();
  const mes = Number.isFinite(partes[1]) && partes[1] >= 1 && partes[1] <= 12 ? partes[1] : hoje.getMonth() + 1;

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
  const hIni = Math.max(0, Math.min(23, Number(horaInicio) || 8));
  const hFim = Math.max(hIni + 1, Math.min(24, Number(horaFim) || 20));
  const hojeIso = obterDataLocalIso(new Date());
  const ehHoje = String(dataIso || "").trim() === hojeIso;
  const agoraMs = Date.now();

  for (let h = hIni; h < hFim; h++) {
    for (const min of [0, 30]) {
      const hh = String(h).padStart(2, "0");
      const mm = String(min).padStart(2, "0");
      const horaFormatada = `${hh}:${mm}`;
      const dataLocal = criarDataLocalComHora(dataIso, horaFormatada);
      if (ehHoje && dataLocal.getTime() < agoraMs) {
        continue;
      }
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
  if (Number.isNaN(novoInicio)) return true;

  const durLimpa = Number(duracaoMinutos);
  const duracaoEfetiva = Number.isFinite(durLimpa) && durLimpa > 0 ? durLimpa : 30;
  const novoFim = novoInicio + duracaoEfetiva * 60000;
  const lista = Array.isArray(agendamentosExistentes) ? agendamentosExistentes : [];

  return lista.some((ag) => {
    if (!ag?.data_hora_inicio || ag.status_interno === "cancelado") return false;
    const ini = new Date(ag.data_hora_inicio).getTime();
    if (Number.isNaN(ini)) return false;

    const durAg = Number(ag.duracao_total_minutos);
    const fim = ag.data_hora_fim
      ? new Date(ag.data_hora_fim).getTime()
      : ini + (Number.isFinite(durAg) && durAg > 0 ? durAg : 30) * 60000;

    if (Number.isNaN(fim)) return false;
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
