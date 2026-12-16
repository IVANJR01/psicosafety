import {
  dimensionRiskScoreOuNulo,
  type Dimension,
} from "@/lib/copsoq";
import type { Resposta } from "@/lib/respostas";
import {
  classificarRisco,
  classifPsicoFromPct,
  consequenciaSemDortAutomatico,
  formatGes,
  lookupGes,
  mteParaDimensao,
  normalizarChaveGes,
  severidadeDaDimensao,
  type LinhaFator,
  type LinhaSetorAep,
  type NivelRisco,
} from "./aep-data";

export type QuadroTecnicoSetorLinha = {
  dominio: string;
  dominioId: string;
  criticidadePct: number | null;
  triagemTexto: string;
  agenteSituacao: string;
  fatorVerificar: string;
  possivelConsequencia: string;
  pOcupacional: string;
  sReferencia: string;
  pxs: string;
  ehDescritivo: boolean;
  nivel?: NivelRisco;
};

export type GesNoSetorResumo = {
  ges: string;
  label: string;
  totalRespostas: number;
  trabalhadoresVinculados: number | null;
  amostraReduzida: boolean;
  fatores: LinhaFator[];
};

export type AvaliacaoSetorAep = {
  setorNome: string;
  codigoEmpresa: string;
  trabalhadoresVinculados: number | null;
  totalParticipantes: number;
  totalRespostas: number;
  quantidadeGes: number;
  amostraReduzida: boolean;
  semRespostas: boolean;
  consolidacaoValida: boolean;
  motivoSemConsolidacao?: string;
  fatoresConsolidados: LinhaFator[];
  quadroTecnico: QuadroTecnicoSetorLinha[];
  gesVinculados: GesNoSetorResumo[];
  maioresDominios: Array<{ titulo: string; pct: number }>;
  dominiosBaixos: string[];
  dominiosMedios: string[];
  dominiosAltos: string[];
  indicadoresDescritivos: Array<{ titulo: string; pct: number | null }>;
  necessidadesAvaliacaoComplementar: string[];
  interpretacaoTecnica: string;
};

/**
 * Monta os resultados consolidados por SETOR a partir dos dados individuais
 * das respostas (nunca pela média aritmética dos percentuais de GES).
 * Quando um setor possui múltiplos GES com exposições heterogêneas
 * (amplitude >= 25 p.p. em algum domínio), preserva os resultados individuais
 * dos GES sem gerar índice consolidado artificial.
 */
