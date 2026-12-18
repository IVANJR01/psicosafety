import { useCallback, useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Eye } from "lucide-react";
import { toast } from "sonner";
import { useDialogo } from "@/components/DialogoProvider";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import {
  listarRespostasOcultasAdmin,
  reexibirRespostaAdmin,
} from "@/lib/admin-respostas.functions";

type Oculta = {
  id: string;
  empresa: string;
  respondidaEm: string | null;
  motivo: string;
  ocultadaEm: string;
};

async function authHeaders() {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  return { Authorization: `Bearer ${session?.access_token ?? ""}` };
}

/**
 * Respostas ocultas: continuam guardadas e podem voltar aos cálculos.
 * Só aparece para administradores e só quando houver alguma oculta.
 */
export function RespostasOcultasCard({ onAlterado }: { onAlterado?: () => void }) {
  const listar = useServerFn(listarRespostasOcultasAdmin);
  const reexibir = useServerFn(reexibirRespostaAdmin);
  const [ocultas, setOcultas] = useState<Oculta[]>([]);
  const { pedirTexto } = useDialogo();
  const [busy, setBusy] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    try {
      const r = (await listar({ headers: await authHeaders() } as never)) as
        { ocultas?: Oculta[] } | undefined;
      // Sessão expirada ou recusada pelo servidor devolve outra forma: sem a
      // lista, o card some em vez de derrubar a tela de Relatórios inteira.
      setOcultas(Array.isArray(r?.ocultas) ? r.ocultas : []);
    } catch {
      setOcultas([]);
    }
  }, [listar]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  if (ocultas.length === 0) return null;

  const voltar = async (o: Oculta) => {
    const motivo = await pedirTexto({
      titulo: "Devolver resposta aos cálculos",
      descricao: "O motivo fica registrado na auditoria.",
      rotulo: "Motivo",
      minimo: 10,
      multilinha: true,
      confirmar: "Devolver aos cálculos",
    });
    if (motivo == null) return;
    if (motivo.trim().length < 10) {
      toast.error("Motivo muito curto. Nada foi alterado.");
      return;
    }
    setBusy(o.id);
    try {
      await reexibir({ data: { respostaId: o.id, motivo }, headers: await authHeaders() } as never);
      toast.success("Resposta reexibida. Ela volta aos cálculos.");
      await carregar();
      onAlterado?.();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível reexibir.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card className="print:hidden">
      <CardContent className="pt-6 space-y-3">
        <div>
          <h2 className="font-semibold">Respostas ocultas ({ocultas.length})</h2>
          <p className="text-sm text-muted-foreground">
            Continuam guardadas e fora dos cálculos. Nenhuma resposta é apagada.
          </p>
        </div>
        <ul className="divide-y text-sm">
          {ocultas.map((o) => (
            <li key={o.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-medium">{o.empresa}</div>
                <div className="text-xs text-muted-foreground">
                  Ocultada em {new Date(o.ocultadaEm).toLocaleDateString("pt-BR")} · {o.motivo}
                </div>
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={busy === o.id}
                onClick={() => voltar(o)}
                aria-label={`Reexibir resposta de ${o.empresa}`}
              >
                <Eye className="h-3.5 w-3.5 mr-1" /> Reexibir
              </Button>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
