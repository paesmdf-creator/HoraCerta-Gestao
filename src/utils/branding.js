export function obterDataLocalIso(data = new Date()) {
  const d = data instanceof Date ? data : new Date(data);
  if (Number.isNaN(d.getTime())) {
    const hoje = new Date();
    const ano = hoje.getFullYear();
    const mes = String(hoje.getMonth() + 1).padStart(2, "0");
    const dia = String(hoje.getDate()).padStart(2, "0");
    return `${ano}-${mes}-${dia}`;
  }
  const ano = d.getFullYear();
  const mes = String(d.getMonth() + 1).padStart(2, "0");
  const dia = String(d.getDate()).padStart(2, "0");
  return `${ano}-${mes}-${dia}`;
}

export function obterLimitesDiaIso(dataIso) {
  const base = /^\d{4}-\d{2}-\d{2}$/.test(String(dataIso || ""))
    ? String(dataIso)
    : obterDataLocalIso(new Date());
  const inicio = new Date(`${base}T00:00:00`);
  const fim = new Date(`${base}T23:59:59.999`);
  return {
    inicioIso: inicio.toISOString(),
    fimIso: fim.toISOString()
  };
}

export function obterLimitesMesIso(anoMes) {
  const limpo = /^\d{4}-\d{2}$/.test(String(anoMes || ""))
    ? String(anoMes)
    : obterDataLocalIso(new Date()).slice(0, 7);
  const [anoStr, mesStr] = limpo.split("-");
  const ano = Number(anoStr);
  const mes = Number(mesStr);
  const inicio = new Date(ano, mes - 1, 1, 0, 0, 0, 0);
  const fim = new Date(ano, mes, 0, 23, 59, 59, 999);
  return {
    inicioIso: inicio.toISOString(),
    fimIso: fim.toISOString()
  };
}

export function gerarBlocos30Min(dataIso, horaInicio = 8, horaFim = 20) {
  const baseData = /^\d{4}-\d{2}-\d{2}$/.test(String(dataIso || ""))
    ? String(dataIso)
    : obterDataLocalIso(new Date());
  const [ano, mes, dia] = baseData.split("-").map(Number);
  const blocos = [];

  for (let h = horaInicio; h < horaFim; h++) {
    for (const min of [0, 30]) {
      const dt = new Date(ano, mes - 1, dia, h, min, 0, 0);
      const horaFormatada = `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
      blocos.push({
        hora: horaFormatada,
        iso: dt.toISOString()
      });
    }
  }
  return blocos;
}

export function calcularTotaisServicos(servicos = []) {
  return servicos.reduce(
    (acc, srv) => ({
      duracaoTotalMinutos: acc.duracaoTotalMinutos + Number(srv.duracao_minutos || 0),
      valorTotal: acc.valorTotal + Number(srv.valor || 0)
    }),
    { duracaoTotalMinutos: 0, valorTotal: 0 }
  );
}

export function horarioOcupado(inicioIso, duracaoMinutos, agendamentos = []) {
  const inicioNovo = new Date(inicioIso).getTime();
  if (Number.isNaN(inicioNovo)) return false;
  const duracaoNovoMs = Math.max(15, Number(duracaoMinutos || 30)) * 60000;
  const fimNovo = inicioNovo + duracaoNovoMs;

  return (agendamentos || []).some((ag) => {
    const status = String(ag.status_interno || "").toLowerCase();
    if (status === "cancelado") return false;
    const inicioExistente = new Date(ag.data_hora_inicio).getTime();
    if (Number.isNaN(inicioExistente)) return false;
    const duracaoExistenteMs =
      Math.max(15, Number(ag.duracao_total_minutos || ag.duracao_minutos || 30)) * 60000;
    const fimExistente = inicioExistente + duracaoExistenteMs;
    return inicioNovo < fimExistente && fimNovo > inicioExistente;
  });
}

export function tocarAlertaSolicitacao() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.18);
    setTimeout(() => ctx.close().catch(() => {}), 250);
  } catch {
    // Ignora bloqueio de áudio automático pelo navegador
  }
}
