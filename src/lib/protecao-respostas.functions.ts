import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { autorizarConsultaEmpresa } from "./empresa-resumo-server";
import type { UsoVersoes } from "./protecao-respostas";

/*
 * Só LEITURA. A contagem é feita no servidor porque, no navegador, a RLS pode
 * esconder respostas e devolver zero — e zero liberaria a exclusão.
 */

async function papeis(userId: string): Promise<string[]> {
  const { data, error } = await supabaseAdmin
    .from("user_roles")
    .select("role")
    .eq("user_id", userId);
  if (error) throw error;
  return (data ?? []).map((r) => String(r.role));
}

/** Quantas respostas a empresa tem (conferência antes de excluir). */
export const contarRespostasEmpresa = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ codigo: z.string().min(1).max(100) }).parse(input))
  .handler(async ({ data, context }): Promise<{ total: number }> => {
    const { userId } = context;
    const [roles, perfil, empresa] = await Promise.all([
      papeis(userId),
      supabaseAdmin.from("profiles").select("empresa_id").eq("user_id", userId).maybeSingle(),
      supabaseAdmin
        .from("empresas")
        .select("id,owner_user_id")
        .eq("codigo", data.codigo)
        .maybeSingle(),
    ]);
    if (empresa.error) throw empresa.error;
    if (!empresa.data) throw new Response("Empresa não encontrada", { status: 404 });

    // O dono da carteira (consultor) pode excluir a própria empresa; os demais
    // seguem a regra de acesso já usada no portal.
    if (empresa.data.owner_user_id !== userId) {
      const auth = autorizarConsultaEmpresa({
        roles,
        userId,
        profileEmpresaId: perfil.data?.empresa_id ?? null,
        requestedEmpresaId: empresa.data.id,
        targetEmpresaId: empresa.data.id,
        empresaOwnerUserId: empresa.data.owner_user_id ?? null,
      });
      if (!auth.ok) throw new Response(`Forbidden: ${auth.motivo}`, { status: 403 });
    }

    const { count, error } = await supabaseAdmin
      .from("respostas")
      .select("id", { count: "exact", head: true })
      .eq("empresa_id", empresa.data.id);
    if (error) throw error;
    if (count === null) throw new Error("Contagem de respostas indisponível");
    return { total: count };
  });

/** Quais versões do questionário já têm respostas (trava do editor). Só admin. */
export const getUsoVersoesQuestionario = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<UsoVersoes> => {
    if (!(await papeis(context.userId)).includes("admin"))
      throw new Response("Forbidden: restrito ao administrador", { status: 403 });

    const { data: versoes, error } = await supabaseAdmin.from("questionario_versoes").select("id");
    if (error) throw error;
    const contar = async (versaoId: string | null) => {
      const q = supabaseAdmin.from("respostas").select("id", { count: "exact", head: true });
      const r = await (versaoId ? q.eq("versao_id", versaoId) : q.is("versao_id", null));
      if (r.error) throw r.error;
      if (r.count === null) throw new Error("Contagem de respostas indisponível");
      return r.count;
    };
    const ids = (versoes ?? []).map((v) => v.id);
    const [semVersao, ...porVersao] = await Promise.all([contar(null), ...ids.map(contar)]);
    return {
      versoesComRespostas: ids.filter((_, i) => porVersao[i] > 0),
      temRespostaSemVersao: semVersao > 0,
    };
  });
