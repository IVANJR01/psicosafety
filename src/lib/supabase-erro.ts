/** Extrai texto legível de erros do PostgREST/Supabase, sem `[object Object]`. */

function textoUtil(valor: unknown): string {
  if (typeof valor !== "string") return "";
  const t = valor.trim();
  return t && t !== "[object Object]" ? t : "";
}

function doObjeto(err: object): string {
  const o = err as {
    message?: unknown;
    details?: unknown;
    hint?: unknown;
    code?: unknown;
    cause?: unknown;
  };
  const partes: string[] = [];
  const mensagem = textoUtil(o.message);
  const detalhes = textoUtil(o.details);
  const dica = textoUtil(o.hint);
  const codigo = textoUtil(o.code);
  if (mensagem) partes.push(mensagem);
  if (detalhes && detalhes !== mensagem) partes.push(detalhes);
  if (dica && dica !== mensagem && dica !== detalhes) partes.push(dica);
  if (codigo) partes.push(`(${codigo})`);
  if (partes.length === 0 && o.cause != null && o.cause !== err) {
    return formatarErroSupabase(o.cause);
  }
  return partes.join(" — ");
}

export function formatarErroSupabase(err: unknown): string {
  if (err == null) return "erro desconhecido";
  if (typeof err === "string") return textoUtil(err) || "erro desconhecido";
  if (typeof err !== "object") return String(err);
  const doObj = doObjeto(err);
  if (doObj) return doObj;
  if (err instanceof Error) {
    const msg = textoUtil(err.message);
    if (msg) return msg;
  }
  return "erro desconhecido";
}

export function ehViolacaoUnica(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: unknown }).code === "23505";
}
