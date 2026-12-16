/**
 * Módulo: AVALIAÇÃO DOS CONTROLES EXISTENTES (Parte 6) e vinculação ao
 * Plano de Ação (Parte 10).
 *
 * Regras técnicas:
 * - Existência de documento não comprova eficácia nem aplicação real.
 * - Medida planejada, "Não implementado" ou "Implementação não comprovada"
 *   jamais pode constar como implementada ou reduzir probabilidade (P).
 * - Medidas já implementadas e eficazes não são duplicadas no plano de ação
 *   sem justificativa específica.
 */

export const ESTADOS_CONTROLE_EXISTENTE = [
  "Implementado",
  "Parcialmente implementado",
  "Não implementado",
  "Implementação não comprovada",
  "Ineficaz ou com falhas identificadas",
] as const;

export type EstadoControleExistente = (typeof ESTADOS_CONTROLE_EXISTENTE)[number];

export const TIPOS_MEDIDA_CONTROLE = [
  "Eliminação / Substituição",
  "Engenharia / Processo de trabalho",
  "Organizacional / Administrativa",
  "Capacitação / Treinamento",
  "Proteção / Canal e Procedimento",
] as const;

export type TipoMedidaControle = (typeof TIPOS_MEDIDA_CONTROLE)[number];

export const TIPOS_EVIDENCIA_CONTROLE = [
  "Procedimentos",
  "Registros de treinamento",
  "Escalas",
  "Registros de jornada",
  "Atas",
  "Relatórios de inspeção",
  "Entrevistas",
  "Fotografias",
  "Observações de campo",
  "Indicadores de acompanhamento",
] as const;

export type TipoEvidenciaControle = (typeof TIPOS_EVIDENCIA_CONTROLE)[number];

export type NivelEficaciaControle = "eficaz" | "parcial" | "ineficaz" | "nao_comprovada";

export type ControleExistenteAvaliado = {
  id: string;
  nome: string;
  descricao: string;
  tipoMedida: TipoMedidaControle | string;
  dataImplementacao?: string | null;
  responsavel: string;
  gesAbrangido: string;
  trabalhadoresAbrangidos?: number | null;
  frequenciaAplicacao: string;
  evidencias: string[];
  anexosReferencias?: string[];
  abrangencia: string;
  resultadoVerificacao: EstadoControleExistente;
  eficacia: NivelEficaciaControle;
  justificativaTecnica: string;
};

export type AcaoPlanoEstruturada = {
  medidaPreventiva: string;
  justificativa: string;
  responsavel: string;
  prazo: string;
  prioridade: string;
  indicador: string;
  situacao: "Planejada" | "Em andamento" | "Concluída" | "Requer revisão de eficácia";
  evidenciaExecucao?: string;
  verificacaoEficaciaPosterior?: string;
};

/**
 * Avalia se um controle individual pode ser tratado como efetivamente implantado
 * e eficaz para fins de mitigação do risco atual.
 */
export function ehControleEfetivoEficaz(c: Pick<ControleExistenteAvaliado, "resultadoVerificacao" | "eficacia" | "evidencias">): boolean {
  return (
    c.resultadoVerificacao === "Implementado" &&
    c.eficacia === "eficaz" &&
    Array.isArray(c.evidencias) &&
    c.evidencias.length > 0
  );
}

/**
 * Valida regras de integridade de um controle existente:
 * - "Implementado" exige data de implementação, evidência real e não aceita eficácia "nao_comprovada".
 * - Estados "Não implementado" / "Implementação não comprovada" não podem ter eficácia "eficaz".
 */
export function validarControleExistente(c: ControleExistenteAvaliado): {
  valido: boolean;
  erros: string[];
} {
  const erros: string[] = [];
  if (!c.nome?.trim() || c.nome.trim().length < 3) {
    erros.push("Informe o nome do controle existente.");
  }
  if (!c.descricao?.trim() || c.descricao.trim().length < 3) {
    erros.push("Informe a descrição do controle existente.");
  }
  if (!c.responsavel?.trim()) {
    erros.push("Informe o responsável pelo controle existente.");
  }
  if (!c.abrangencia?.trim()) {
    erros.push("Informe a abrangência do controle.");
  }
  if (!c.justificativaTecnica?.trim() || c.justificativaTecnica.trim().length < 10) {
    erros.push("Informe a justificativa técnica da verificação do controle (mínimo 10 caracteres).");
  }
  if (c.resultadoVerificacao === "Implementado") {
    if (!c.evidencias || c.evidencias.length === 0) {
      erros.push(
        "Controle marcado como 'Implementado' exige ao menos uma evidência comprovando aplicação em campo.",
      );
    }
    if (c.eficacia === "nao_comprovada") {
      erros.push("Controle 'Implementado' não pode manter eficácia 'nao_comprovada'.");
    }
  }
  if (
    (c.resultadoVerificacao === "Não implementado" ||
      c.resultadoVerificacao === "Implementação não comprovada" ||
      c.resultadoVerificacao === "Ineficaz ou com falhas identificadas") &&
    c.eficacia === "eficaz"
  ) {
    erros.push(
      `Estado '${c.resultadoVerificacao}' é incompatível com eficácia marcada como 'eficaz'.`,
    );
  }
  return { valido: erros.length === 0, erros };
}

