import { createContext, useCallback, useContext, useRef, useState } from "react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";

/**
 * Diálogos do sistema no lugar de `window.confirm` / `window.prompt`.
 *
 * Os nativos destoam do visual, não respeitam o tema, não têm rótulo
 * associado ao campo e alguns navegadores os bloqueiam. Aqui a chamada continua
 * de uma linha só — `if (!(await confirmar({...}))) return;` — para que a troca
 * não mude o fluxo de nenhuma tela.
 */

export type OpcoesConfirmar = {
  titulo: string;
  descricao?: React.ReactNode;
  confirmar?: string;
  cancelar?: string;
  /** Ação que apaga ou remove algo: botão vermelho. */
  destrutivo?: boolean;
};

export type OpcoesTexto = {
  titulo: string;
  descricao?: React.ReactNode;
  rotulo: string;
  placeholder?: string;
  /** Mínimo de caracteres (sem contar espaços nas pontas). */
  minimo?: number;
  /** Campo de várias linhas (motivos, justificativas). */
  multilinha?: boolean;
  confirmar?: string;
};

type Pedido =
  | ({ tipo: "confirmar"; resolver: (v: boolean) => void } & OpcoesConfirmar)
  | ({ tipo: "texto"; resolver: (v: string | null) => void } & OpcoesTexto);

type Api = {
  confirmar: (o: OpcoesConfirmar) => Promise<boolean>;
  pedirTexto: (o: OpcoesTexto) => Promise<string | null>;
};

const Ctx = createContext<Api | null>(null);

export function useDialogo(): Api {
  const api = useContext(Ctx);
  if (!api) throw new Error("useDialogo precisa do <DialogoProvider> acima na árvore");
  return api;
}

export function DialogoProvider({ children }: { children: React.ReactNode }) {
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const [texto, setTexto] = useState("");
  // Garante que cada pedido é respondido uma vez só (fechar + clicar).
  const respondido = useRef(false);

  const confirmar = useCallback(
    (o: OpcoesConfirmar) =>
      new Promise<boolean>((resolver) => {
        respondido.current = false;
        setPedido({ tipo: "confirmar", resolver, ...o });
      }),
    [],
  );
  const pedirTexto = useCallback(
    (o: OpcoesTexto) =>
      new Promise<string | null>((resolver) => {
        respondido.current = false;
        setTexto("");
        setPedido({ tipo: "texto", resolver, ...o });
      }),
    [],
  );

  const responder = (v: boolean | string | null) => {
    if (!pedido || respondido.current) return;
    respondido.current = true;
    if (pedido.tipo === "confirmar") pedido.resolver(v === true);
    else pedido.resolver(typeof v === "string" ? v : null);
    setPedido(null);
  };

  const minimo = pedido?.tipo === "texto" ? (pedido.minimo ?? 1) : 0;
  const curto = pedido?.tipo === "texto" && texto.trim().length < minimo;

  return (
    <Ctx.Provider value={{ confirmar, pedirTexto }}>
      {children}
      <AlertDialog open={!!pedido} onOpenChange={(o) => !o && responder(null)}>
        {pedido && (
          <AlertDialogContent>
            <form
              className="grid gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (pedido.tipo === "confirmar") responder(true);
                else if (!curto) responder(texto.trim());
              }}
            >
              <AlertDialogHeader>
                <AlertDialogTitle>{pedido.titulo}</AlertDialogTitle>
                {pedido.descricao && (
                  <AlertDialogDescription>{pedido.descricao}</AlertDialogDescription>
                )}
              </AlertDialogHeader>
              {pedido.tipo === "texto" && (
                <div className="grid gap-1.5">
                  <Label htmlFor="dialogo-texto">{pedido.rotulo}</Label>
                  {pedido.multilinha ? (
                    <Textarea
                      id="dialogo-texto"
                      autoFocus
                      rows={3}
                      value={texto}
                      placeholder={pedido.placeholder}
                      onChange={(e) => setTexto(e.target.value)}
                      aria-invalid={texto.length > 0 && curto}
                    />
                  ) : (
                    <Input
                      id="dialogo-texto"
                      autoFocus
                      value={texto}
                      placeholder={pedido.placeholder}
                      onChange={(e) => setTexto(e.target.value)}
                      aria-invalid={texto.length > 0 && curto}
                    />
                  )}
                  {minimo > 1 && (
                    <p className="text-xs text-muted-foreground">
                      Mínimo de {minimo} caracteres ({texto.trim().length}/{minimo}).
                    </p>
                  )}
                </div>
              )}
              <AlertDialogFooter>
                <AlertDialogCancel type="button">
                  {pedido.tipo === "confirmar" ? (pedido.cancelar ?? "Cancelar") : "Cancelar"}
                </AlertDialogCancel>
                <Button
                  type="submit"
                  disabled={curto}
                  variant={
                    pedido.tipo === "confirmar" && pedido.destrutivo ? "destructive" : "default"
                  }
                >
                  {pedido.confirmar ?? "Confirmar"}
                </Button>
              </AlertDialogFooter>
            </form>
          </AlertDialogContent>
        )}
      </AlertDialog>
    </Ctx.Provider>
  );
}
