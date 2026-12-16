import { supabaseAdmin } from "./client.server";
import { autorizarAcessoEmpresaCampo } from "@/lib/avaliacao-ocupacional-server";

let warnedMissingAdmin = false;

export function hasSupabaseAdminEnv(): boolean {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

/**
 * Seleciona o cliente Supabase no servidor:
 * - Usa `supabaseAdmin` (service_role) quando configurado ou quando não há cliente de usuário (ex.: testes/webhooks).
 * - Faz fallback seguro para o cliente autenticado do usuário (`context.supabase`, sob RLS) quando
 *   `SUPABASE_SERVICE_ROLE_KEY` ainda não está provisionada no ambiente Vercel.
 */
export function resolveServerDb(contextSupabase?: any): any {
  if (!contextSupabase) {
    return supabaseAdmin as any;
  }
  if (hasSupabaseAdminEnv()) {
    return supabaseAdmin as any;
  }
  if (!warnedMissingAdmin) {
    warnedMissingAdmin = true;
    console.warn(
      "[Supabase] SUPABASE_SERVICE_ROLE_KEY ausente; operando com cliente autenticado sob RLS.",
    );
  }
  return contextSupabase as any;
}

export async function garantirAutorizacaoEmpresaServer(
  userId: string,
  empresaId: string,
  contextSupabase?: any,
) {
  const db = resolveServerDb(contextSupabase);
  const [
    { data: roleRows, error: roleErr },
    { data: profile, error: profErr },
    { data: emp, error: empErr },
  ] = await Promise.all([
    db.from("user_roles").select("role").eq("user_id", userId),
    db.from("profiles").select("empresa_id").eq("user_id", userId).maybeSingle(),
    db.from("empresas").select("id,owner_user_id").eq("id", empresaId).maybeSingle(),
  ]);

  if (roleErr) throw roleErr;
  if (profErr) throw profErr;
  if (empErr) throw empErr;
  if (!emp) throw new Error("Empresa não encontrada.");

  const roles = (roleRows ?? []).map((r: any) => String(r.role));
  const auth = autorizarAcessoEmpresaCampo({
    userRoles: roles,
    userId,
    empresaId: emp.id,
    empresaOwnerUserId: (emp as any).owner_user_id ?? null,
    profileEmpresaId: profile?.empresa_id ?? null,
  });
  if (!auth.ok) {
    throw new Error(auth.motivo);
  }
  return auth;
}
