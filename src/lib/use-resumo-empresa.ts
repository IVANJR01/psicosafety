import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { getResumoGerencialEmpresa } from "./empresa-resumo.functions";
import type { ResumoGerencialEmpresa } from "./empresa-resumo-server";

export function useResumoGerencialEmpresa(versaoEscolhida?: string | null) {
  const fetchResumo = useServerFn(getResumoGerencialEmpresa);
  const [resumo, setResumo] = useState<ResumoGerencialEmpresa | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let ativo = true;
    (async () => {
      setCarregando(true);
      setErro(null);
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!session?.access_token) {
          if (ativo) {
            setErro("Sessão expirada. Faça login novamente.");
            setCarregando(false);
          }
          return;
        }
        const res = await fetchResumo({
          data: versaoEscolhida ? { versaoId: versaoEscolhida } : undefined,
          headers: {
            Authorization: `Bearer ${session.access_token}`,
          },
        } as any);
        if (!ativo) return;
        if (!res || typeof res !== "object" || !("aggGeral" in res)) {
          setErro(typeof res === "string" ? res : "Não foi possível carregar o resumo.");
        } else {
          setResumo(res);
        }
      } catch (e) {
        if (ativo) setErro(e instanceof Error ? e.message : String(e));
      } finally {
        if (ativo) setCarregando(false);
      }
    })();
    return () => {
      ativo = false;
    };
  }, [fetchResumo, versaoEscolhida]);

  return { resumo, carregando, erro };
}
