import { useCallback, useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { getDadosPainelAdmin } from "./admin-respostas.functions";
import type { PainelAdminDados } from "./admin-respostas-server";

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
      const res = await fetchDados({
        headers: {
          Authorization: `Bearer ${session.access_token}`,
        },
      } as any);
      if (!res || typeof res !== "object" || !("modo" in res)) {
        setErro(typeof res === "string" ? res : "Não foi possível carregar os dados.");
        return null;
      }
      setDados(res);
      return res;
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
