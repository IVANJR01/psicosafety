import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { LinhaPlano } from "@/lib/exports/aep-conteudo";
import {
  STATUS_PLANO,
  STATUS_PLANO_ROTULO,
  acaoPlanoVazia,
  chaveAcaoPlano,
  chaveRascunhoPlano,
  medidasComoTexto,
  type AcaoPlano,
  type AcoesPlano,
  type StatusPlano,
} from "@/lib/plano-acao";
import { salvarAcaoPlano } from "@/lib/plano-acao-db";
import { formatarErroSupabase } from "@/lib/supabase-erro";
import { aplicarModeloAcoesPlano } from "@/lib/medidas-aep";

export type EdicaoPlanoInventario = {
  empresaId: string;
  campanhaId: string | null;
  acoes: AcoesPlano;
  onSalvo: (proxima: AcoesPlano) => void;
};

function lerRascunho(chave: string): AcoesPlano {
  try {
    const bruto = localStorage.getItem(chave);
    if (!bruto) return {};
    const lido = JSON.parse(bruto) as AcoesPlano;
    return lido && typeof lido === "object" ? lido : {};
  } catch {
    return {};
  }
}

function gravarRascunho(chave: string, rascunho: AcoesPlano) {
  localStorage.setItem(chave, JSON.stringify(rascunho));
}

function limparRascunhoAcao(chave: string, id: string) {
  const atual = lerRascunho(chave);
  delete atual[id];
  if (Object.keys(atual).length === 0) localStorage.removeItem(chave);
  else gravarRascunho(chave, atual);
}

function acaoAtual(edicao: EdicaoPlanoInventario, linha: LinhaPlano): AcaoPlano {
  const id = chaveAcaoPlano(linha.gesChave, linha.perigo);
  const chave = chaveRascunhoPlano(edicao.empresaId, edicao.campanhaId);
  const rascunho = lerRascunho(chave)[id];
  const salvo = edicao.acoes[id];
  const base = acaoPlanoVazia(linha.gesChave, linha.perigo, medidasComoTexto(linha.medidas), linha.prazo);
  return { ...base, ...salvo, ...rascunho, gesChave: linha.gesChave, perigo: linha.perigo };
}

export function DialogoEditarPlano({
  open,
  linha,
  edicao,
  onClose,
}: {
  open: boolean;
  linha: LinhaPlano | null;
  edicao: EdicaoPlanoInventario;
  onClose: () => void;
}) {
  const [form, setForm] = useState<AcaoPlano>(acaoPlanoVazia("", ""));
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");

  useEffect(() => {
    if (!open || !linha) return;
    setForm(acaoAtual(edicao, linha));
    setErro("");
  }, [open, linha, edicao.empresaId, edicao.campanhaId]);

  const atualizar = (patch: Partial<AcaoPlano>) => {
    if (!linha) return;
    setForm((atual) => {
      const proximo = { ...atual, ...patch, gesChave: linha.gesChave, perigo: linha.perigo };
      const chave = chaveRascunhoPlano(edicao.empresaId, edicao.campanhaId);
      gravarRascunho(chave, {
        ...lerRascunho(chave),
        [chaveAcaoPlano(linha.gesChave, linha.perigo)]: proximo,
      });
      return proximo;
    });
    setErro("");
  };

  const salvar = async () => {
    if (!linha) return;
    if (!form.medidas.trim()) {
      setErro("Escreva ao menos uma medida proposta.");
      requestAnimationFrame(() => document.getElementById("plano-medidas")?.focus());
      return;
    }
    setSalvando(true);
    try {
      const gravar = { ...form, gesChave: linha.gesChave, perigo: linha.perigo };
      await salvarAcaoPlano(edicao.empresaId, edicao.campanhaId, gravar);
      limparRascunhoAcao(
        chaveRascunhoPlano(edicao.empresaId, edicao.campanhaId),
        chaveAcaoPlano(linha.gesChave, linha.perigo),
      );
      edicao.onSalvo({ ...edicao.acoes, [chaveAcaoPlano(linha.gesChave, linha.perigo)]: gravar });
      toast.success(`Ação salva: ${linha.perigo}`);
      onClose();
    } catch (err) {
      const mensagem = formatarErroSupabase(err);
      setErro(`Não foi possível salvar a ação: ${mensagem}`);
      toast.error(`Não foi possível salvar a ação: ${mensagem}`);
    } finally {
      setSalvando(false);
    }
  };

  if (!linha) return null;

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Editar ação</DialogTitle>
          <DialogDescription>
            {linha.ges} · {linha.perigo}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="plano-medidas">Medidas propostas</Label>
            <Textarea
              id="plano-medidas"
              rows={4}
              placeholder="Uma medida por linha. Parte da sugestão do Guia MTE; ajuste com a empresa."
              value={form.medidas}
              onChange={(e) => atualizar({ medidas: e.target.value })}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>Responsável</Label>
              <Input
                placeholder="Nome ou função"
                value={form.responsavel}
                onChange={(e) => atualizar({ responsavel: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label>Prazo</Label>
              <Input
                placeholder={linha.prazo}
                value={form.prazo}
                onChange={(e) => atualizar({ prazo: e.target.value })}
              />
            </div>
          </div>
          <div className="space-y-1">
            <Label>Acompanhamento</Label>
            <Textarea
              rows={2}
              placeholder="Como a empresa vai acompanhar a implantação"
              value={form.acompanhamento}
              onChange={(e) => atualizar({ acompanhamento: e.target.value })}
            />
          </div>
          <div className="space-y-1">
            <Label>Aferição de eficácia</Label>
            <Textarea
              rows={2}
              placeholder="Como conferir se a medida funcionou"
              value={form.afericao}
              onChange={(e) => atualizar({ afericao: e.target.value })}
            />
          </div>
          <div className="max-w-xs space-y-1">
            <Label>Status</Label>
            <Select
              value={form.status}
              onValueChange={(v) => atualizar({ status: v as StatusPlano })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STATUS_PLANO.map((s) => (
                  <SelectItem key={s} value={s}>
                    {STATUS_PLANO_ROTULO[s]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <DialogFooter>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                const id = chaveAcaoPlano(linha.gesChave, linha.perigo);
                const r = aplicarModeloAcoesPlano({
                  perigo: linha.perigo,
                  gesChave: linha.gesChave,
                  atual: form.medidas,
                  salvo: edicao.acoes[id]?.medidas,
                });
                if (r.aplicou) atualizar({ medidas: r.texto });
                if (r.aplicou) toast.success("Modelo de ações aplicado. Salve para gravar.");
                else if (r.recusou)
                  toast.message("Ação já salva pelo técnico não foi alterada.");
                else toast.message("Não há modelo de ações para este perigo.");
              }}
            >
              Aplicar modelo do setor
            </Button>
            <Button type="button" onClick={salvar} disabled={salvando}>
              {salvando ? "Salvando…" : "Salvar ação"}
            </Button>
            {erro ? <span className="text-sm text-destructive">{erro}</span> : null}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