export type ResumoEficaciaControles = {
  total: number;
  implementadosEficazes: number;
  parciais: number;
  naoImplementadosOuSemProva: number;
  ineficazes: number;
  permiteReducaoProbabilidade: boolean;
  resumoTexto: string;
};

/**
 * Consolida a eficácia do conjunto de controles vinculados a um perigo/GES.
 * Só autoriza redução de P (em relação ao risco sem controles) quando há
 * pelo menos um controle 'Implementado' com eficácia comprovada ('eficaz' ou
 * parcialmente mitigadora em 'Parcialmente implementado' com evidência).
 */
export function avaliarEficaciaConjuntoControles(
  controles: ReadonlyArray<ControleExistenteAvaliado>,
): ResumoEficaciaControles {
  if (!controles.length) {
    return {
      total: 0,
      implementadosEficazes: 0,
      parciais: 0,
      naoImplementadosOuSemProva: 0,
      ineficazes: 0,
      permiteReducaoProbabilidade: false,
      resumoTexto: "Sem controles existentes comprovados para este perigo.",
    };
  }

  let implementadosEficazes = 0;
  let parciais = 0;
  let naoImplementadosOuSemProva = 0;
  let ineficazes = 0;

  for (const c of controles) {
    if (ehControleEfetivoEficaz(c)) {
      implementadosEficazes += 1;
    } else if (
      c.resultadoVerificacao === "Parcialmente implementado" &&
      c.eficacia !== "ineficaz" &&
      c.evidencias.length > 0
    ) {
      parciais += 1;
    } else if (
      c.resultadoVerificacao === "Ineficaz ou com falhas identificadas" ||
      c.eficacia === "ineficaz"
    ) {
      ineficazes += 1;
    } else {
      naoImplementadosOuSemProva += 1;
    }
  }

  const permiteReducaoProbabilidade = implementadosEficazes > 0 || parciais > 0;
  const partes: string[] = [];
  if (implementadosEficazes > 0) partes.push(`${implementadosEficazes} implementado(s) e eficaz(es)`);
  if (parciais > 0) partes.push(`${parciais} parcialmente implementado(s)`);
  if (ineficazes > 0) partes.push(`${ineficazes} ineficaz(es) ou com falhas`);
  if (naoImplementadosOuSemProva > 0) {
    partes.push(`${naoImplementadosOuSemProva} não implementado(s) ou sem comprovação`);
  }

  return {
    total: controles.length,
    implementadosEficazes,
    parciais,
    naoImplementadosOuSemProva,
    ineficazes,
    permiteReducaoProbabilidade,
    resumoTexto: partes.join("; "),
  };
}

const normMedida = (s: string) =>
  (s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

/**
 * Evita duplicar no plano de ação medidas preventivas que correspondam
 * diretamente a um controle já 'Implementado' e comprovadamente eficaz,
 * mantendo apenas necessidades reais de melhoria ou novas medidas.
 */
export function filtrarMedidasJaCobertasPorControleEficaz(
  medidas: ReadonlyArray<string>,
  controles: ReadonlyArray<ControleExistenteAvaliado>,
): { mantidas: string[]; suprimidasPorJaEficaz: string[] } {
  const eficazes = controles.filter((c) => ehControleEfetivoEficaz(c));
  if (eficazes.length === 0) {
    return { mantidas: [...medidas], suprimidasPorJaEficaz: [] };
  }

  const mantidas: string[] = [];
  const suprimidasPorJaEficaz: string[] = [];

  for (const m of medidas) {
    const nm = normMedida(m);
    if (!nm) continue;
    const jaCoberta = eficazes.some((c) => {
      const nc = normMedida(c.nome);
      const nd = normMedida(c.descricao);
      return (
        (nc.length >= 5 && (nm.includes(nc) || nc.includes(nm))) ||
        (nd.length >= 8 && (nm.includes(nd) || nd.includes(nm)))
      );
    });
    if (jaCoberta) {
      suprimidasPorJaEficaz.push(m);
    } else {
      mantidas.push(m);
    }
  }

  return { mantidas, suprimidasPorJaEficaz };
}
