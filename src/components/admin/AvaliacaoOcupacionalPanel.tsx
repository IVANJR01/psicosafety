import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  Pencil,
  Plus,
  Save,
  ShieldAlert,
  Trash2,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import {
  excluirAvaliacaoOcupacional,
  getRegistrosCampoEmpresa,
  salvarAvaliacaoOcupacional,
  salvarEfetivoGes,
  type RegistrosCampoEmpresaResult,
} from "@/lib/avaliacao-ocupacional.functions";
import {
  FONTES_EVIDENCIA_CAMPO,
  formatarDataCampoBr,
  MTE_MAPA,
  type OrigemPerigoCampo,
  type RegistroAvaliacaoOcupacional,
  type RegistroEfetivoGes,
} from "@/lib/avaliacao-ocupacional-server";
import {
  avaliarEficaciaConjuntoControles,
  ESTADOS_CONTROLE_EXISTENTE,
  TIPOS_EVIDENCIA_CONTROLE,
  TIPOS_MEDIDA_CONTROLE,
  type ControleExistenteAvaliado,
  type EstadoControleExistente,
  type NivelEficaciaControle,
} from "@/lib/controles-avaliacao";
import {
  classificarRiscoCompleto,
  CRITERIOS_PROBABILIDADE_INTERNA,
  ESCALA_SEVERIDADE_DETALHADA,
  type Nivel,
} from "@/lib/risco-matriz";
import {
  calcularParticipacaoPct,
  classificarRisco,
  dimIdParaPerigoMte,
  formatGes,
  gesMicroEfetivo,
} from "@/lib/exports/aep-data";

export type GesOpcaoCampo = {
  ges: string;
  setorNome: string;
  setorId?: string | null;
  nRespostas: number;
};

type Props = {
  empresaId: string | null;
  empresaNome: string;
  campanhaId: string | null;
  gesOpcoes: GesOpcaoCampo[];
  responsavelPadrao?: string;
  podeEditar: boolean;
  onRegistrosAlterados?: (totais: {
    efetivos: number;
    avaliacoes: number;
    dados?: RegistrosCampoEmpresaResult;
  }) => void;
};

const PROB_OPCOES = ([1, 2, 3, 4, 5] as const).map((v) => ({
  valor: v,
  rotulo: `${CRITERIOS_PROBABILIDADE_INTERNA[v].titulo} — ${CRITERIOS_PROBABILIDADE_INTERNA[v].criterio}`,
}));

const SEV_OPCOES = ([1, 2, 3, 4, 5] as const).map((v) => ({
  valor: v,
  rotulo: `${ESCALA_SEVERIDADE_DETALHADA[v].titulo} — ${ESCALA_SEVERIDADE_DETALHADA[v].descritor}`,
}));

const FONTES_IDENTIFICACAO = [
  "Questionário + confirmação em campo",
  "Observação das atividades",
  "Entrevistas",
  "Diálogo com trabalhadores",
  "Análise da organização do trabalho",
  "Registros de ocorrências",
  "Avaliação dos controles existentes",
] as const;

