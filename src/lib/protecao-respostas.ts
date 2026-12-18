import type { Resposta } from "./respostas";

/**
 * Proteção das respostas já coletadas. Regra do responsável técnico
 * (dez/2026): resposta coletada é definitiva — não se apaga nem muda de
 * significado. `answers` é indexado pelo CÓDIGO da pergunta, então trocar o
 * código deixa a resposta órfã, e trocar texto, escala ou inversão faz a
 * resposta antiga valer para outra pergunta.
 */

/** Uso das versões do questionário, informado pelo servidor. */
export type UsoVersoes = { versoesComRespostas: string[]; temRespostaSemVersao: boolean };

/**
 * Bloco travado: a versão dele já tem respostas. Sem a informação do servidor
 * (`null`), trava — na dúvida, não deixa estragar dado coletado. Bloco sem
 * versão trava se existir qualquer resposta.
 */
export function dimensaoTravada(
  dim: { versao_id?: string | null },
  uso: UsoVersoes | null,
): boolean {
  // Resposta do servidor em outra forma (sessão recusada): trata como sem
  // informação e trava, em vez de quebrar a tela.
  if (!uso || !Array.isArray(uso.versoesComRespostas)) return true;
  if (dim.versao_id) return uso.versoesComRespostas.includes(dim.versao_id);
  return uso.temRespostaSemVersao || uso.versoesComRespostas.length > 0;
}

type PerguntaEditavel = {
  codigo: string;
  texto: string;
  escala: string;
  reverse: boolean;
  ordem: number;
  ativo: boolean;
};

/** Colunas que podem ir no UPDATE: travada, só ordem e ativo. */
export function camposEditaveisPergunta(p: PerguntaEditavel, travada: boolean) {
  const livres = { ordem: p.ordem, ativo: p.ativo };
  if (travada) return livres;
  return {
    codigo: p.codigo.trim(),
    texto: p.texto.trim(),
    escala: p.escala,
    reverse: p.reverse,
    ...livres,
  };
}

export const MSG_QUESTIONARIO_TRAVADO =
  "Esta versão já tem respostas. Código, texto, escala, inversão e remoção ficam bloqueados para não perder os dados coletados. Você ainda pode ativar, desativar e reordenar.";

/** Motivo para não excluir a empresa, ou `null` se não há respostas. */
export function bloqueioExclusaoEmpresa(totalRespostas: number): string | null {
  if (!Number.isFinite(totalRespostas) || totalRespostas < 0)
    return "Não foi possível conferir as respostas desta empresa. A exclusão foi cancelada.";
  if (totalRespostas === 0) return null;
  return `Esta empresa tem ${totalRespostas} resposta(s) coletada(s) e não pode ser excluída: as respostas seriam apagadas junto.`;
}

// ----- Cópia de segurança das respostas (CSV) -----

/** Escapa a célula e neutraliza fórmula (=, +, -, @) ao abrir no Excel. */
function celula(v: string): string {
  const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * CSV fiel às respostas: uma linha por resposta, uma coluna por código de
 * pergunta e o `answers` original em JSON, que permite reconstruir o registro
 * mesmo se o questionário mudar.
 */
export function gerarCsvRespostas(respostas: ReadonlyArray<Resposta>): string {
  const codigos = [...new Set(respostas.flatMap((r) => Object.keys(r.answers ?? {})))].sort(
    (a, b) => a.localeCompare(b, "pt-BR", { numeric: true }),
  );
  const cab = [
    "id",
    "data",
    "versao_id",
    "campanha_id",
    "codigo_empresa",
    "empresa",
    "setor",
    "funcao",
    ...codigos,
    "respostas_json",
  ];
  const linhas = respostas.map((r) => [
    r.id,
    r.criadoEm,
    r.versaoId ?? "",
    r.campanhaId ?? "",
    r.codigoEmpresa,
    r.nomeEmpresa,
    r.setor,
    r.cargo,
    ...codigos.map((c) => String(r.answers?.[c] ?? "")),
    JSON.stringify(r.answers ?? {}),
  ]);
  return "\uFEFF" + [cab, ...linhas].map((l) => l.map(celula).join(";")).join("\r\n") + "\r\n";
}

export function baixarCsvRespostas(respostas: ReadonlyArray<Resposta>, fileName: string): void {
  const url = URL.createObjectURL(
    new Blob([gerarCsvRespostas(respostas)], { type: "text/csv;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}
