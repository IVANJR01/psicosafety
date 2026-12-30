// Bloqueio de PDF durante a demonstração.
//
// Na demonstração o cliente usa a plataforma inteira, mas não emite
// relatórios em PDF: isso fica para quem assina um plano. A verificação lê o
// entitlement no banco (não confia em nada guardado na tela). Se a leitura
// falhar, não bloqueia: um problema de rede não pode impedir quem paga.
export const MENSAGEM_PDF_DEMONSTRACAO =
  "A emissão de relatórios em PDF não está disponível na demonstração. Assine um plano para emitir.";

export class PdfBloqueadoNaDemonstracao extends Error {
  constructor() {
    super(MENSAGEM_PDF_DEMONSTRACAO);
    this.name = "PdfBloqueadoNaDemonstracao";
  }
}

/** Decide a partir do entitlement lido do banco. */
export function pdfBloqueadoPeloEntitlement(ent: unknown): boolean {
  return (
    !!ent && typeof ent === "object" && (ent as { demonstracao?: unknown }).demonstracao === true
  );
}

export async function exigirPdfLiberado(): Promise<void> {
  const { supabase } = await import("@/integrations/supabase/client");
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  const rpc = supabase.rpc.bind(supabase) as unknown as (
    fn: string,
    args: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: { message: string } | null }>;
  const { data, error } = await rpc("entitlement_da_conta", { _user_id: user.id });
  if (error) return;
  if (pdfBloqueadoPeloEntitlement(data)) throw new PdfBloqueadoNaDemonstracao();
}