const novoControleVazio = (ges: string, resp: string): ControleExistenteAvaliado => ({
  id: `ctrl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  nome: "",
  descricao: "",
  tipoMedida: TIPOS_MEDIDA_CONTROLE[2],
  dataImplementacao: "",
  responsavel: resp || "",
  gesAbrangido: ges || "",
  trabalhadoresAbrangidos: null,
  frequenciaAplicacao: "Contínua / rotina",
  evidencias: [],
  abrangencia: "Todo o GES",
  resultadoVerificacao: "Implementação não comprovada",
  eficacia: "nao_comprovada",
  justificativaTecnica: "",
});

const hojeIso = () => new Date().toISOString().slice(0, 10);

export function AvaliacaoOcupacionalPanel({
  empresaId,
  empresaNome,
  campanhaId,
  gesOpcoes,
  responsavelPadrao = "",
  podeEditar,
  onRegistrosAlterados,
}: Props) {
  const [carregando, setCarregando] = useState(false);
  const [salvandoEfetivoKey, setSalvandoEfetivoKey] = useState<string | null>(null);
  const [salvandoAv, setSalvandoAv] = useState(false);
  const [excluindoId, setExcluindoId] = useState<string | null>(null);

  const [armazenamento, setArmazenamento] = useState<string | null>(null);
  const [efetivos, setEfetivos] = useState<RegistroEfetivoGes[]>([]);
  const [avaliacoes, setAvaliacoes] = useState<RegistroAvaliacaoOcupacional[]>([]);

  // Edição inline de efetivos por GES
  const [efetivoInputs, setEfetivoInputs] = useState<Record<string, string>>({});
  const [efetivoObsInputs, setEfetivoObsInputs] = useState<Record<string, string>>({});

  // Formulário de avaliação ocupacional & evidências
  const [editingId, setEditingId] = useState<string | null>(null);
  const [gesSel, setGesSel] = useState<string>("");
  const [setorManual, setSetorManual] = useState<string>("");
  const [atividade, setAtividade] = useState<string>("");
  const [fonteIdentificacao, setFonteIdentificacao] = useState<string>(FONTES_IDENTIFICACAO[0]);
  const [origemPerigo, setOrigemPerigo] = useState<OrigemPerigoCampo>("catalogo_mte");
  const [perigoCatalogo, setPerigoCatalogo] = useState<string>(MTE_MAPA[5]?.perigo ?? "");
  const [perigoCustom, setPerigoCustom] = useState<string>("");
  const [agente, setAgente] = useState<string>(MTE_MAPA[5]?.agente ?? "");
  const [consequencia, setConsequencia] = useState<string>(MTE_MAPA[5]?.consequencia ?? "");
  const [evidencias, setEvidencias] = useState<string[]>(["Observação das atividades"]);
  const [evidenciaDetalhe, setEvidenciaDetalhe] = useState<string>("");
  const [controlesExistentes, setControlesExistentes] = useState<string>("");
  const [controlesAvaliados, setControlesAvaliados] = useState<ControleExistenteAvaliado[]>([]);
  const [probSemControles, setProbSemControles] = useState<string>("");
  const [prob, setProb] = useState<1 | 2 | 3 | 4 | 5>(2);
  const [sev, setSev] = useState<1 | 2 | 3 | 4 | 5>(3);
  const [probResidual, setProbResidual] = useState<string>("");
  const [justificativa, setJustificativa] = useState<string>("");
  const [medidasTexto, setMedidasTexto] = useState<string>("");
  const [responsavelNome, setResponsavelNome] = useState<string>(responsavelPadrao);
  const [dataAvaliacao, setDataAvaliacao] = useState<string>(hojeIso());

  const onRegistrosAlteradosRef = useRef(onRegistrosAlterados);
  onRegistrosAlteradosRef.current = onRegistrosAlterados;

  const carregarRegistros = useCallback(async () => {
    if (!empresaId) {
      setEfetivos([]);
      setAvaliacoes([]);
      setArmazenamento(null);
      onRegistrosAlteradosRef.current?.({ efetivos: 0, avaliacoes: 0 });
      return;
    }
    setCarregando(true);
    try {
      const res = await getRegistrosCampoEmpresa({
        data: { empresaId, campanhaId: campanhaId ?? null },
      });
      setEfetivos(res.efetivos);
      setAvaliacoes(res.avaliacoes);
      setArmazenamento(res.armazenamento);
      onRegistrosAlteradosRef.current?.({
        efetivos: res.efetivos.length,
        avaliacoes: res.avaliacoes.length,
        dados: res,
      });

      const nextNums: Record<string, string> = {};
      const nextObs: Record<string, string> = {};
      for (const ef of res.efetivos) {
        const k = `${formatGes(ef.ges).toUpperCase()}|${ef.setorNome.toLowerCase()}`;
        nextNums[k] = String(ef.numTrabalhadores);
        nextObs[k] = ef.observacao ?? "";
      }
      setEfetivoInputs(nextNums);
      setEfetivoObsInputs(nextObs);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Erro ao carregar registros ocupacionais.",
      );
    } finally {
      setCarregando(false);
    }
  }, [empresaId, campanhaId]);

  useEffect(() => {
    carregarRegistros();
  }, [carregarRegistros]);

  useEffect(() => {
    if (!gesSel && gesOpcoes.length > 0) {
      setGesSel(gesOpcoes[0].ges);
      setSetorManual(gesOpcoes[0].setorNome);
    }
  }, [gesOpcoes, gesSel]);

  useEffect(() => {
    if (responsavelPadrao && !responsavelNome && !editingId) {
      setResponsavelNome(responsavelPadrao);
    }
  }, [responsavelPadrao, responsavelNome, editingId]);

  const listaEfetivoConsolidada = useMemo(() => {
    const mapa = new Map<
      string,
      {
        key: string;
        ges: string;
        setorNome: string;
        setorId?: string | null;
        nRespostas: number;
        saved?: RegistroEfetivoGes;
      }
    >();
    for (const op of gesOpcoes) {
      const k = `${formatGes(op.ges).toUpperCase()}|${op.setorNome.toLowerCase()}`;
      mapa.set(k, {
        key: k,
        ges: op.ges,
        setorNome: op.setorNome,
        setorId: op.setorId ?? null,
        nRespostas: op.nRespostas,
      });
    }
    for (const ef of efetivos) {
      const k = `${formatGes(ef.ges).toUpperCase()}|${ef.setorNome.toLowerCase()}`;
      const existing = mapa.get(k);
      if (existing) {
        existing.saved = ef;
      } else {
        mapa.set(k, {
          key: k,
          ges: ef.ges,
          setorNome: ef.setorNome,
          setorId: ef.setorId ?? null,
          nRespostas: 0,
          saved: ef,
        });
      }
    }
    return [...mapa.values()];
  }, [gesOpcoes, efetivos]);

  const eficaciaConjuntoPreview = useMemo(
    () =>
      controlesAvaliados.length > 0 ? avaliarEficaciaConjuntoControles(controlesAvaliados) : null,
    [controlesAvaliados],
  );
  const riscoPreview = useMemo(() => classificarRisco(prob, sev), [prob, sev]);
  const riscoCompletoPreview = useMemo(
    () =>
      classificarRiscoCompleto({
        probSemControles: probSemControles ? (Number(probSemControles) as Nivel) : null,
        probAtual: prob,
        sev,
        probResidual: probResidual ? (Number(probResidual) as Nivel) : null,
        permiteReducaoPorControles: eficaciaConjuntoPreview?.permiteReducaoProbabilidade,
      }),
    [probSemControles, prob, sev, probResidual, eficaciaConjuntoPreview],
  );

  const aplicarCatalogo = (perigoNome: string) => {
    setPerigoCatalogo(perigoNome);
    const encontrado = MTE_MAPA.find((f) => f.perigo === perigoNome);
    if (encontrado) {
      setAgente(encontrado.agente);
      setConsequencia(encontrado.consequencia);
    }
  };

  const limparFormulario = () => {
    setEditingId(null);
    setAtividade("");
    setFonteIdentificacao(FONTES_IDENTIFICACAO[0]);
    setOrigemPerigo("catalogo_mte");
    const padrao = MTE_MAPA[5] ?? MTE_MAPA[0];
    setPerigoCatalogo(padrao.perigo);
    setPerigoCustom("");
    setAgente(padrao.agente);
    setConsequencia(padrao.consequencia);
    setEvidencias(["Observação das atividades"]);
    setEvidenciaDetalhe("");
    setControlesExistentes("");
    setControlesAvaliados([]);
    setProbSemControles("");
    setProb(2);
    setSev(3);
    setProbResidual("");
    setJustificativa("");
    setMedidasTexto("");
    setResponsavelNome(responsavelPadrao);
    setDataAvaliacao(hojeIso());
  };

  const iniciarEdicaoAvaliacao = (av: RegistroAvaliacaoOcupacional) => {
    setEditingId(av.id);
    setGesSel(av.ges);
    setSetorManual(av.setorNome ?? "");
    setAtividade(av.atividade ?? "");
    setFonteIdentificacao(av.fonteIdentificacao ?? FONTES_IDENTIFICACAO[0]);
    setOrigemPerigo(av.origemPerigo);
    if (av.origemPerigo === "catalogo_mte") {
      setPerigoCatalogo(av.perigo);
    } else {
      setPerigoCustom(av.perigo);
    }
    setAgente(av.agente);
    setConsequencia(av.consequencia);
    setEvidencias(av.evidencias.length > 0 ? av.evidencias : ["Observação das atividades"]);
    setEvidenciaDetalhe(av.evidenciaDetalhe ?? "");
    setControlesExistentes(av.controlesExistentes);
    setControlesAvaliados(av.controlesAvaliados ?? []);
    setProbSemControles(av.probSemControles ? String(av.probSemControles) : "");
    setProb(av.prob);
    setSev(av.sev);
    setProbResidual(av.probResidual ? String(av.probResidual) : "");
    setJustificativa(av.justificativa);
    setMedidasTexto((av.medidasRecomendadas ?? []).join("\n"));
    setResponsavelNome(av.responsavelNome);
    setDataAvaliacao(av.dataAvaliacao);
  };

  const toggleEvidencia = (fonte: string, checked: boolean) => {
    setEvidencias((prev) => {
      if (checked) return prev.includes(fonte) ? prev : [...prev, fonte];
      return prev.filter((item) => item !== fonte);
    });
  };

  const handleSalvarEfetivo = async (item: (typeof listaEfetivoConsolidada)[number]) => {
    if (!empresaId) return;
    const rawNum = efetivoInputs[item.key] ?? "";
    const parsed = Number.parseInt(rawNum, 10);
    if (!Number.isInteger(parsed) || parsed < 1) {
      toast.error("Informe um número inteiro positivo de trabalhadores no GES.");
      return;
    }
    setSalvandoEfetivoKey(item.key);
    try {
      await salvarEfetivoGes({
        data: {
          id: item.saved?.id,
          empresaId,
          setorId: item.setorId ?? null,
          ges: item.ges,
          setorNome: item.setorNome,
          numTrabalhadores: parsed,
          observacao: efetivoObsInputs[item.key] ?? "",
        },
      });
      toast.success(`Efetivo de ${item.ges} salvo (${parsed} trabalhadores).`);
      await carregarRegistros();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao salvar efetivo do GES.");
    } finally {
      setSalvandoEfetivoKey(null);
    }
  };

  const handleSalvarAvaliacao = async () => {
    if (!empresaId) return;
    const gesFinal = (gesSel || setorManual).trim();
    const perigoFinal =
      origemPerigo === "catalogo_mte" ? perigoCatalogo.trim() : perigoCustom.trim();
    const dimIdFinal =
      origemPerigo === "catalogo_mte" ? dimIdParaPerigoMte(perigoFinal) : null;
    const medidasArr = medidasTexto
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);

    setSalvandoAv(true);
    try {
      await salvarAvaliacaoOcupacional({
        data: {
          id: editingId ?? undefined,
          empresaId,
          campanhaId: campanhaId ?? null,
          ges: gesFinal,
          setorNome: setorManual.trim() || null,
          atividade: atividade.trim() || undefined,
          fonteIdentificacao,
          origemPerigo,
          dimId: dimIdFinal,
          perigo: perigoFinal,
          agente,
          consequencia,
          prob,
          sev,
          probSemControles: probSemControles ? Number(probSemControles) : null,
          probResidual: probResidual ? Number(probResidual) : null,
          evidencias,
          evidenciaDetalhe: evidenciaDetalhe.trim() || undefined,
          controlesExistentes:
            controlesExistentes.trim() ||
            (eficaciaConjuntoPreview ? eficaciaConjuntoPreview.resumoTexto : ""),
          controlesAvaliados: controlesAvaliados.length > 0 ? controlesAvaliados : undefined,
          justificativa,
          medidasRecomendadas: medidasArr,
          responsavelNome,
          dataAvaliacao,
        },
      });
      toast.success(
        editingId
          ? "Avaliação ocupacional atualizada com sucesso."
          : "Avaliação ocupacional registrada e pronta para o AEP PDF.",
      );
      limparFormulario();
      await carregarRegistros();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao salvar avaliação ocupacional.");
    } finally {
      setSalvandoAv(false);
    }
  };

  const handleExcluirAvaliacao = async (id: string) => {
    if (!empresaId) return;
    setExcluindoId(id);
    try {
      await excluirAvaliacaoOcupacional({ data: { id, empresaId } });
      if (editingId === id) limparFormulario();
      toast.success("Avaliação ocupacional removida.");
      await carregarRegistros();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao remover avaliação.");
    } finally {
      setExcluindoId(null);
    }
  };

  if (!empresaId) {
    return (
      <Card>
        <CardContent className="pt-6 text-sm text-muted-foreground">
          Selecione uma empresa específica nos filtros acima para registrar o efetivo por GES,
          evidências de campo e avaliações ocupacionais P×S.
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {armazenamento === "compatibilidade_control_measures" && (
        <Card className="border-amber-500/40 bg-amber-500/5">
          <CardContent className="pt-4 pb-4 flex items-start gap-2.5 text-xs text-muted-foreground">
            <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <strong className="text-foreground">Persistência segura ativa em modo compatível:</strong>{" "}
              os registros são gravados no servidor via Server Function autenticada e integrados
              automaticamente ao PDF AEP enquanto a migration das tabelas dedicadas aguarda
              aplicação em produção.
            </div>
          </CardContent>
        </Card>
      )}

      {/* BLOCO 1: Número real de trabalhadores por GES */}
      <Card>
        <CardContent className="pt-6 space-y-4">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold flex items-center gap-2">
                <Users className="h-4 w-4 text-primary" />
                Efetivo Real por GES — {empresaNome}
              </h2>
              <p className="text-xs text-muted-foreground">
                Diferencia trabalhadores cadastrados das respostas válidas para cálculo da
                participação e sinalização de grupos com 1–2 trabalhadores (NR-01 / Pergunta 11).
              </p>
            </div>
            {carregando && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
          </div>

          {listaEfetivoConsolidada.length === 0 ? (
            <p className="text-sm text-muted-foreground py-4">
              Nenhum GES/setor localizado para esta empresa. Cadastre setores e códigos de GES em{" "}
              <strong>Admin → Setores / GES</strong>.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>GES / Setor</TableHead>
                    <TableHead className="text-center">Resp. válidas</TableHead>
                    <TableHead className="w-[150px]">Trab. cadastrados</TableHead>
                    <TableHead className="text-center">Participação</TableHead>
                    <TableHead>Observação do efetivo (opcional)</TableHead>
                    <TableHead className="text-right">Ação</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {listaEfetivoConsolidada.map((item) => {
                    const numVal = Number.parseInt(efetivoInputs[item.key] ?? "", 10);
                    const trabValido = Number.isInteger(numVal) && numVal > 0 ? numVal : null;
                    const partPct = calcularParticipacaoPct(trabValido, item.nRespostas);
                    const isMicro = gesMicroEfetivo(trabValido, item.nRespostas);
                    const baixaPart = partPct !== null && partPct < 50;
                    return (
                      <TableRow key={item.key}>
                        <TableCell>
                          <div className="font-medium text-sm">{item.ges}</div>
                          <div className="text-xs text-muted-foreground">{item.setorNome}</div>
                        </TableCell>
                        <TableCell className="text-center tabular-nums">
                          <span>{item.nRespostas}</span>
                          {item.nRespostas > 0 && item.nRespostas < 3 && (
                            <Badge variant="outline" className="ml-1.5 text-[10px]">
                              Sigilo &lt;3
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell>
                          <Input
                            type="number"
                            min={1}
                            max={100000}
                            disabled={!podeEditar}
                            value={efetivoInputs[item.key] ?? ""}
                            onChange={(e) =>
                              setEfetivoInputs((prev) => ({
                                ...prev,
                                [item.key]: e.target.value,
                              }))
                            }
                            placeholder="Qtd. real"
                            className="h-8 text-xs"
                          />
                        </TableCell>
                        <TableCell className="text-center">
                          {partPct === null ? (
                            <span className="text-xs text-muted-foreground">Pendente</span>
                          ) : (
                            <div className="flex flex-col items-center gap-0.5">
                              <span className="text-xs font-medium tabular-nums">{partPct}%</span>
                              {baixaPart && (
                                <Badge variant="secondary" className="text-[10px]">
                                  &lt;50% (indic. interno)
                                </Badge>
                              )}
                              {isMicro && (
                                <Badge variant="outline" className="text-[10px]">
                                  1–2 trab. (campo)
                                </Badge>
                              )}
                            </div>
                          )}
                        </TableCell>
                        <TableCell>
                          <Input
                            disabled={!podeEditar}
                            value={efetivoObsInputs[item.key] ?? ""}
                            onChange={(e) =>
                              setEfetivoObsInputs((prev) => ({
                                ...prev,
                                [item.key]: e.target.value,
                              }))
                            }
                            placeholder="Turnos, folha ou observação..."
                            className="h-8 text-xs"
                          />
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={!podeEditar || salvandoEfetivoKey === item.key}
                            onClick={() => handleSalvarEfetivo(item)}
                          >
                            {salvandoEfetivoKey === item.key ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <>
                                <Save className="h-3.5 w-3.5 mr-1" /> Salvar
                              </>
                            )}
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* BLOCO 2: Formulário de Avaliação Ocupacional & Evidências de Campo */}
      <Card>
        <CardContent className="pt-6 space-y-5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold flex items-center gap-2">
                <ClipboardCheck className="h-4 w-4 text-primary" />
                {editingId
                  ? "Editar Avaliação Ocupacional e Evidências de Campo"
                  : "Registrar Avaliação Ocupacional (P×S) e Evidências de Campo"}
              </h2>
              <p className="text-xs text-muted-foreground">
                Permite classificar riscos fundamentados para GES com 0, 1–2 ou ≥3 respostas e
                incluir perigos identificados exclusivamente em campo.
              </p>
            </div>
            {editingId && (
              <Button size="sm" variant="ghost" onClick={limparFormulario}>
                Cancelar edição
              </Button>
            )}
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-1.5">
              <Label>GES avaliado</Label>
              {gesOpcoes.length > 0 ? (
                <Select
                  value={gesSel}
                  onValueChange={(v) => {
                    setGesSel(v);
                    const found = gesOpcoes.find((o) => o.ges === v);
                    if (found) setSetorManual(found.setorNome);
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Selecione o GES" />
                  </SelectTrigger>
                  <SelectContent>
                    {gesOpcoes.map((o) => (
                      <SelectItem key={`${o.ges}|${o.setorNome}`} value={o.ges}>
                        {o.ges} — {o.setorNome} ({o.nRespostas} resp.)
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Input
                  value={gesSel}
                  onChange={(e) => setGesSel(e.target.value)}
                  placeholder="Ex.: GES 01"
                />
              )}
            </div>

            <div className="space-y-1.5">
              <Label>Setor / Atividade vinculada</Label>
              <Input
                value={setorManual}
                onChange={(e) => setSetorManual(e.target.value)}
                placeholder="Ex.: Administrativo / Costura"
              />
            </div>

            <div className="space-y-1.5">
              <Label>Origem do perigo</Label>
              <Select
                value={origemPerigo}
                onValueChange={(v) => setOrigemPerigo(v as OrigemPerigoCampo)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="catalogo_mte">Catálogo Guia MTE (13 fatores)</SelectItem>
                  <SelectItem value="campo_exclusivo">
                    Perigo identificado exclusivamente em campo
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {origemPerigo === "catalogo_mte" ? (
              <div className="space-y-1.5">
                <Label>Perigo ocupacional (Guia MTE)</Label>
                <Select value={perigoCatalogo} onValueChange={aplicarCatalogo}>
                  <SelectTrigger>
                    <SelectValue placeholder="Selecione o perigo do Guia MTE" />
                  </SelectTrigger>
                  <SelectContent>
                    {MTE_MAPA.map((f) => (
                      <SelectItem key={f.perigo} value={f.perigo}>
                        {f.perigo} ({f.dominio})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : (
              <div className="space-y-1.5">
                <Label>Perigo identificado em campo</Label>
                <Input
                  value={perigoCustom}
                  onChange={(e) => setPerigoCustom(e.target.value)}
                  placeholder="Ex.: Pressão temporal e metas incompatíveis em pico de produção"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <Label>Possíveis danos / consequências à saúde</Label>
              <Input
                value={consequencia}
                onChange={(e) => setConsequencia(e.target.value)}
                placeholder="Ex.: Transtorno mental; fadiga crônica; DORT"
              />
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Atividade real executada no GES (opcional)</Label>
              <Input
                value={atividade}
                onChange={(e) => setAtividade(e.target.value)}
                placeholder="Ex.: Operação contínua em máquina reta por lote"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Fonte principal de identificação do perigo</Label>
              <Select value={fonteIdentificacao} onValueChange={setFonteIdentificacao}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {FONTES_IDENTIFICACAO.map((fi) => (
                    <SelectItem key={fi} value={fi}>
                      {fi}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>Situação / exigência real observada em campo</Label>
            <Textarea
              rows={2}
              value={agente}
              onChange={(e) => setAgente(e.target.value)}
              placeholder="Descreva condições reais de trabalho, ritmo, organização, autonomia ou exigências constatadas..."
            />
          </div>

          {/* Fontes de evidência */}
          <div className="space-y-2.5">
            <Label>Fontes de evidência utilizadas (selecione ao menos uma)</Label>
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3 rounded-lg border p-3 bg-muted/20">
              {FONTES_EVIDENCIA_CAMPO.map((fonte) => {
                const checked = evidencias.includes(fonte);
                return (
                  <label
                    key={fonte}
                    className="flex items-center gap-2 text-xs cursor-pointer select-none"
                  >
                    <Checkbox
                      checked={checked}
                      onCheckedChange={(v) => toggleEvidencia(fonte, v === true)}
                    />
                    <span>{fonte}</span>
                  </label>
                );
              })}
            </div>
            <Input
              value={evidenciaDetalhe}
              onChange={(e) => setEvidenciaDetalhe(e.target.value)}
              placeholder="Detalhe adicional da evidência (ex.: visita técnica de 2h, entrevista com 3 trabalhadores...)"
            />
          </div>

          <div className="space-y-3 rounded-lg border p-3.5 bg-muted/15">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <Label>Avaliação dos Controles Existentes e Eficácia (Parte 6)</Label>
                <p className="text-[11px] text-muted-foreground">
                  Documento isolado ou medida planejada não reduz P nem comprova eficácia sem
                  evidência real de aplicação e abrangência.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  setControlesAvaliados((prev) => [
                    ...prev,
                    novoControleVazio(gesSel || setorManual, responsavelNome),
                  ])
                }
              >
                <Plus className="h-3.5 w-3.5 mr-1" /> Adicionar controle verificado
              </Button>
            </div>

            {controlesAvaliados.map((ctrl, idx) => (
              <div key={ctrl.id} className="rounded-md border bg-background p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">Controle #{idx + 1}</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 text-xs text-destructive"
                    onClick={() =>
                      setControlesAvaliados((prev) => prev.filter((item) => item.id !== ctrl.id))
                    }
                  >
                    Remover
                  </Button>
                </div>
                <div className="grid gap-2.5 md:grid-cols-3">
                  <Input
                    value={ctrl.nome}
                    onChange={(e) =>
                      setControlesAvaliados((prev) =>
                        prev.map((c) => (c.id === ctrl.id ? { ...c, nome: e.target.value } : c)),
                      )
                    }
                    placeholder="Nome da medida / controle"
                    className="h-8 text-xs"
                  />
                  <Select
                    value={ctrl.resultadoVerificacao}
                    onValueChange={(v) =>
                      setControlesAvaliados((prev) =>
                        prev.map((c) =>
                          c.id === ctrl.id
                            ? { ...c, resultadoVerificacao: v as EstadoControleExistente }
                            : c,
                        ),
                      )
                    }
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {ESTADOS_CONTROLE_EXISTENTE.map((est) => (
                        <SelectItem key={est} value={est}>
                          {est}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Select
                    value={ctrl.eficacia}
                    onValueChange={(v) =>
                      setControlesAvaliados((prev) =>
                        prev.map((c) =>
                          c.id === ctrl.id ? { ...c, eficacia: v as NivelEficaciaControle } : c,
                        ),
                      )
                    }
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="eficaz">Eficaz (comprovada)</SelectItem>
                      <SelectItem value="parcial">Parcialmente eficaz</SelectItem>
                      <SelectItem value="ineficaz">Ineficaz / falhas</SelectItem>
                      <SelectItem value="nao_comprovada">Não comprovada</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-2.5 md:grid-cols-3">
                  <Input
                    value={ctrl.responsavel}
                    onChange={(e) =>
                      setControlesAvaliados((prev) =>
                        prev.map((c) =>
                          c.id === ctrl.id ? { ...c, responsavel: e.target.value } : c,
                        ),
                      )
                    }
                    placeholder="Responsável"
                    className="h-8 text-xs"
                  />
                  <Input
                    value={ctrl.abrangencia}
                    onChange={(e) =>
                      setControlesAvaliados((prev) =>
                        prev.map((c) =>
                          c.id === ctrl.id ? { ...c, abrangencia: e.target.value } : c,
                        ),
                      )
                    }
                    placeholder="Abrangência (ex.: 100% do GES)"
                    className="h-8 text-xs"
                  />
                  <Input
                    value={ctrl.frequenciaAplicacao}
                    onChange={(e) =>
                      setControlesAvaliados((prev) =>
                        prev.map((c) =>
                          c.id === ctrl.id ? { ...c, frequenciaAplicacao: e.target.value } : c,
                        ),
                      )
                    }
                    placeholder="Frequência de aplicação"
                    className="h-8 text-xs"
                  />
                </div>
                <Input
                  value={ctrl.descricao}
                  onChange={(e) =>
                    setControlesAvaliados((prev) =>
                      prev.map((c) => (c.id === ctrl.id ? { ...c, descricao: e.target.value } : c)),
                    )
                  }
                  placeholder="Descrição operacional do controle existente..."
                  className="h-8 text-xs"
                />
                <div className="flex flex-wrap gap-2">
                  {TIPOS_EVIDENCIA_CONTROLE.slice(0, 6).map((tipoEv) => {
                    const marked = ctrl.evidencias.includes(tipoEv);
                    return (
                      <label key={tipoEv} className="flex items-center gap-1.5 text-[11px]">
                        <Checkbox
                          checked={marked}
                          onCheckedChange={(chk) =>
                            setControlesAvaliados((prev) =>
                              prev.map((c) =>
                                c.id === ctrl.id
                                  ? {
                                      ...c,
                                      evidencias:
                                        chk === true
                                          ? [...new Set([...c.evidencias, tipoEv])]
                                          : c.evidencias.filter((x) => x !== tipoEv),
                                    }
                                  : c,
                              ),
                            )
                          }
                        />
                        <span>{tipoEv}</span>
                      </label>
                    );
                  })}
                </div>
                <Input
                  value={ctrl.justificativaTecnica}
                  onChange={(e) =>
                    setControlesAvaliados((prev) =>
                      prev.map((c) =>
                        c.id === ctrl.id ? { ...c, justificativaTecnica: e.target.value } : c,
                      ),
                    )
                  }
                  placeholder="Justificativa técnica da verificação do controle (mín. 10 caracteres)..."
                  className="h-8 text-xs"
                />
              </div>
            ))}
            {eficaciaConjuntoPreview && (
              <p className="text-xs text-muted-foreground">
                <strong>Síntese da eficácia:</strong> {eficaciaConjuntoPreview.resumoTexto}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label>Resumo dos controles existentes verificados em campo</Label>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 text-xs"
                onClick={() =>
                  setControlesExistentes(
                    "Controles preventivos psicossociais inexistentes ou insuficientes na verificação em campo.",
                  )
                }
              >
                Preencher ausência de controles
              </Button>
            </div>
            <Textarea
              rows={2}
              value={controlesExistentes}
              onChange={(e) => setControlesExistentes(e.target.value)}
              placeholder="Descreva medidas já implantadas e se mostraram eficazes ou insuficientes..."
            />
          </div>

          {/* Matriz P x S (Sem Controles / Atual / Residual) */}
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4 items-end">
            <div className="space-y-1.5">
              <Label>P sem controles (inerente — opc.)</Label>
              <Select
                value={probSemControles || "__none__"}
                onValueChange={(v) => setProbSemControles(v === "__none__" ? "" : v)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">Não informado</SelectItem>
                  {PROB_OPCOES.map((o) => (
                    <SelectItem key={o.valor} value={String(o.valor)}>
                      P{o.valor}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>Probabilidade atual (P)</Label>
              <Select value={String(prob)} onValueChange={(v) => setProb(Number(v) as 1 | 2 | 3 | 4 | 5)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PROB_OPCOES.map((o) => (
                    <SelectItem key={o.valor} value={String(o.valor)}>
                      {o.rotulo}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>Severidade ocupacional (S)</Label>
              <Select value={String(sev)} onValueChange={(v) => setSev(Number(v) as 1 | 2 | 3 | 4 | 5)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SEV_OPCOES.map((o) => (
                    <SelectItem key={o.valor} value={String(o.valor)}>
                      {o.rotulo}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>P residual projetado (opc.)</Label>
              <Select
                value={probResidual || "__none__"}
                onValueChange={(v) => setProbResidual(v === "__none__" ? "" : v)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">Não projetado</SelectItem>
                  {PROB_OPCOES.map((o) => (
                    <SelectItem key={o.valor} value={String(o.valor)}>
                      P{o.valor}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="rounded-lg border p-3 bg-muted/30 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="text-[11px] uppercase tracking-wider text-muted-foreground">
                Classificação Ocupacional P×S (Critério Interno)
              </div>
              <div className="text-sm font-bold">
                Risco atual: P{prob} × S{sev} = {riscoPreview.valor} ({riscoPreview.nivel5})
              </div>
              {riscoCompletoPreview.riscoSemControles && (
                <div className="text-xs text-muted-foreground">
                  Sem controles: {riscoCompletoPreview.riscoSemControles.nivel} (
                  {riscoCompletoPreview.riscoSemControles.label})
                </div>
              )}
              {riscoCompletoPreview.riscoResidual && (
                <div className="text-xs text-muted-foreground">
                  Residual projetado: {riscoCompletoPreview.riscoResidual.nivel} (
                  {riscoCompletoPreview.riscoResidual.label})
                </div>
              )}
              {riscoCompletoPreview.inconsistencias.map((inc) => (
                <p key={inc} className="text-xs text-destructive font-medium">
                  {inc}
                </p>
              ))}
            </div>
            <Badge variant="outline">{riscoPreview.nivel}</Badge>
          </div>

          <div className="space-y-1.5">
            <Label>Justificativa técnica fundamentada (mínimo 10 caracteres)</Label>
            <Textarea
              rows={2}
              value={justificativa}
              onChange={(e) => setJustificativa(e.target.value)}
              placeholder="Fundamente a definição de P e S considerando exigências da tarefa, duração, intensidade e eficácia dos controles..."
            />
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-1.5 md:col-span-1">
              <Label>Responsável pela avaliação</Label>
              <Input
                value={responsavelNome}
                onChange={(e) => setResponsavelNome(e.target.value)}
                placeholder="Nome / registro profissional"
              />
            </div>

            <div className="space-y-1.5 md:col-span-1">
              <Label>Data da avaliação</Label>
              <Input
                type="date"
                value={dataAvaliacao}
                onChange={(e) => setDataAvaliacao(e.target.value)}
              />
            </div>

            <div className="space-y-1.5 md:col-span-1">
              <Label>Medidas recomendadas (1 por linha, opcional)</Label>
              <Textarea
                rows={2}
                value={medidasTexto}
                onChange={(e) => setMedidasTexto(e.target.value)}
                placeholder="Ex.: Redefinir metas e pausas do setor"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            {editingId && (
              <Button type="button" variant="outline" onClick={limparFormulario}>
                Cancelar
              </Button>
            )}
            <Button type="button" disabled={!podeEditar || salvandoAv} onClick={handleSalvarAvaliacao}>
              {salvandoAv ? (
                <>
                  <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> Salvando...
                </>
              ) : editingId ? (
                <>
                  <CheckCircle2 className="h-4 w-4 mr-1.5" /> Atualizar Avaliação Ocupacional
                </>
              ) : (
                <>
                  <Plus className="h-4 w-4 mr-1.5" /> Salvar Avaliação Ocupacional
                </>
              )}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* BLOCO 3: Avaliações Persistidas */}
      <Card>
        <CardContent className="pt-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-primary" />
              Avaliações Ocupacionais Registradas ({avaliacoes.length})
            </h2>
          </div>

          {avaliacoes.length === 0 ? (
            <p className="text-sm text-muted-foreground py-4 text-center">
              Nenhuma avaliação ocupacional confirmada em campo para esta empresa. Sem evidências
              registradas, o PDF manterá P×S como pendente de verificação em campo.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>GES / Setor</TableHead>
                    <TableHead>Perigo & Origem</TableHead>
                    <TableHead>Evidências & Controles</TableHead>
                    <TableHead className="text-center">P × S</TableHead>
                    <TableHead>Responsável / Data</TableHead>
                    <TableHead className="text-right">Ações</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {avaliacoes.map((av) => {
                    const r = classificarRisco(av.prob, av.sev);
                    return (
                      <TableRow key={av.id}>
                        <TableCell className="align-top">
                          <div className="font-medium text-sm">{av.ges}</div>
                          {av.setorNome && (
                            <div className="text-xs text-muted-foreground">{av.setorNome}</div>
                          )}
                        </TableCell>
                        <TableCell className="align-top max-w-[240px]">
                          <div className="text-sm font-medium">{av.perigo}</div>
                          <Badge variant="outline" className="mt-1 text-[10px]">
                            {av.origemPerigo === "campo_exclusivo"
                              ? "Exclusivo em campo"
                              : "Catálogo Guia MTE"}
                          </Badge>
                          <div className="text-xs text-muted-foreground mt-1 line-clamp-2">
                            {av.agente}
                          </div>
                        </TableCell>
                        <TableCell className="align-top max-w-[260px]">
                          <div className="flex flex-wrap gap-1">
                            {av.evidencias.map((ev) => (
                              <Badge key={ev} variant="secondary" className="text-[10px]">
                                {ev}
                              </Badge>
                            ))}
                          </div>
                          <div className="text-xs text-muted-foreground mt-1 line-clamp-2">
                            Controles: {av.controlesExistentes}
                          </div>
                        </TableCell>
                        <TableCell className="text-center align-top whitespace-nowrap">
                          <Badge variant="outline" className="font-semibold">
                            P{av.prob} × S{av.sev} = {r.valor} ({r.nivel5})
                          </Badge>
                        </TableCell>
                        <TableCell className="align-top text-xs whitespace-nowrap">
                          <div className="font-medium">{av.responsavelNome}</div>
                          <div className="text-muted-foreground">
                            {formatarDataCampoBr(av.dataAvaliacao)}
                          </div>
                        </TableCell>
                        <TableCell className="text-right align-top whitespace-nowrap">
                          <div className="flex justify-end gap-1">
                            <Button
                              size="icon"
                              variant="ghost"
                              disabled={!podeEditar}
                              onClick={() => iniciarEdicaoAvaliacao(av)}
                              title="Editar avaliação"
                            >
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              disabled={!podeEditar || excluindoId === av.id}
                              onClick={() => handleExcluirAvaliacao(av.id)}
                              title="Excluir avaliação"
                            >
                              {excluindoId === av.id ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <Trash2 className="h-4 w-4 text-destructive" />
                              )}
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
