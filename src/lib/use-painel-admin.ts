import { useCallback, useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { getDadosPainelAdmin } from "./admin-respostas.functions";
import {
  montarPayloadPainelAdmin,
  type EmpresaComOwner,
  type PainelAdminDados,
} from "./admin-respostas-server";
import { isPerfilTecnicoSst } from "./auth";
import { listCampanhas } from "./campanhas";
import { listEmpresas } from "./empresas";
import { listRespostas } from "./respostas";

/**
 * Fallback restrito para quando a Server Function (`getDadosPainelAdmin`) está
 * indisponível (ex.: variáveis `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY`
 * ausentes no ambiente serverless).
 *
 * Princípio do menor privilégio: SOMENTE usuários com papel explícito `admin`
 * ou `tecnico` em `user_roles` podem usar as consultas autenticadas via RLS;
 * `consultor` sem papel técnico e `visualizador` nunca disparam `listRespostas()`.
 */
async function carregarFallbackTecnico(serverErrorMsg: string): Promise<PainelAdminDados> {
  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;
  if (!user) {
    throw new Error("Sessão expirada. Faça login novamente.");
  }

  const [{ data: roleRows, error: roleErr }, { data: profile }] = await Promise.all([
    supabase.from("user_roles").select("role").eq("user_id", user.id),
    supabase.from("profiles").select("empresa_id").eq("user_id", user.id).maybeSingle(),
  ]);
  if (roleErr) throw roleErr;

  const roles = (roleRows ?? []).map((r) => String(r.role));
  if (!isPerfilTecnicoSst(roles)) {
    throw new Error(
      `Painel agregado indisponível no servidor (${serverErrorMsg}). Configure SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY e SUPABASE_SERVICE_ROLE_KEY no ambiente.`,
    );
  }

  const ehAdmin = roles.includes("admin");
  const [empresas, campanhas, respostas, ownerRowsRes, versoesRes] = await Promise.all([
    listEmpresas({ ownerOnly: !ehAdmin }),
    listCampanhas(),
    listRespostas(),
    supabase.from("empresas").select("id,owner_user_id"),
    supabase.from("questionario_versoes").select("id,nome,codigo"),
  ]);

  const ownersMap = new Map<string, string | null>(
    (ownerRowsRes.data ?? []).map((o: any) => [o.id, o.owner_user_id ?? null]),
  );
  const empresasComOwner: EmpresaComOwner[] = empresas.map((e) => ({
    ...e,
    owner_user_id: ownersMap.get(e.id) ?? null,
  }));

  return montarPayloadPainelAdmin({
    userId: user.id,
    roles,
    profileEmpresaId: profile?.empresa_id ?? null,
    empresas: empresasComOwner,
    campanhas,
    respostas,
    dimensoesPorVersao: new Map(),
    versoesCatalogo: ((versoesRes.data ?? []) as Array<{ id: string; nome: string; codigo?: string }>),
  });
}

export function usePainelAdminDados() {
  const fetchDados = useServerFn(getDadosPainelAdmin);
  const [dados, setDados] = useState<PainelAdminDados | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);

  const recarregar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.access_token) {
        setErro("Sessão expirada. Faça login novamente.");
        return null;
      }

      let serverErrMsg = "Resposta inválida do servidor.";
      try {
        const rawRes: unknown = await fetchDados({
          headers: {
            Authorization: `Bearer ${session.access_token}`,
          },
        } as any);
        if (rawRes && typeof rawRes === "object" && "modo" in rawRes) {
          const typedRes = rawRes as PainelAdminDados;
          setDados(typedRes);
          return typedRes;
        }
        if (typeof rawRes === "string" && rawRes.trim()) {
          serverErrMsg =
            rawRes.includes("<!DOCTYPE") || rawRes.includes("<html")
              ? "Erro interno HTTP 500 na função do servidor"
              : rawRes;
        }
      } catch (serverErr) {
        serverErrMsg = serverErr instanceof Error ? serverErr.message : String(serverErr);
      }

      console.warn("[usePainelAdminDados] Fallback técnico RLS acionado:", serverErrMsg);
      const fallback = await carregarFallbackTecnico(serverErrMsg);
      setDados(fallback);
      return fallback;
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
      return null;
    } finally {
      setCarregando(false);
    }
  }, [fetchDados]);

  useEffect(() => {
    void recarregar();
  }, [recarregar]);

  return { dados, carregando, erro, recarregar };
}