export function buildAvaliacaoPorSetor(params: {
  dims: Dimension[];
  respostas: Resposta[];
  gesPorSetor?: Record<string, string>;
  setoresCadastrados?: Array<{
    nome: string;
    ges?: string | null;
    trabalhadores_cadastrados?: number | null;
    codigoEmpresa?: string;
  }>;
  avaliacoesOcupacionais?: Record<
    string,
    {
      prob: 1 | 2 | 3 | 4 | 5;
      sev?: 1 | 2 | 3 | 4 | 5;
      evidencias?: string[];
      justificativa?: string;
      controles?: string;
    }
  >;
  setoresJaCalculados?: LinhaSetorAep[];
}): AvaliacaoSetorAep[] {
  const { dims, respostas, gesPorSetor, setoresCadastrados, avaliacoesOcupacionais } = params;

  type SetorBucket = {
    nome: string;
    codigoEmpresa: string;
    respostas: Resposta[];
    trabalhadoresVinculados: number | null;
    gesCadastradosNomes: Set<string>;
  };

  const buckets = new Map<string, SetorBucket>();

  const getOrCreate = (nomeRaw: string, codigoRaw: string): SetorBucket => {
    const nome = nomeRaw.trim() || "(Sem setor)";
    const key = `${codigoRaw.trim().toLowerCase()}|${normalizarChaveGes(nome)}`;
    let b = buckets.get(key);
    if (!b) {
      b = {
        nome,
        codigoEmpresa: codigoRaw.trim(),
        respostas: [],
        trabalhadoresVinculados: null,
        gesCadastradosNomes: new Set(),
      };
      buckets.set(key, b);
    }
    return b;
  };

  // 1. Inclui setores cadastrados (inclusive os sem respostas no ciclo)
  (setoresCadastrados ?? []).forEach((s) => {
    const b = getOrCreate(s.nome, s.codigoEmpresa ?? "");
    if (s.ges?.trim()) b.gesCadastradosNomes.add(formatGes(s.ges));
    if (typeof s.trabalhadores_cadastrados === "number" && Number.isFinite(s.trabalhadores_cadastrados)) {
      b.trabalhadoresVinculados = (b.trabalhadoresVinculados ?? 0) + s.trabalhadores_cadastrados;
    }
  });

  // 2. Distribui cada resposta em exatamente UM setor (zero duplicação)
  respostas.forEach((r) => {
    const nome = r.setor?.trim() || "(Sem setor)";
    const codigo = (r.codigoEmpresa ?? "").trim();
    const b = getOrCreate(nome, codigo);
    b.respostas.push(r);
    const ges = formatGes(lookupGes(codigo, nome, gesPorSetor));
    if (ges) b.gesCadastradosNomes.add(ges);
  });

  const calcularFatoresDeRespostas = (
    arr: Resposta[],
    gesChave?: string,
  ): LinhaFator[] => {
    return dims.map((d) => {
      const scores = arr
        .map((r) => dimensionRiskScoreOuNulo(d, r.answers))
        .filter((v): v is number => v !== null);
      const scorePct = scores.length
        ? Math.round(scores.reduce((a, b2) => a + b2, 0) / scores.length)
        : 0;
      const nFactor = scores.length;
      const sev = severidadeDaDimensao(d.id);
      const pendente = sev === null;
      const avCampo =
        (gesChave ? avaliacoesOcupacionais?.[`${gesChave.toUpperCase()}|${d.id}`] : undefined) ??
        (gesChave ? avaliacoesOcupacionais?.[`${normalizarChaveGes(gesChave)}|${d.id}`] : undefined) ??
        avaliacoesOcupacionais?.[d.id];
      const prob = avCampo ? avCampo.prob : null;
      const sevEfetiva = avCampo?.sev ?? sev;
      const riscoConfirmado =
        Boolean(avCampo) && !pendente && prob !== null && sevEfetiva !== null
          ? classificarRisco(prob, sevEfetiva)
          : null;

      return {
        dim: d,
        scorePct,
        prob,
        sev: sevEfetiva ?? 0,
        pendente,
        semEnquadramento: null,
        n: nFactor,
        evidencias: avCampo?.evidencias,
        justificativa: avCampo?.justificativa,
        controlesInformados: avCampo?.controles,
        avaliacaoOcupacionalConfirmada: riscoConfirmado !== null,
        riscoConfirmado,
        risco: riscoConfirmado,
        classifPsico: classifPsicoFromPct(scorePct),
      };
    });
  };

  const resultado: AvaliacaoSetorAep[] = [];

  buckets.forEach((b) => {
    // Agrupa respostas do setor por GES
    const gesMap = new Map<string, Resposta[]>();
    b.gesCadastradosNomes.forEach((g) => {
      if (g) gesMap.set(g, []);
    });
    b.respostas.forEach((r) => {
      const g = formatGes(lookupGes(r.codigoEmpresa, b.nome, gesPorSetor)) || "GES não vinculado";
      const arr = gesMap.get(g) ?? [];
      arr.push(r);
      gesMap.set(g, arr);
    });

    const gesVinculados: GesNoSetorResumo[] = [];
    gesMap.forEach((arrGes, gesNome) => {
      gesVinculados.push({
        ges: gesNome,
        label: `${gesNome} — ${b.nome}`,
        totalRespostas: arrGes.length,
        trabalhadoresVinculados: gesMap.size === 1 ? b.trabalhadoresVinculados : null,
        amostraReduzida: arrGes.length > 0 && arrGes.length < 3,
        fatores: calcularFatoresDeRespostas(arrGes, gesNome),
      });
    });
    gesVinculados.sort((x, y) => x.ges.localeCompare(y.ges, "pt-BR", { numeric: true }));

    // Verifica heterogeneidade entre múltiplos GES com respostas no mesmo setor
    const gesComResp = gesVinculados.filter((g) => g.totalRespostas > 0);
    let heterogeneo = false;
    if (gesComResp.length > 1) {
      for (const d of dims) {
        const vals = gesComResp
          .map((g) => g.fatores.find((f) => f.dim.id === d.id))
          .filter((f): f is LinhaFator => Boolean(f && f.n > 0))
          .map((f) => f.scorePct);
        if (vals.length > 1 && Math.max(...vals) - Math.min(...vals) >= 25) {
          heterogeneo = true;
          break;
        }
      }
    }

    const consolidacaoValida = !heterogeneo;
    const motivoSemConsolidacao = heterogeneo
      ? "Os GES vinculados a este setor apresentaram exposições distintas (diferença >= 25 p.p.); preservados os resultados individuais por GES sem gerar índice consolidado artificial."
      : undefined;

    // Consolidação setorial calculada diretamente dos dados individuais do setor
    const fatoresConsolidados = calcularFatoresDeRespostas(b.respostas);
    const fatoresValidos = fatoresConsolidados.filter((f) => f.n > 0);

    const quadroTecnico: QuadroTecnicoSetorLinha[] = fatoresConsolidados.map((f) => {
      const ehDescritivo = f.pendente || f.dim.id === "saude";
      const mte = mteParaDimensao(f.dim);
      if (f.n === 0) {
        return {
          dominio: f.dim.title,
          dominioId: f.dim.id,
          criticidadePct: null,
          triagemTexto: "Sem respostas nesta coleta",
          agenteSituacao: "—",
          fatorVerificar: ehDescritivo ? "—" : mte.perigo,
          possivelConsequencia: ehDescritivo
            ? "—"
            : consequenciaSemDortAutomatico(mte.consequencia, false),
          pOcupacional: "A definir em campo",
          sReferencia: "—",
          pxs: "Sem respostas",
          ehDescritivo,
        };
      }
      if (!consolidacaoValida) {
        return {
          dominio: f.dim.title,
          dominioId: f.dim.id,
          criticidadePct: null,
          triagemTexto: "Ver detalhamento por GES",
          agenteSituacao: ehDescritivo ? "Indicador descritivo do questionário" : mte.agente,
          fatorVerificar: ehDescritivo ? "—" : mte.perigo,
          possivelConsequencia: ehDescritivo
            ? "—"
            : consequenciaSemDortAutomatico(mte.consequencia, Boolean(f.avaliacaoOcupacionalConfirmada)),
          pOcupacional: "Avaliar por GES em campo",
          sReferencia: "—",
          pxs: "Avaliação por GES",
          ehDescritivo,
        };
      }
      if (ehDescritivo) {
        return {
          dominio: f.dim.title,
          dominioId: f.dim.id,
          criticidadePct: f.scorePct,
          triagemTexto: "Indicador descritivo — sem P×S",
          agenteSituacao: "Indicador descritivo do questionário (não é perigo ocupacional)",
          fatorVerificar: "—",
          possivelConsequencia: "—",
          pOcupacional: "—",
          sReferencia: "—",
          pxs: "Indicador descritivo — sem P×S",
          ehDescritivo: true,
        };
      }
      return {
        dominio: f.dim.title,
        dominioId: f.dim.id,
        criticidadePct: f.scorePct,
        triagemTexto: `${f.classifPsico.toUpperCase()} (indicador interno)`,
        agenteSituacao: mte.agente,
        fatorVerificar: mte.perigo,
        possivelConsequencia: consequenciaSemDortAutomatico(
          mte.consequencia,
          Boolean(f.avaliacaoOcupacionalConfirmada),
        ),
        pOcupacional: f.prob !== null ? `P${f.prob}` : "A definir em campo",
        sReferencia: f.avaliacaoOcupacionalConfirmada && f.sev ? `S${f.sev}` : "A definir em campo",
        pxs:
          f.avaliacaoOcupacionalConfirmada && f.riscoConfirmado && f.prob !== null && f.sev
            ? `P${f.prob} × S${f.sev} = ${f.riscoConfirmado.valor} (${f.riscoConfirmado.nivel5})`
            : "Pendente em campo",
        ehDescritivo: false,
        nivel: f.riscoConfirmado?.nivel,
      };
    });

    const ordenadosPorPct = [...fatoresValidos]
      .filter((f) => !f.pendente && f.dim.id !== "saude")
      .sort((a, b2) => b2.scorePct - a.scorePct);

    const maioresDominios = consolidacaoValida
      ? ordenadosPorPct.slice(0, 3).map((f) => ({ titulo: f.dim.title, pct: f.scorePct }))
      : [];
    const dominiosBaixos = consolidacaoValida
      ? ordenadosPorPct.filter((f) => f.classifPsico === "Baixo").map((f) => `${f.dim.title} (${f.scorePct}%)`)
      : [];
    const dominiosMedios = consolidacaoValida
      ? ordenadosPorPct.filter((f) => f.classifPsico === "Médio").map((f) => `${f.dim.title} (${f.scorePct}%)`)
      : [];
    const dominiosAltos = consolidacaoValida
      ? ordenadosPorPct.filter((f) => f.classifPsico === "Alto").map((f) => `${f.dim.title} (${f.scorePct}%)`)
      : [];
    const indicadoresDescritivos = fatoresValidos
      .filter((f) => f.pendente || f.dim.id === "saude")
      .map((f) => ({ titulo: f.dim.title, pct: consolidacaoValida ? f.scorePct : null }));

    const necessidadesAvaliacaoComplementar: string[] = [];
    if (b.respostas.length === 0) {
      necessidadesAvaliacaoComplementar.push(
        "Setor sem respostas no questionário neste ciclo: realizar observação das condições reais, análise da atividade e diálogo com os trabalhadores.",
      );
    } else if (b.respostas.length < 3) {
      necessidadesAvaliacaoComplementar.push(
        `Amostra reduzida (${b.respostas.length} resposta(s)): recomenda-se avaliação complementar em campo para confirmar exigências reais da atividade e controles existentes.`,
      );
    }
    const semRespDims = fatoresConsolidados.filter((f) => f.n === 0).map((f) => f.dim.title);
    if (semRespDims.length > 0 && b.respostas.length > 0) {
      necessidadesAvaliacaoComplementar.push(
        `Domínio(s) sem respostas neste setor: ${semRespDims.join(", ")}.`,
      );
    }

    // Interpretação técnica automática dinâmica por setor
    let interpretacaoTecnica = "";
    if (b.respostas.length === 0) {
      interpretacaoTecnica = `O setor ${b.nome} não registrou respostas no questionário neste ciclo. Recomenda-se avaliação qualitativa das condições reais de trabalho, organização das tarefas e controles existentes junto à equipe.`;
    } else if (!consolidacaoValida) {
      interpretacaoTecnica = `No setor ${b.nome}, os GES vinculados apresentaram resultados heterogêneos (${gesComResp.length} GES com perfis distintos). Por critério metodológico, os indicadores são mantidos individualmente por GES, recomendando-se aprofundar a análise em campo conforme o perfil de cada grupo.`;
    } else {
      const destaque = ordenadosPorPct.filter((f) => f.scorePct >= 50).map((f) => `${f.dim.title} (${f.scorePct}%)`);
      const notaAmostra =
        b.respostas.length < 3
          ? ` Observa-se limitação amostral (${b.respostas.length} resposta(s)), devendo os percentuais ser interpretados com cautela.`
          : "";
      if (destaque.length > 0) {
        interpretacaoTecnica = `Na avaliação do setor ${b.nome}, foram identificados resultados que merecem atenção nos domínios: ${destaque.join(", ")}. Recomenda-se aprofundar a análise das situações identificadas em campo, considerando as atividades efetivamente executadas, a organização do trabalho e os controles existentes.${notaAmostra}`;
      } else if (ordenadosPorPct.length > 0) {
        const maior = ordenadosPorPct[0];
        interpretacaoTecnica = `Na avaliação do setor ${b.nome}, os domínios avaliados mantiveram-se abaixo de 50% de criticidade no questionário (maior percentual em ${maior.dim.title}: ${maior.scorePct}%). Recomenda-se validar em campo as exigências reais da atividade e a manutenção dos controles preventivos existentes.${notaAmostra}`;
      } else {
        interpretacaoTecnica = `Na avaliação do setor ${b.nome}, não houve domínios ocupacionais pontuáveis com respostas suficientes.${notaAmostra}`;
      }
    }

    resultado.push({
      setorNome: b.nome,
      codigoEmpresa: b.codigoEmpresa,
      trabalhadoresVinculados: b.trabalhadoresVinculados,
      totalParticipantes: b.respostas.length,
      totalRespostas: b.respostas.length,
      quantidadeGes: gesVinculados.length,
      amostraReduzida: b.respostas.length > 0 && b.respostas.length < 3,
      semRespostas: b.respostas.length === 0,
      consolidacaoValida,
      motivoSemConsolidacao,
      fatoresConsolidados,
      quadroTecnico,
      gesVinculados,
      maioresDominios,
      dominiosBaixos,
      dominiosMedios,
      dominiosAltos,
      indicadoresDescritivos,
      necessidadesAvaliacaoComplementar,
      interpretacaoTecnica,
    });
  });

  return resultado.sort((a, b) => a.setorNome.localeCompare(b.setorNome, "pt-BR"));
}
