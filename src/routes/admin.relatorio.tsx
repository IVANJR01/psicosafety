import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import {
  Download,
  AlertTriangle,
  ClipboardList,
  FileText,
  ShieldCheck,
  Copy,
  ListTodo,
  BarChart3,
  FileBarChart2,
  GitCompare,
  ClipboardCheck,
  Loader2 as Spinner,
} from "lucide-react";
import { gerarPgrPdf, gerarPgrPdfGerencial } from "@/lib/pgr-pdf";
import { type Resposta } from "@/lib/storage";
import { usePainelAdminDados } from "@/lib/use-painel-admin";
import {
  listCampaignSectors,
  aplicarVigenciaReavaliacao,
  type CampanhaComEmpresa,
} from "@/lib/campanhas";
import {
  DIMENSIONS,
  FONTES_EXPOSICAO_OFENSIVOS,
  apurarColetivoCopsoqIIBrPorGes,
  dimensionRiskScoreOuNulo,
  ehVersaoCopsoqIIBr,
  type Dimension,
} from "@/lib/copsoq";
import {
  AvisoVersaoQuestionario,
  useEstruturasDasVersoes,
  useRespostasPorVersao,
} from "@/components/VersaoQuestionario";
import {
  exigirVersaoUnica,
  mensagemRecorteDaVersao,
  recorteDaVersao,
} from "@/lib/versoes-respostas";
import { NOTA_MEDIDAS_COLETIVAS, medidasDoDominio, severidadeFromScore } from "@/lib/recomendacoes";
import { mteParaDim } from "@/lib/exports/aep-data";
import { SugestoesPlanoAcaoPanel } from "@/components/admin/SugestoesPlanoAcaoPanel";
import {
  carregarMedidasStore,
  criarEstadoInicialMedidas,
  salvarMedidasStore,
  type MedidasPreventivasState,
} from "@/lib/medidas-preventivas-store";
import { toast } from "sonner";
import {
  AVALIACAO_PENDENTE,
  NOTA_TRIAGEM_PRELIMINAR,
  criticidadeFromScorePct,
  dominioDescritivo,
  rotuloSemClassificacao,
  celulasApuracao,
  linhaApuracao,
  type ApuLinha,
  type LinhaSetor,
  type Nivel,
} from "@/lib/risco-matriz";
import {
  AVISO_CONFIDENCIALIDADE_APURACAO_GES,
  calcularIndicadoresParticipacaoGes,
  rotuloTriagemQuestionario,
} from "@/lib/apuracao-ges";
import {
  extrairFatoresProtetivos,
  RESSALVA_FATOR_PROTETIVO,
} from "@/lib/fatores-protetivos";
import {
  buildAepDataset,
  gesAvaliacaoQualitativa,
  lookupGes,
  formatSetorLabel,
  formatGes,
  validarSetorGes,
  mteParaDimensao,
  MSG_RELATORIO_GES_BLOQUEADO,
  type GesMap,
} from "@/lib/exports/aep-data";
import { dimRef } from "@/lib/empresa-stats";
import { carregarGesCadastradosDoModuloSetores } from "@/lib/exports/aep-ges-client";
type GesCadastroItem = Awaited<ReturnType<typeof carregarGesCadastradosDoModuloSetores>>["rows"][number];
import { gerarRelatorioAEPpdf } from "@/lib/exports/aep-pdf";
import { AEPErrorDialog, type AEPErrorInfo } from "@/components/admin/AEPErrorDialog";
import {
  AvaliacaoOcupacionalPanel,
  type GesOpcaoCampo,
} from "@/components/admin/AvaliacaoOcupacionalPanel";
import { CorrigirFuncoesDialog } from "@/components/admin/CorrigirFuncoesDialog";
import { CorrigirSetorDialog } from "@/components/admin/CorrigirSetorDialog";
import {
  getRegistrosCampoEmpresa,
  type RegistrosCampoEmpresaResult,
} from "@/lib/avaliacao-ocupacional.functions";
import { converterRegistrosCampoParaDataset } from "@/lib/avaliacao-ocupacional-server";
import { Loader2 } from "lucide-react";

export const Route = createFileRoute("/admin/relatorio")({
  head: () => ({ meta: [{ title: "Relatório" }, { name: "robots", content: "noindex" }] }),
  component: Relatorio,
});

const ALL = "__all__";

function normalizarEscopo(value: string | null | undefined) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
}

function normalizarGes(value: string | null | undefined) {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  return formatGes(raw).replace(/\s+/g, " ").trim().toUpperCase();
}

function formatDateBR(value?: string | null) {
  if (!value) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  return date.toLocaleDateString("pt-BR");
}

function montarRecorteReavaliacao(
  respostas: Resposta[],
  campanha: CampanhaComEmpresa,
  gesMapAtual: GesMap,
) {
  const escopo = campanha.setores_escopo ?? [];
  const escopoNomes = new Set(escopo.map((s) => normalizarEscopo(s.nome)).filter(Boolean));
  const escopoGes = new Set(escopo.map((s) => normalizarGes(s.ges)).filter(Boolean));
  const inicioMs = new Date(campanha.inicio).getTime();
  const temInicioValido = Number.isFinite(inicioMs);
  const ignoradas = {
    empresaDiferente: 0,
    campanhaDiferente: 0,
    anterioresAoInicio: 0,
    setorForaEscopo: 0,
    incompletas: 0,
  };

  const setorPermitido = (r: Pick<Resposta, "codigoEmpresa" | "setor">) => {
    const setor = normalizarEscopo(r.setor);
    const gesResposta = normalizarGes(lookupGes(r.codigoEmpresa, r.setor ?? "", gesMapAtual));
    if (escopoNomes.size > 0) return !!setor && escopoNomes.has(setor);
    return !!gesResposta && escopoGes.has(gesResposta);
  };

  const validas: Resposta[] = [];
  respostas.forEach((r) => {
    const mesmaEmpresa = r.empresaId
      ? r.empresaId === campanha.empresa_id
      : r.codigoEmpresa === campanha.empresa_codigo;
    if (!mesmaEmpresa) {
      ignoradas.empresaDiferente += 1;
      return;
    }
    if (r.campanhaId !== campanha.id) {
      ignoradas.campanhaDiferente += 1;
      return;
    }
    const criadoMs = new Date(r.criadoEm).getTime();
    if (temInicioValido && Number.isFinite(criadoMs) && criadoMs < inicioMs) {
      ignoradas.anterioresAoInicio += 1;
      return;
    }
    if (
      !r.codigoEmpresa?.trim() ||
      !r.nomeEmpresa?.trim() ||
      !r.setor?.trim() ||
      !r.cargo?.trim()
    ) {
      ignoradas.incompletas += 1;
      return;
    }
    if (!setorPermitido(r)) {
      ignoradas.setorForaEscopo += 1;
      return;
    }
    validas.push(r);
  });

  return {
    escopo,
    escopoNomes,
    escopoGes,
    ignoradas,
    validas,
    setorPermitido,
    setoresPermitidosLog: escopo.map((s) => formatSetorLabel(s.nome, s.ges)),
  };
}

function datasetDentroDoEscopoReavaliacao(
  datasetSetores: Array<{ setor: string; ges: string | null; label: string }>,
  recorte: ReturnType<typeof montarRecorteReavaliacao>,
) {
  return datasetSetores.filter((s) => {
    const gesOk = s.ges ? recorte.escopoGes.has(normalizarGes(s.ges)) : false;
    const setorOk = recorte.escopoNomes.has(normalizarEscopo(s.setor));
    return !(gesOk || setorOk);
  });
}

function Relatorio() {
  const { dados, carregando, erro: erroPainel, recarregar: recarregarPainel } = usePainelAdminDados();
  const respostas = dados?.respostas ?? [];
  const empresas = dados?.empresas ?? [];
  const campanhas = dados?.campanhas ?? [];
  const resumos = dados?.resumos ?? [];
  const modoAgregado = dados?.modo === "agregado_gerencial";
  const podeVerQualitativoSst = dados?.podeVerQualitativoSst ?? false;

  const [gesMap, setGesMap] = useState<GesMap>({});
  const [gesCadastradosRows, setGesCadastradosRows] = useState<GesCadastroItem[]>([]);
  const [campoRegistros, setCampoRegistros] = useState<RegistrosCampoEmpresaResult | null>(null);
  const campoAvaliacoesCount = campoRegistros?.avaliacoes.length ?? 0;
  const [empresaSel, setEmpresaSel] = useState<string>(ALL);
  const [setorSel, setSetorSel] = useState<string>(ALL);
  const [campanhaSel, setCampanhaSel] = useState<string>(ALL);
  const [gerandoPdf, setGerandoPdf] = useState(false);
  const [erroInfo, setErroInfo] = useState<AEPErrorInfo | null>(null);
  const [erroOpen, setErroOpen] = useState(false);
  const [pendentesFuncao, setPendentesFuncao] = useState<Resposta[]>([]);
  const [corrigirOpen, setCorrigirOpen] = useState(false);
  const [pendentesSetor, setPendentesSetor] = useState<Resposta[]>([]);
  const [corrigirSetorOpen, setCorrigirSetorOpen] = useState(false);
  const [medidasStore, setMedidasStore] = useState<MedidasPreventivasState>(criarEstadoInicialMedidas);

  const empresaSelecionadaObj =
    empresaSel !== ALL ? empresas.find((e) => e.codigo === empresaSel) ?? null : null;
  const empresaStoreKey = empresaSelecionadaObj?.codigo || empresaSel || ALL;

  useEffect(() => {
    setMedidasStore(carregarMedidasStore(empresaStoreKey));
  }, [empresaStoreKey]);

  const handleChangeMedidasStore = (next: MedidasPreventivasState) => {
    setMedidasStore(next);
    salvarMedidasStore(empresaStoreKey, next);
  };

  useEffect(() => {
    if (!dados) return;
    if (dados.modo === "tecnico" && dados.empresas.length > 0) {
      carregarGesCadastradosDoModuloSetores(dados.empresas)
        .then((ges) => {
          setGesMap(ges.gesMap);
          setGesCadastradosRows(ges.rows);
        })
        .catch(() => {});
    }
    try {
      const sp = new URLSearchParams(window.location.search);
      const empParam = sp.get("empresa");
      const campParam = sp.get("campanha");
      if (empParam && dados.empresas.some((x) => x.codigo === empParam)) {
        setEmpresaSel(empParam);
        setSetorSel(ALL);
      }
      if (campParam && dados.campanhas.some((x) => x.id === campParam)) {
        setCampanhaSel(campParam);
      }
    } catch {
      /* noop */
    }
  }, [dados]);

  const campanhasDisp = useMemo(() => {
    if (empresaSel === ALL) return campanhas;
    return campanhas.filter((c) => c.empresa_codigo === empresaSel);
  }, [campanhas, empresaSel]);

  const campanhaObj = useMemo(
    () => (campanhaSel === ALL ? null : (campanhas.find((c) => c.id === campanhaSel) ?? null)),
    [campanhas, campanhaSel],
  );
  const isReaval = campanhaObj?.campaign_type === "sector_reassessment";
  const hasEscopoSelecionado = isReaval || campanhaObj?.scope_mode === "selected_sectors";
  const parentCampanha = useMemo(
    () =>
      campanhaObj?.parent_campaign_id
        ? (campanhas.find((c) => c.id === campanhaObj.parent_campaign_id) ?? null)
        : null,
    [campanhas, campanhaObj],
  );

  // Vigência: quando o filtro não é a própria campanha de reavaliação,
  // remove as respostas antigas dos GES que já tiveram reavaliação com respostas.
  const respostasVigentes = useMemo(() => {
    if (isReaval) return respostas; // recorte da reavaliação já cuida do escopo
    const { respostas: r, substituicoes } = aplicarVigenciaReavaliacao(respostas, campanhas);
    if (substituicoes.length > 0) {
      console.log(
        "[VIGENCIA] GES com reavaliação vigente:",
        substituicoes.map((s) => `${s.setorNome} → ${s.campanhaVigenteNome}`),
      );
    }
    return r;
  }, [respostas, campanhas, isReaval]);

  // Reavaliações filhas da campanha selecionada — permite ver o "consolidado atualizado"
  // ao selecionar a campanha pai (respostas dos GES reavaliados vêm da reavaliação).
  const childReavalIds = useMemo(() => {
    if (campanhaSel === ALL) return new Set<string>();
    return new Set(
      campanhas
        .filter(
          (c) => c.parent_campaign_id === campanhaSel && c.campaign_type === "sector_reassessment",
        )
        .map((c) => c.id),
    );
  }, [campanhas, campanhaSel]);

  const filtradasTodas = useMemo(() => {
    const base =
      hasEscopoSelecionado && campanhaObj
        ? montarRecorteReavaliacao(respostas, campanhaObj, gesMap).validas
        : respostasVigentes;
    return base.filter(
      (r) =>
        (empresaSel === ALL || r.codigoEmpresa === empresaSel) &&
        (setorSel === ALL || (r.setor || "(sem setor)") === setorSel) &&
        (campanhaSel === ALL ||
          r.campanhaId === campanhaSel ||
          childReavalIds.has(r.campanhaId ?? "")),
    );
  }, [
    respostas,
    respostasVigentes,
    empresaSel,
    setorSel,
    campanhaSel,
    hasEscopoSelecionado,
    campanhaObj,
    gesMap,
    childReavalIds,
  ]);

  // Versões diferentes do questionário não entram na mesma apuração: as telas
  // mostram só a versão selecionada, pontuada e enquadrada com a estrutura dela.
  const pv = useRespostasPorVersao(filtradasTodas);
  const filtradas = pv.respostas;

  const empresaAtivaObj = useMemo(
    () => (empresaSel === ALL ? null : (empresas.find((e) => e.codigo === empresaSel) ?? null)),
    [empresas, empresaSel],
  );

  useEffect(() => {
    if (!podeVerQualitativoSst || !empresaAtivaObj) {
      setCampoRegistros(null);
      return;
    }
    let ativo = true;
    getRegistrosCampoEmpresa({
      data: {
        empresaId: empresaAtivaObj.id,
        campanhaId: campanhaObj?.id ?? null,
      },
    })
      .then((res) => {
        if (ativo) setCampoRegistros(res);
      })
      .catch(() => {
        if (ativo) setCampoRegistros(null);
      });
    return () => {
      ativo = false;
    };
  }, [podeVerQualitativoSst, empresaAtivaObj, campanhaObj]);

  const gesOpcoesCampo: GesOpcaoCampo[] = useMemo(() => {
    if (!empresaAtivaObj) return [];
    const contagemPorChave = new Map<string, number>();
    for (const r of filtradasTodas) {
      const setor = (r.setor || "").trim();
      const ges = lookupGes(r.codigoEmpresa, setor, gesMap) || setor;
      const chave = (formatGes(ges) || setor).toUpperCase();
      contagemPorChave.set(chave, (contagemPorChave.get(chave) ?? 0) + 1);
    }

    const opcoesMap = new Map<string, GesOpcaoCampo>();
    for (const row of gesCadastradosRows) {
      if (row.codigoEmpresa.toLowerCase() !== empresaAtivaObj.codigo.toLowerCase()) continue;
      const gesLabel = formatGes(row.ges) || row.setor;
      const chave = gesLabel.toUpperCase();
      const anterior = opcoesMap.get(chave);
      if (anterior) {
        if (!anterior.setorNome.toLowerCase().includes(row.setor.toLowerCase())) {
          anterior.setorNome = `${anterior.setorNome} / ${row.setor}`;
        }
      } else {
        opcoesMap.set(chave, {
          ges: gesLabel,
          setorNome: row.setor,
          setorId: null,
          nRespostas: contagemPorChave.get(chave) ?? 0,
        });
      }
    }

    for (const r of filtradasTodas) {
      const setor = (r.setor || "").trim();
      if (!setor) continue;
      const ges = lookupGes(r.codigoEmpresa, setor, gesMap) || setor;
      const gesLabel = formatGes(ges) || setor;
      const chave = gesLabel.toUpperCase();
      if (!opcoesMap.has(chave)) {
        opcoesMap.set(chave, {
          ges: gesLabel,
          setorNome: setor,
          setorId: null,
          nRespostas: contagemPorChave.get(chave) ?? 0,
        });
      }
    }
    return [...opcoesMap.values()].sort((a, b) =>
      a.ges.localeCompare(b.ges, "pt-BR", { numeric: true }),
    );
  }, [empresaAtivaObj, gesCadastradosRows, filtradasTodas, gesMap]);
  const resumoAgregadoSel = useMemo(() => {
    if (!modoAgregado) return null;
    if (empresaSel !== ALL) return resumos.find((r) => r.empresa.codigo === empresaSel) ?? null;
    return resumos.length === 1 ? resumos[0] : null;
  }, [modoAgregado, resumos, empresaSel]);

  const dimensoes = useMemo(() => {
    if (modoAgregado && resumoAgregadoSel) {
      return resumoAgregadoSel.dimensoes.map((d) => ({ ...d, questions: [] })) as Dimension[];
    }
    return pv.dimensoes;
  }, [modoAgregado, resumoAgregadoSel, pv.dimensoes]);
  const estruturas = useEstruturasDasVersoes(respostas);

  const fatoresProtetivosGeral = useMemo(
    () => (modoAgregado ? [] : extrairFatoresProtetivos(dimensoes, filtradas)),
    [modoAgregado, dimensoes, filtradas],
  );

  const copsoqIIBrGeral = useMemo(() => {
    if (modoAgregado || filtradas.length === 0) return null;
    const usaOficial =
      ehVersaoCopsoqIIBr(pv.versaoId) ||
      /copsoq[\s_-]?ii[\s_-]?br/i.test(pv.nomeVersao(pv.versaoId)) ||
      filtradas.some((r) => ehVersaoCopsoqIIBr(r.versaoId ?? null));
    if (!usaOficial) return null;
    return apurarColetivoCopsoqIIBrPorGes({
      respostas: filtradas,
      trabalhadoresCadastrados:
        (empresaAtivaObj as any)?.setoresFull?.reduce(
          (acc: number | null, sr: any) => {
            const qtd = Number(sr.num_trabalhadores);
            return Number.isFinite(qtd) && qtd > 0 ? (acc ?? 0) + qtd : acc;
          },
          null as number | null,
        ) ?? null,
    });
  }, [modoAgregado, filtradas, pv, empresaAtivaObj]);

  const setoresDisp = useMemo(() => {
    if (modoAgregado) {
      const targetResumos =
        empresaSel === ALL ? resumos : resumos.filter((r) => r.empresa.codigo === empresaSel);
      const set = new Set<string>();
      targetResumos.forEach((r) => r.setoresColetivos.forEach((s) => set.add(s.setor)));
      return [...set].sort();
    }
    const counts = new Map<string, number>();
    const source =
      hasEscopoSelecionado && campanhaObj
        ? montarRecorteReavaliacao(respostas, campanhaObj, gesMap).validas
        : respostasVigentes;
    source.forEach((r) => {
      if (empresaSel !== ALL && r.codigoEmpresa !== empresaSel) return;
      const nome = r.setor || "(sem setor)";
      counts.set(nome, (counts.get(nome) ?? 0) + 1);
    });
    return [...counts.entries()]
      .filter(([, n]) => podeVerQualitativoSst || !gesAvaliacaoQualitativa(n))
      .map(([s]) => s)
      .sort();
  }, [
    modoAgregado,
    resumos,
    respostas,
    respostasVigentes,
    empresaSel,
    hasEscopoSelecionado,
    campanhaObj,
    gesMap,
    podeVerQualitativoSst,
  ]);

  // Apuração GERAL — uma linha por dimensão (média do recorte)
  const apuracaoGeral = useMemo(() => {
    if (modoAgregado && resumoAgregadoSel) {
      return resumoAgregadoSel.aggGeral.map((a) => {
        const d = dimensoes.find((x) => x.id === a.dimId) ?? {
          id: a.dimId,
          title: a.dimTitle,
          description: a.dimDescription,
          questions: [],
        };
        return linhaApuracao(d as any, a.score, a.n);
      });
    }
    return dimensoes.map((d) => {
      const scores = filtradas
        .map((r) => dimensionRiskScoreOuNulo(d, r.answers))
        .filter((v): v is number => v !== null);
      const score = scores.length
        ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)
        : 0;
      return linhaApuracao(d, score, scores.length);
    });
  }, [modoAgregado, resumoAgregadoSel, filtradas, dimensoes]);

  // Apuração POR GES / SETORES
  const apuracaoSetores: LinhaSetor[] = useMemo(() => {
    if (modoAgregado && resumoAgregadoSel) {
      const list =
        setorSel === ALL
          ? resumoAgregadoSel.setoresColetivos
          : resumoAgregadoSel.setoresColetivos.filter((s) => s.setor === setorSel);
      return list.map((s) => ({
        setor: s.setor,
        n: s.n,
        porDim: s.porDim.map((d) => ({
          dimId: d.dimId,
          dimTitle: d.dimTitle,
          score: d.score,
          sev: severidadeFromScore(d.score),
          nResp: d.n,
        })),
      }));
    }
    const buckets = new Map<
      string,
      { arr: Resposta[]; setores: Set<string>; ges: string | null }
    >();
    filtradas.forEach((r) => {
      const setor = r.setor || "(sem setor)";
      const ges = lookupGes(r.codigoEmpresa, setor, gesMap);
      const k = ges
        ? `${r.codigoEmpresa.toLowerCase()}|GES|${ges}`
        : `${r.codigoEmpresa.toLowerCase()}|SETOR|${setor.toUpperCase()}`;
      if (!buckets.has(k)) buckets.set(k, { arr: [], setores: new Set(), ges });
      const bucket = buckets.get(k)!;
      bucket.arr.push(r);
      bucket.setores.add(setor);
    });
    const out: LinhaSetor[] = [];
    buckets.forEach(({ arr, setores, ges }) => {
      const setorBruto = [...setores].sort().join(" / ");
      const setor = formatSetorLabel(setorBruto, ges);
      const porDim = dimensoes.map((d) => {
        const scores = arr
          .map((r) => dimensionRiskScoreOuNulo(d, r.answers))
          .filter((v): v is number => v !== null);
        const score = scores.length
          ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)
          : 0;
        return {
          dimId: d.id,
          dimTitle: d.title,
          score,
          sev: severidadeFromScore(score),
          nResp: scores.length,
        };
      });
      out.push({ setor, ges, setorBruto, n: arr.length, porDim });
    });
    return out.sort((a, b) => a.setor.localeCompare(b.setor, "pt-BR", { numeric: true }));
  }, [filtradas, dimensoes, gesMap, modoAgregado, resumoAgregadoSel, setorSel]);

  const respostasPorSetorMap = useMemo(() => {
    const map = new Map<string, Resposta[]>();
    if (modoAgregado) return map;
    const buckets = new Map<
      string,
      { arr: Resposta[]; setores: Set<string>; ges: string | null }
    >();
    filtradas.forEach((r) => {
      const setor = r.setor || "(sem setor)";
      const ges = lookupGes(r.codigoEmpresa, setor, gesMap);
      const k = ges
        ? `${r.codigoEmpresa.toLowerCase()}|GES|${ges}`
        : `${r.codigoEmpresa.toLowerCase()}|SETOR|${setor.toUpperCase()}`;
      if (!buckets.has(k)) buckets.set(k, { arr: [], setores: new Set(), ges });
      const bucket = buckets.get(k)!;
      bucket.arr.push(r);
      bucket.setores.add(setor);
    });
    buckets.forEach(({ arr, setores, ges }) => {
      const setorBruto = [...setores].sort().join(" / ");
      map.set(formatSetorLabel(setorBruto, ges), arr);
    });
    return map;
  }, [filtradas, gesMap, modoAgregado]);

  const campoIntegradoUI = useMemo(
    () =>
      campoRegistros
        ? converterRegistrosCampoParaDataset(
            campoRegistros.efetivos,
            campoRegistros.avaliacoes,
            dimensoes,
          )
        : null,
    [campoRegistros, dimensoes],
  );

  const obterIndicadoresGes = (s: LinhaSetor) => {
    const gesFmt = s.ges ? formatGes(s.ges) : "";
    const trabPersistido =
      (gesFmt
        ? (campoIntegradoUI?.trabalhadoresPorGes[gesFmt] ??
          campoIntegradoUI?.trabalhadoresPorGes[gesFmt.toUpperCase()])
        : undefined) ??
      (s.setorBruto ? campoIntegradoUI?.trabalhadoresPorGes[s.setorBruto] : undefined) ??
      campoIntegradoUI?.trabalhadoresPorGes[s.setor] ??
      null;
    const trabSetoresFull =
      trabPersistido ??
      (((empresaAtivaObj as any)?.setoresFull ?? [])
        .filter((sr: any) => {
          const srGes = sr.ges ? formatGes(sr.ges) : "";
          return (
            (gesFmt && srGes === gesFmt) ||
            (s.setorBruto && sr.nome === s.setorBruto)
          );
        })
        .reduce((acc: number | null, sr: any) => {
          const qtd = Number(sr.num_trabalhadores);
          return Number.isFinite(qtd) && qtd > 0 ? (acc ?? 0) + qtd : acc;
        }, null as number | null) || null);
    return calcularIndicadoresParticipacaoGes({
      nRespostas: s.n,
      trabalhadoresCadastrados: trabSetoresFull,
    });
  };

  const obterAvaliacaoCampoDim = (
    s: LinhaSetor,
    dimId: string,
  ): { prob: Nivel; sev?: Nivel | null } | undefined => {
    if (!campoIntegradoUI) return undefined;
    const gesChave = (s.ges ? formatGes(s.ges) : "").toUpperCase();
    if (!gesChave) return undefined;
    const hit = campoIntegradoUI.avaliacoesOcupacionais[`${gesChave}|${dimId}`];
    return hit ? { prob: hit.prob, sev: hit.sev ?? null } : undefined;
  };

  const recorteSigiloInsuficiente =
    !podeVerQualitativoSst &&
    setorSel !== ALL &&
    filtradas.length > 0 &&
    gesAvaliacaoQualitativa(filtradas.length);
  const temSetorSigilo = modoAgregado
    ? Boolean(resumoAgregadoSel?.temSetorSigilo)
    : apuracaoSetores.some((s) => gesAvaliacaoQualitativa(s.n));
  const temSetorColetivo = apuracaoSetores.some((s) => !gesAvaliacaoQualitativa(s.n));
  const ocultarTotalRecorte = !podeVerQualitativoSst && temSetorSigilo && temSetorColetivo;

  const empresaNome =
    empresaSel === ALL
      ? "Todas as empresas"
      : (empresas.find((e) => e.codigo === empresaSel)?.nome ?? empresaSel);

  const contextoReavaliacao = useMemo(() => {
    if (!isReaval || !campanhaObj) return undefined;
    const recorte = montarRecorteReavaliacao(respostas, campanhaObj, gesMap);
    return {
      campanhaOriginal: parentCampanha?.nome ?? campanhaObj.nome ?? "—",
      motivo: campanhaObj.notes ?? "",
      setoresEscopo: recorte.setoresPermitidosLog,
      respostasValidas: recorte.validas.length,
    };
  }, [isReaval, campanhaObj, parentCampanha, respostas, gesMap]);

  const comparativoReaval = useMemo(() => {
    if (!isReaval || !campanhaObj)
      return [] as Array<{
        setor: string;
        ges: string | null;
        prevScore: number | null;
        prevDim: string | null;
        prevBand: string | null;
        curScore: number | null;
        curDim: string | null;
        curBand: string | null;
        situacao: string;
        nCur: number;
        nPrev: number;
      }>;
    const scoreBand = (s: number) => (s >= 67 ? "ALTO" : s >= 34 ? "MÉDIO" : "BAIXO");
    const rank: Record<string, number> = { BAIXO: 1, MÉDIO: 2, ALTO: 3 };
    const currentBy = new Map<string, Resposta[]>();
    const parentBy = new Map<string, Resposta[]>();
    const recorte = montarRecorteReavaliacao(respostas, campanhaObj, gesMap);
    recorte.validas.forEach((r) => {
      const key = normalizarEscopo(r.setor);
      if (!key) return;
      const arr = currentBy.get(key) ?? [];
      arr.push(r);
      currentBy.set(key, arr);
    });
    respostas.forEach((r) => {
      const key = normalizarEscopo(r.setor);
      if (!key) return;
      if (parentCampanha && r.campanhaId === parentCampanha.id && recorte.setorPermitido(r)) {
        const arr = parentBy.get(key) ?? [];
        arr.push(r);
        parentBy.set(key, arr);
      }
    });
    const escopo = campanhaObj.setores_escopo ?? [];
    const labels =
      escopo.length > 0
        ? escopo.map((s) => ({ nome: s.nome, ges: s.ges ?? null }))
        : [...currentBy.keys()].map((k) => ({ nome: k, ges: null }));
    // Cada recorte (original e reavaliação) com a estrutura da própria versão;
    // recorte com versão mista ou sem versão não é pontuado.
    const computeTop = (arr: Resposta[]): { title: string; score: number } | null => {
      const unica = exigirVersaoUnica(arr);
      if (!unica.ok) return null;
      const dims = estruturas.get(unica.versaoId);
      if (!dims) return null;
      let best: { title: string; score: number } | null = null;
      dims.forEach((d) => {
        const scores = arr
          .map((r) => dimensionRiskScoreOuNulo(d, r.answers))
          .filter((v): v is number => v !== null);
        const avg = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : 0;
        if (!best || avg > best.score) best = { title: d.title, score: Math.round(avg) };
      });
      return best;
    };
    return labels.map((s) => {
      const key = normalizarEscopo(s.nome);
      const cur = currentBy.get(key) ?? [];
      const prev = parentBy.get(key) ?? [];
      const prevTop = computeTop(prev);
      const curTop = computeTop(cur);
      let situacao = "Sem dados suficientes";
      if (prevTop && curTop) {
        const pb = scoreBand(prevTop.score),
          cb = scoreBand(curTop.score);
        if (rank[cb] > rank[pb]) situacao = "Agravado — priorizar";
        else if (pb === "ALTO" && cb === "ALTO") situacao = "Confirmou criticidade";
        else if (pb === "ALTO" && cb === "MÉDIO") situacao = "Redução — monitorar";
        else if (pb === "ALTO" && cb === "BAIXO") situacao = "Não confirmou — validar amostra";
        else situacao = "Estável";
      }
      return {
        setor: s.nome,
        ges: s.ges,
        prevScore: prevTop?.score ?? null,
        prevDim: prevTop?.title ?? null,
        prevBand: prevTop ? scoreBand(prevTop.score) : null,
        curScore: curTop?.score ?? null,
        curDim: curTop?.title ?? null,
        curBand: curTop ? scoreBand(curTop.score) : null,
        situacao,
        nCur: cur.length,
        nPrev: prev.length,
      };
    });
  }, [isReaval, campanhaObj, parentCampanha, respostas, gesMap, estruturas]);

  return (
    <div className="space-y-6 print:space-y-3">
      {/* Cabeçalho — mesmo padrão das outras telas do painel */}
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between print:hidden">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight">Relatórios e Apuração</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Apuração por setor/GES, AEP, Inventário PGR e Plano de Ação.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Button
            onClick={async () => {
              if (!podeVerQualitativoSst) {
                toast.error("Exportação AEP Premium restrita ao perfil técnico SST autorizado.");
                return;
              }
              console.log("[AEP-PDF] Clique no botão Exportar AEP Premium");
              if (gerandoPdf) return;

              const empresaObj =
                empresaSel === ALL ? null : (empresas.find((e) => e.codigo === empresaSel) ?? null);
              const campanhaObj =
                campanhaSel === ALL ? null : campanhas.find((c) => c.id === campanhaSel);
              const empresaNomeLog = empresaObj?.nome ?? empresaNome;
              const setorLog = setorSel === ALL ? "Todos" : setorSel;
              const campanhaLog = campanhaObj?.nome ?? "Todas";

              console.log("[AEP-PDF] Clique recebido");
              console.log("[AEP-PDF] Empresa selecionada:", empresaSel, empresaNomeLog);
              console.log("[AEP-PDF] Filtros aplicados:", {
                setor: setorLog,
                campanha: campanhaLog,
              });
              console.log("[AEP-PDF] Respostas encontradas:", filtradasTodas.length);

              let etapa = "validacao_inicial";
              let qtdGesCadastrados = 0;
              let qtdGesAvaliados: number | undefined;
              let qtdGesSemAvaliacao: number | undefined;

              const abrirErro = (err: unknown, etapaAtual: string) => {
                const e = err instanceof Error ? err : new Error(String(err));
                console.error(`[AEP-PDF] Erro na etapa "${etapaAtual}":`, e);
                const info: AEPErrorInfo = {
                  etapa: etapaAtual,
                  empresaCodigo: empresaSel === ALL ? "" : empresaSel,
                  empresaNome: empresaNomeLog,
                  campanha: campanhaLog,
                  setor: setorLog,
                  qtdRespostas: filtradasTodas.length,
                  qtdGesCadastrados,
                  qtdGesAvaliados,
                  qtdGesSemAvaliacao,
                  somenteAvaliados: false,
                  rascunho: false,
                  errorName: e.name || "Error",
                  errorMessage: e.message || String(err),
                  errorCode: (err as any)?.code ? String((err as any).code) : undefined,
                  stack: e.stack,
                  ambiente: typeof window !== "undefined" ? window.location.hostname : "—",
                  timestamp: new Date().toISOString(),
                };
                setErroInfo(info);
                const pend = (err as any)?.pendentes as Resposta[] | undefined;
                const code = (err as any)?.code;
                if (code === "FUNCAO_OBRIGATORIA" && pend && pend.length > 0) {
                  setPendentesFuncao(pend);
                  setCorrigirOpen(true);
                  toast.error(
                    `${pend.length} resposta(s) sem função — corrija no diálogo aberto.`,
                    { duration: 10000 },
                  );
                } else if (code === "SETOR_OBRIGATORIO" && pend && pend.length > 0) {
                  setPendentesSetor(pend);
                  setCorrigirSetorOpen(true);
                  toast.error(
                    `${pend.length} resposta(s) sem setor — escolha o destino no diálogo aberto.`,
                    { duration: 10000 },
                  );
                } else {
                  setErroOpen(true);
                  toast.error(`Falha ao gerar AEP — ${etapaAtual}`, { duration: 10000 });
                }
              };

              setGerandoPdf(true);
              const loadingId = toast.loading("Gerando PDF AEP Premium...");

              try {
                etapa = "validacao_empresa";
                if (empresaSel === ALL) {
                  throw new Error(
                    "Selecione uma empresa específica antes de exportar o AEP Premium. 'Todas as empresas' não é suportado.",
                  );
                }
                if (!empresaObj) {
                  throw new Error("Empresa selecionada não encontrada no cadastro.");
                }

                etapa = "carregar_avaliacoes_campo";
                let campoData: Awaited<ReturnType<typeof getRegistrosCampoEmpresa>> = {
                  efetivos: [],
                  avaliacoes: [],
                  armazenamento: "tabelas_dedicadas",
                };
                try {
                  campoData = await getRegistrosCampoEmpresa({
                    data: {
                      empresaId: empresaObj.id,
                      campanhaId: campanhaObj?.id ?? null,
                    },
                  });
                } catch (campoErr: any) {
                  const msgCampo = String(campoErr?.message ?? campoErr ?? "");
                  if (
                    msgCampo.includes("SUPABASE_SERVICE_ROLE_KEY") &&
                    filtradasTodas.length > 0
                  ) {
                    console.warn(
                      "[AEP-PDF] SUPABASE_SERVICE_ROLE_KEY ausente no ambiente; prosseguindo sem registros de campo.",
                    );
                  } else {
                    throw campoErr;
                  }
                }
                if (filtradasTodas.length === 0 && campoData.avaliacoes.length === 0) {
                  throw new Error(
                    "Não existem respostas nem avaliações ocupacionais registradas no recorte atual. Registre respostas ou evidências de campo na aba 'Campo & P×S'.",
                  );
                }

                etapa = "carregar_dimensoes";
                console.log("[AEP-PDF] Iniciando montagem do relatório");
                const { loadDimensions } = await import("@/lib/copsoq");
                await loadDimensions(true);

                etapa = "carregar_ges";
                const gesAtual = await carregarGesCadastradosDoModuloSetores(empresas, empresaSel);
                if (Object.keys(gesAtual.gesMap).length > 0) setGesMap(gesAtual.gesMap);
                let gesCadFiltro = gesAtual.rows;

                const gesMapAtual =
                  Object.keys(gesAtual.gesMap).length > 0 ? gesAtual.gesMap : gesMap;

                // === Campanha com escopo selecionado: restringir respostas e GES ===
                let respostasParaDataset = filtradasTodas;
                let recorteReavaliacaoExport: ReturnType<typeof montarRecorteReavaliacao> | null =
                  null;
                if (hasEscopoSelecionado && campanhaObj) {
                  const escopoAtualizado = await listCampaignSectors(campanhaObj.id);
                  if (escopoAtualizado.length === 0) {
                    throw new Error(
                      "Não é possível gerar relatório de reavaliação: a campanha não possui setores/GES selecionados no escopo.",
                    );
                  }
                  const campanhaEscopada: CampanhaComEmpresa = {
                    ...campanhaObj,
                    setores_escopo: escopoAtualizado,
                  };
                  const recorte = montarRecorteReavaliacao(
                    respostas,
                    campanhaEscopada,
                    gesMapAtual,
                  );
                  recorteReavaliacaoExport = recorte;

                  console.log("[AEP-REAVALIACAO] campaign_id usado:", campanhaEscopada.id);
                  console.log(
                    "[AEP-REAVALIACAO] setores permitidos:",
                    recorte.setoresPermitidosLog,
                  );

                  respostasParaDataset = recorte.validas;
                  console.log(
                    "[AEP-REAVALIACAO] respostas válidas da reavaliação:",
                    respostasParaDataset.length,
                  );
                  console.log(
                    "[AEP-REAVALIACAO] respostas ignoradas por empresa diferente:",
                    recorte.ignoradas.empresaDiferente,
                  );
                  console.log(
                    "[AEP-REAVALIACAO] respostas ignoradas por campanha diferente:",
                    recorte.ignoradas.campanhaDiferente,
                  );
                  console.log(
                    "[AEP-REAVALIACAO] respostas ignoradas por setor fora do escopo:",
                    recorte.ignoradas.setorForaEscopo,
                  );
                  console.log(
                    "[AEP-REAVALIACAO] respostas ignoradas por data anterior ao início:",
                    recorte.ignoradas.anterioresAoInicio,
                  );
                  console.log(
                    "[AEP-REAVALIACAO] respostas ignoradas por cadastro incompleto:",
                    recorte.ignoradas.incompletas,
                  );

                  if (respostasParaDataset.length === 0 && campoData.avaliacoes.length === 0) {
                    throw new Error(
                      "Não é possível gerar relatório de reavaliação: não há respostas válidas novas nem avaliações de campo para os setores/GES selecionados.",
                    );
                  }

                  gesCadFiltro = gesCadFiltro.filter((g) => {
                    const setorOk = recorte.escopoNomes.has(normalizarEscopo(g.setor));
                    const gesOkSemNome =
                      recorte.escopoNomes.size === 0 && recorte.escopoGes.has(normalizarGes(g.ges));
                    return setorOk || gesOkSemNome;
                  });
                  if (gesCadFiltro.length === 0) {
                    throw new Error(
                      "O relatório de reavaliação está tentando incluir setores fora do escopo da campanha.",
                    );
                  }
                }

                // Versão do questionário: só as respostas da versão selecionada
                // entram no AEP, pontuadas com a estrutura dela. Respostas
                // históricas (sem versão) e de outras versões ficam de fora e
                // são contadas no relatório — não impedem o AEP da versão
                // escolhida. Recorte só com históricas: nada é classificado.
                etapa = "selecionar_versao_questionario";
                const recorteVersao =
                  respostasParaDataset.length > 0
                    ? recorteDaVersao(respostasParaDataset, pv.versaoId)
                    : null;
                if (recorteVersao && !recorteVersao.ok)
                  throw new Error(mensagemRecorteDaVersao(recorteVersao, pv.nomeVersao));
                respostasParaDataset = recorteVersao ? recorteVersao.respostas : [];

                qtdGesCadastrados = gesCadFiltro.length;
                console.log("[AEP-PDF] GES carregados:", qtdGesCadastrados);
                if (gesCadFiltro.length === 0) {
                  throw new Error(
                    "Não há GES cadastrados para esta empresa. Cadastre os Grupos de Exposição Similar no módulo Setores antes de exportar.",
                  );
                }

                etapa = "validacao_ges_respostas";
                const semSetor = respostasParaDataset.filter((r) => !r.setor?.trim());
                if (semSetor.length > 0) {
                  const ids = semSetor
                    .slice(0, 5)
                    .map((r) => r.id)
                    .join(", ");
                  const err: any = new Error(
                    `${semSetor.length} resposta(s) estão sem setor preenchido. Use o saneamento para vincular ou descartar. IDs: ${ids}${semSetor.length > 5 ? "…" : ""}.`,
                  );
                  err.code = "SETOR_OBRIGATORIO";
                  err.pendentes = semSetor;
                  throw err;
                }
                const validacao = validarSetorGes(respostasParaDataset, gesMapAtual);
                if (validacao.semGes.length > 0) {
                  const lista = validacao.semGes
                    .slice(0, 5)
                    .map((x) => `"${x.setor}"${x.codigo ? ` (${x.codigo})` : ""}`)
                    .join(", ");
                  throw new Error(
                    `${validacao.semGes.length} setor(es) sem GES cadastrado: ${lista}${validacao.semGes.length > 5 ? "…" : ""}. Abra Admin → Setores e vincule cada setor a um GES.`,
                  );
                }

                etapa = "montar_dataset";
                console.log("[AEP-PDF] Dados da empresa carregados");
                // Estrutura da versão em que as respostas foram dadas (ou estrutura padrão se 0 respostas + campo).
                const dimensoesDoRecorte = recorteVersao
                  ? await (await import("@/lib/copsoq")).dimensoesDaVersao(recorteVersao.versaoId)
                  : DIMENSIONS;
                const campoIntegrado = converterRegistrosCampoParaDataset(
                  campoData.efetivos,
                  campoData.avaliacoes,
                  dimensoesDoRecorte,
                );
                const dataset = buildAepDataset({
                  dimensoes: dimensoesDoRecorte,
                  versaoQuestionario: recorteVersao
                    ? {
                        nome: pv.nomeVersao(recorteVersao.versaoId),
                        contagem: recorteVersao.contagem,
                      }
                    : undefined,
                  empresa: empresaObj as any,
                  empresaNome: empresaNomeLog,
                  setorFiltro: setorLog,
                  campanhaNome: campanhaLog,
                  periodo:
                    hasEscopoSelecionado && campanhaObj
                      ? {
                          inicio: formatDateBR(campanhaObj.inicio),
                          fim: formatDateBR(campanhaObj.fim),
                        }
                      : undefined,
                  // Sem responsável cadastrado, o PDF mostra "—" e deixa a linha de
                  // assinatura em branco. Antes imprimia "Equipe Técnica
                  // PSICOSAFETY" como responsável técnico de um laudo que ninguém
                  // da PSICOSAFETY elaborou nem assinou.
                  responsavelTecnico: (empresaObj as any)?.responsavel_nome || "",
                  respostas: respostasParaDataset,
                  gesPorSetor: gesMapAtual,
                  agruparPorGes: true,
                  gesCadastrados: gesCadFiltro,
                  trabalhadoresPorGes: campoIntegrado.trabalhadoresPorGes,
                  avaliacoesOcupacionais: campoIntegrado.avaliacoesOcupacionais,
                  evidenciasCampoPorGes: campoIntegrado.evidenciasCampoPorGes,
                  escopoSetorialPermitido: recorteReavaliacaoExport?.escopo,
                });
                qtdGesAvaliados = dataset.gesAvaliados.length;
                qtdGesSemAvaliacao = dataset.gesSemAvaliacao.length;
                console.log(
                  "[AEP-PDF] Inventário carregado · GES avaliados:",
                  qtdGesAvaliados,
                  "· sem aval.:",
                  qtdGesSemAvaliacao,
                );
                if (qtdGesAvaliados === 0 && dataset.setores.length === 0) {
                  throw new Error(
                    "Não há GES avaliados nem evidências de campo no recorte. Sem dados suficientes para gerar o AEP.",
                  );
                }
                if (hasEscopoSelecionado && campanhaObj) {
                  const recorteFinal =
                    recorteReavaliacaoExport ??
                    montarRecorteReavaliacao(respostas, campanhaObj, gesMapAtual);
                  const foraDataset = datasetDentroDoEscopoReavaliacao(
                    dataset.setores,
                    recorteFinal,
                  );
                  if (foraDataset.length > 0) {
                    console.error(
                      "[AEP-REAVALIACAO] setores fora do escopo detectados no dataset:",
                      foraDataset.map((s) => s.label),
                    );
                    throw new Error(
                      "O relatório de reavaliação está tentando incluir setores fora do escopo da campanha.",
                    );
                  }
                }

                etapa = "gerar_pdf";
                console.log("[AEP-PDF] Gerando PDF");
                const controlesMap = dataset.empresa
                  ? await (
                      await import("@/lib/control-measures")
                    ).carregarControlesExistentes(dataset.empresa.id)
                  : undefined;
                await gerarRelatorioAEPpdf(dataset, {
                  incluirGraficos: true,
                  incluirPlanoAcao: true,
                  incluirAnexos: true,
                  throwOnError: true,
                  controlesMap: controlesMap as any,
                  acoesAprovadas: medidasStore.acoes,
                  controlesExistentesRegistros: medidasStore.controles,
                  contextoReavaliacao:
                    isReaval && campanhaObj
                      ? {
                          campanhaOriginal: parentCampanha?.nome ?? campanhaObj.nome ?? "—",
                          motivo: campanhaObj.notes ?? "",
                          setoresEscopo:
                            recorteReavaliacaoExport?.setoresPermitidosLog ??
                            montarRecorteReavaliacao(respostas, campanhaObj, gesMapAtual)
                              .setoresPermitidosLog,
                          respostasValidas: respostasParaDataset.length,
                        }
                      : contextoReavaliacao,
                  onStep: (s) => {
                    etapa = `pdf:${s}`;
                    console.log("[AEP-PDF] etapa PDF:", s);
                  },
                });

                console.log("[AEP-PDF] Download iniciado");
                toast.dismiss(loadingId);
                toast.success("PDF AEP Premium gerado com sucesso.");
              } catch (err) {
                toast.dismiss(loadingId);
                abrirErro(err, etapa);
              } finally {
                setGerandoPdf(false);
              }
            }}
            disabled={
              !podeVerQualitativoSst ||
              (filtradasTodas.length === 0 && campoAvaliacoesCount === 0) ||
              gerandoPdf
            }
          >
            {gerandoPdf ? (
              <>
                <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> Gerando PDF AEP Premium...
              </>
            ) : (
              <>
                <Download className="h-4 w-4 mr-1.5" /> Exportar AEP Premium
              </>
            )}
          </Button>
        </div>
      </div>

      {isReaval && campanhaObj && (
        <Card className="border-primary/40 bg-primary/5 print:hidden">
          <CardContent className="pt-6 space-y-2">
            <div className="flex items-center gap-2 flex-wrap">
              <Badge variant="default" className="bg-primary text-primary-foreground">
                <GitCompare className="h-3 w-3 mr-1" /> Reavaliação Setorial Complementar
              </Badge>
              {parentCampanha && (
                <span className="text-xs text-muted-foreground">
                  Campanha original:{" "}
                  <strong className="text-foreground">{parentCampanha.nome}</strong>
                </span>
              )}
              <span className="text-xs text-muted-foreground">
                Respostas válidas:{" "}
                <strong className="text-foreground tabular-nums">
                  {contextoReavaliacao?.respostasValidas ?? 0}
                </strong>
              </span>
            </div>
            {campanhaObj.notes && (
              <p className="text-sm text-foreground/80">
                <strong>Motivo:</strong> {campanhaObj.notes}
              </p>
            )}
            {(campanhaObj.setores_escopo ?? []).length > 0 && (
              <p className="text-xs text-muted-foreground">
                <strong>Setores/GES reavaliados:</strong>{" "}
                {(campanhaObj.setores_escopo ?? [])
                  .map((s) => (s.ges ? `${s.nome} (GES ${s.ges})` : s.nome))
                  .join(", ")}
              </p>
            )}
            <p className="text-xs text-muted-foreground italic">
              Os resultados representam apenas o recorte selecionado — não a totalidade da empresa.
            </p>
          </CardContent>
        </Card>
      )}

      <AEPErrorDialog open={erroOpen} onOpenChange={setErroOpen} info={erroInfo} />
      <CorrigirFuncoesDialog
        open={corrigirOpen}
        onOpenChange={setCorrigirOpen}
        pendentes={pendentesFuncao}
        onCorrigido={async () => {
          setCorrigirOpen(false);
          await recarregarPainel();
          toast.success("Funções atualizadas. Clique em Exportar AEP Premium novamente.");
        }}
      />
      <CorrigirSetorDialog
        open={corrigirSetorOpen}
        onOpenChange={setCorrigirSetorOpen}
        pendentes={pendentesSetor}
        todasRespostas={respostas}
        gesMap={gesMap}
        campanhas={campanhas}
        podeExcluirExcepcional={dados?.ehAdmin ?? false}
        onCorrigido={async () => {
          setCorrigirSetorOpen(false);
          await recarregarPainel();
          toast.success("Saneamento aplicado. Clique em Exportar AEP Premium para revalidar.");
        }}
      />

      {carregando && !dados && (
        <Card className="print:hidden">
          <CardContent className="pt-6 text-sm text-muted-foreground">
            Carregando dados e relatórios...
          </CardContent>
        </Card>
      )}

      {erroPainel && !dados && (
        <Card className="border-destructive/40 bg-destructive/5 print:hidden">
          <CardContent className="pt-6 space-y-3">
            <p className="text-sm font-medium text-destructive">
              Não foi possível carregar os dados dos relatórios: {erroPainel}
            </p>
            <Button size="sm" variant="outline" onClick={() => void recarregarPainel()}>
              Tentar novamente
            </Button>
          </CardContent>
        </Card>
      )}

      {modoAgregado && (
        <Card className="border-amber-200 bg-amber-50/40 print:hidden">
          <CardContent className="pt-6 text-xs text-amber-900">
            <strong>Modo agregado gerencial:</strong> registros individuais, cargos e setores com
            menos de 3 respostas são omitidos no servidor. Selecione uma empresa específica para
            visualizar a consolidação coletiva (≥ 3 respostas) e baixar o PGR preliminar. A
            exportação AEP Premium completa permanece restrita ao perfil técnico SST autorizado.
          </CardContent>
        </Card>
      )}

      {/* Filtros */}
      <Card className="print:hidden">
        <CardContent className="pt-6 grid gap-3 sm:grid-cols-4">
          <div>
            <Label>Empresa</Label>
            <Select
              value={empresaSel}
              onValueChange={(v) => {
                setEmpresaSel(v);
                setSetorSel(ALL);
                setCampanhaSel(ALL);
              }}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>Todas</SelectItem>
                {empresas.map((e) => (
                  <SelectItem key={e.codigo} value={e.codigo}>
                    {e.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Campanha</Label>
            <Select value={campanhaSel} onValueChange={setCampanhaSel}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>Todas</SelectItem>
                {campanhasDisp.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.nome}
                    {empresaSel === ALL ? ` — ${c.empresa_nome}` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>GES / Setores</Label>
            <Select value={setorSel} onValueChange={setSetorSel}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>Todos</SelectItem>
                {setoresDisp.map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-end">
            <div className="text-xs text-muted-foreground">
              <strong className="text-foreground tabular-nums">
                {recorteSigiloInsuficiente
                  ? "< 3"
                  : ocultarTotalRecorte
                    ? "Sigilo ativo"
                    : filtradasTodas.length}
              </strong>{" "}
              {recorteSigiloInsuficiente
                ? "respostas no setor (resultado quantitativo protegido por sigilo)"
                : ocultarTotalRecorte
                  ? "(totais exatos omitidos para proteger setores < 3 respostas)"
                  : "resposta(s) no recorte"}
              {!recorteSigiloInsuficiente &&
                !ocultarTotalRecorte &&
                filtradas.length !== filtradasTodas.length && (
                  <> ({filtradas.length} pontuada(s) na versão exibida)</>
                )}{" "}
              • Empresa: <strong className="text-foreground">{empresaNome}</strong>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Modo do relatório (banner) */}
      {campanhaObj && (
        <Card
          className={`print:hidden ${isReaval ? "border-primary/40 bg-primary/5" : childReavalIds.size > 0 ? "border-warning/40 bg-warning/5" : ""}`}
        >
          <CardContent className="pt-6 text-sm space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <Badge variant="outline">
                {isReaval
                  ? "Modo: Reavaliação setorial"
                  : childReavalIds.size > 0
                    ? "Modo: Consolidado atualizado (com reavaliação vigente)"
                    : "Modo: Relatório da campanha"}
              </Badge>
              <span className="text-muted-foreground">
                <strong className="text-foreground">{campanhaObj.empresa_nome}</strong> ·{" "}
                {campanhaObj.nome}
              </span>
            </div>
            {isReaval && (campanhaObj.setores_escopo ?? []).length > 0 && (
              <div className="text-xs text-muted-foreground">
                <strong className="text-foreground">Setores/GES da reavaliação:</strong>{" "}
                {(campanhaObj.setores_escopo ?? [])
                  .map((s) => (s.ges ? `${s.nome} (GES ${s.ges})` : s.nome))
                  .join(", ")}
              </div>
            )}
            {!isReaval && childReavalIds.size > 0 && (
              <div className="text-xs text-muted-foreground">
                GES reavaliados nesta empresa usam as respostas novas da reavaliação; os demais GES
                mantêm o resultado da avaliação original.
              </div>
            )}
            <div className="text-xs text-muted-foreground">
              <strong className="text-foreground tabular-nums">
                {recorteSigiloInsuficiente
                  ? "< 3"
                  : ocultarTotalRecorte
                    ? "Sigilo ativo"
                    : filtradas.length}
              </strong>{" "}
              {recorteSigiloInsuficiente
                ? "respostas neste setor (sigilo)."
                : ocultarTotalRecorte
                  ? "no recorte (totais exatos protegidos para setores < 3 respostas)."
                  : "resposta(s) válidas neste recorte."}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Painel de erro inline — visível mesmo sem abrir o diálogo */}
      {erroInfo && (
        <Card className="border-destructive/40 bg-destructive/5 print:hidden">
          <CardContent className="pt-6">
            <div className="flex items-start gap-3">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-destructive/15 text-destructive">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-semibold text-destructive">
                  Falha ao gerar AEP Premium — etapa: {erroInfo.etapa}
                </h3>
                <p className="text-sm text-muted-foreground mt-1 break-words">
                  {erroInfo.errorMessage}
                </p>
                <div className="mt-3 grid gap-1 sm:grid-cols-2 text-xs text-muted-foreground">
                  <div>
                    <strong className="text-foreground">Empresa:</strong> {erroInfo.empresaNome}
                  </div>
                  <div>
                    <strong className="text-foreground">Campanha:</strong> {erroInfo.campanha}
                  </div>
                  <div>
                    <strong className="text-foreground">Setor/GES:</strong> {erroInfo.setor}
                  </div>
                  <div>
                    <strong className="text-foreground">Respostas:</strong> {erroInfo.qtdRespostas}
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={() => setErroOpen(true)}>
                    Ver detalhes completos
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      try {
                        const txt = JSON.stringify(erroInfo, null, 2);
                        await navigator.clipboard.writeText(txt);
                        toast.success("Diagnóstico copiado.");
                      } catch {
                        toast.error("Não foi possível copiar.");
                      }
                    }}
                  >
                    <Copy className="h-4 w-4 mr-1.5" /> Copiar diagnóstico
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setErroInfo(null)}>
                    Dispensar
                  </Button>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Tabs: Apuração / Respostas / AEP Premium / Inventário PGR / Plano de ação */}
      <AvisoVersaoQuestionario pv={pv} />

      <Tabs defaultValue="apuracao" className="space-y-4 print:hidden">
        <TabsList
          className={`grid grid-cols-2 ${
            isReaval && podeVerQualitativoSst
              ? "md:grid-cols-7"
              : isReaval || podeVerQualitativoSst
                ? "md:grid-cols-6"
                : "md:grid-cols-5"
          } w-full`}
        >
          <TabsTrigger value="apuracao">
            <ShieldCheck className="h-4 w-4 mr-1.5" /> Apuração
          </TabsTrigger>
          <TabsTrigger value="respostas">
            <FileText className="h-4 w-4 mr-1.5" /> Respostas
          </TabsTrigger>
          <TabsTrigger value="aep">
            <BarChart3 className="h-4 w-4 mr-1.5" /> AEP Premium
          </TabsTrigger>
          <TabsTrigger value="pgr">
            <FileBarChart2 className="h-4 w-4 mr-1.5" /> Inventário PGR
          </TabsTrigger>
          <TabsTrigger value="plano">
            <ListTodo className="h-4 w-4 mr-1.5" /> Plano de Ação
          </TabsTrigger>
          {podeVerQualitativoSst && (
            <TabsTrigger value="campo">
              <ClipboardCheck className="h-4 w-4 mr-1.5" /> Campo & P×S
            </TabsTrigger>
          )}
          {isReaval && (
            <TabsTrigger value="comparativo">
              <GitCompare className="h-4 w-4 mr-1.5" /> Comparativo
            </TabsTrigger>
          )}
        </TabsList>

        {isReaval && (
          <TabsContent value="comparativo">
            <Card>
              <CardContent className="pt-6 space-y-4">
                <div>
                  <h2 className="text-lg font-semibold tracking-tight">
                    Comparativo Avaliação Original × Reavaliação
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    Domínio de maior criticidade por setor/GES na avaliação anterior versus a
                    reavaliação atual.
                  </p>
                </div>
                {comparativoReaval.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-6 text-center">
                    Sem setores no escopo da reavaliação.
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded-lg border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Setor / GES</TableHead>
                          <TableHead>Domínio anterior</TableHead>
                          <TableHead className="text-center">% anterior</TableHead>
                          <TableHead className="text-center">Classif. anterior</TableHead>
                          <TableHead>Domínio reavaliação</TableHead>
                          <TableHead className="text-center">% reavaliação</TableHead>
                          <TableHead className="text-center">Classif. reavaliação</TableHead>
                          <TableHead>Situação</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {comparativoReaval.map((r) => {
                          const bandCls = (b: string | null) =>
                            b === "ALTO"
                              ? "bg-destructive/15 text-destructive"
                              : b === "MÉDIO"
                                ? "bg-warning/20 text-warning-foreground"
                                : b === "BAIXO"
                                  ? "bg-success/15 text-success"
                                  : "bg-muted text-muted-foreground";
                          const sitCls = r.situacao.startsWith("Agravado")
                            ? "bg-destructive/15 text-destructive"
                            : r.situacao.startsWith("Confirmou")
                              ? "bg-warning/20 text-warning-foreground"
                              : r.situacao.startsWith("Redução")
                                ? "bg-primary/15 text-primary"
                                : r.situacao.startsWith("Não confirmou")
                                  ? "bg-success/15 text-success"
                                  : "bg-muted text-muted-foreground";
                          return (
                            <TableRow key={r.setor}>
                              <TableCell className="font-medium">
                                {r.setor}
                                {r.ges ? (
                                  <span className="text-muted-foreground"> — GES {r.ges}</span>
                                ) : null}
                                <div className="text-xs text-muted-foreground">
                                  Respostas: {r.nPrev} → {r.nCur}
                                </div>
                              </TableCell>
                              <TableCell className="text-sm">{r.prevDim ?? "—"}</TableCell>
                              <TableCell className="text-center tabular-nums">
                                {r.prevScore ?? "—"}
                                {r.prevScore != null ? "%" : ""}
                              </TableCell>
                              <TableCell className="text-center">
                                <span
                                  className={`inline-block px-2 py-0.5 rounded text-xs font-medium ${bandCls(r.prevBand)}`}
                                >
                                  {r.prevBand ?? "—"}
                                </span>
                              </TableCell>
                              <TableCell className="text-sm">{r.curDim ?? "—"}</TableCell>
                              <TableCell className="text-center tabular-nums">
                                {r.curScore ?? "—"}
                                {r.curScore != null ? "%" : ""}
                              </TableCell>
                              <TableCell className="text-center">
                                <span
                                  className={`inline-block px-2 py-0.5 rounded text-xs font-medium ${bandCls(r.curBand)}`}
                                >
                                  {r.curBand ?? "—"}
                                </span>
                              </TableCell>
                              <TableCell>
                                <span
                                  className={`inline-block px-2 py-0.5 rounded text-xs font-medium ${sitCls}`}
                                >
                                  {r.situacao}
                                </span>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                )}
                <p className="text-xs text-muted-foreground italic">
                  Diferenças podem ocorrer em razão do recorte de respondentes, período da coleta,
                  mudanças organizacionais e percepção coletiva no momento da aplicação.
                </p>
              </CardContent>
            </Card>
          </TabsContent>
        )}

        <TabsContent value="apuracao" className="space-y-6">
          {recorteSigiloInsuficiente ? (
            <Card className="border-amber-200 bg-amber-50/40">
              <CardContent className="pt-6 text-sm space-y-1">
                <p className="font-semibold text-amber-900">
                  Recorte protegido por sigilo (&lt; 3 respostas)
                </p>
                <p className="text-xs text-amber-900/80">
                  O setor selecionado possui menos de 3 respostas válidas. Os percentuais e escores
                  quantitativos foram suprimidos para impedir identificação individual; encaminhar
                  para avaliação qualitativa em campo.
                </p>
              </CardContent>
            </Card>
          ) : copsoqIIBrGeral ? (
            <Card>
              <CardContent className="pt-6 space-y-4">
                <div>
                  <h2 className="text-lg font-semibold tracking-tight">
                    GERAL — Distribuição Coletiva COPSOQ II-Br
                  </h2>
                  <details className="text-xs text-muted-foreground mt-1">
                    <summary className="cursor-pointer hover:text-foreground">
                      Ver nota metodológica (Tabela 1 / Figura 1 — Sato et al., 2026)
                    </summary>
                    <p className="mt-1">
                      Cada trabalhador é pontuado pela soma exata dos itens da dimensão e classificado
                      individualmente em Seguro, Atenção ou Risco (Satisfação no trabalho possui apenas
                      Seguro e Risco). Sem conversão automática para P ou S.
                    </p>
                  </details>
                </div>
                <CopsoqIIBrColetivoTables apuracao={copsoqIIBrGeral} />
              </CardContent>
            </Card>
          ) : (
            <ApuracaoTabela titulo="GERAL" linhas={apuracaoGeral} />
          )}
          {fatoresProtetivosGeral.length > 0 && !recorteSigiloInsuficiente && (
            <Card>
              <CardContent className="pt-6 space-y-4">
                <div>
                  <h2 className="text-lg font-semibold tracking-tight">
                    Fatores Protetivos Percebidos
                  </h2>
                  <details className="text-xs text-muted-foreground mt-1">
                    <summary className="cursor-pointer hover:text-foreground">
                      Ver ressalva metodológica
                    </summary>
                    <p className="mt-1">{RESSALVA_FATOR_PROTETIVO}</p>
                  </details>
                </div>
                <div className="overflow-x-auto rounded-lg border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Fator protetivo percebido</TableHead>
                        <TableHead className="text-center">Favorabilidade</TableHead>
                        <TableHead className="text-center">Média (1–5)</TableHead>
                        <TableHead>Leitura descritiva</TableHead>
                        <TableHead className="text-center">Comprova controle eficaz?</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {fatoresProtetivosGeral.map((fp) => (
                        <TableRow key={fp.id}>
                          <TableCell className="font-medium text-sm">{fp.nome}</TableCell>
                          <TableCell className="text-center font-bold tabular-nums">
                            {fp.favorabilidadePct}%
                          </TableCell>
                          <TableCell className="text-center tabular-nums text-xs">
                            {fp.media1a5.toFixed(2)}
                          </TableCell>
                          <TableCell className="text-xs">{fp.nivelPercepcao}</TableCell>
                          <TableCell className="text-center text-xs text-muted-foreground">
                            Não — verificar eficácia em campo
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          )}
          {apuracaoSetores.length > 0 && (
            <Card>
              <CardContent className="pt-6 space-y-6">
                <div className="space-y-1">
                  <h2 className="text-lg font-semibold tracking-tight">Apuração por GES / Setores</h2>
                  {podeVerQualitativoSst && (
                    <p className="text-xs text-muted-foreground">
                      {AVISO_CONFIDENCIALIDADE_APURACAO_GES}
                    </p>
                  )}
                </div>
                {apuracaoSetores.map((s) => {
                  if (!podeVerQualitativoSst && gesAvaliacaoQualitativa(s.n)) {
                    return null;
                  }
                  const ind = obterIndicadoresGes(s);
                  const linhasSetor = dimensoes
                    .filter((d) => {
                      const pd = s.porDim.find((x) => x.dimId === d.id);
                      return (pd?.nResp ?? 0) > 0 && !dominioDescritivo(d.id);
                    })
                    .map((d) => {
                      const pd = s.porDim.find((x) => x.dimId === d.id);
                      const avCampo = obterAvaliacaoCampoDim(s, d.id);
                      return linhaApuracao(d, pd?.score ?? 0, pd?.nResp ?? 0, avCampo);
                    });
                  return (
                    <div key={s.setor} className="space-y-3 rounded-lg border p-4">
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <h3 className="font-bold text-primary uppercase tracking-wide text-sm">
                          {s.setor}
                        </h3>
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <Badge variant="outline">
                            Trab. cadastrados:{" "}
                            <strong className="ml-1 tabular-nums">
                              {ind.trabalhadoresCadastrados ?? "Não informado"}
                            </strong>
                          </Badge>
                          <Badge variant="secondary">
                            Resp. válidas:{" "}
                            <strong className="ml-1 tabular-nums">{ind.respostasValidas}</strong>
                          </Badge>
                          <Badge variant="outline">
                            Participação:{" "}
                            <strong className="ml-1 tabular-nums">
                              {ind.participacaoPct !== null ? `${ind.participacaoPct}%` : "A calcular"}
                            </strong>
                          </Badge>
                        </div>
                      </div>
                      {ind.alertas.length > 0 && (
                        <div className="rounded-md border border-amber-300/70 bg-amber-50/70 p-3 text-xs text-amber-950 space-y-1">
                          {ind.alertas.map((alerta) => (
                            <p key={alerta} className="leading-relaxed">
                              {alerta}
                            </p>
                          ))}
                        </div>
                      )}
                      {ind.baixaParticipacaoInterna && (
                        <p className="text-[11px] text-muted-foreground">
                          Indicador metodológico interno: participação inferior a 50% (critério
                          interno do método — não exigido pelo MTE; complementar com avaliação em
                          campo).
                        </p>
                      )}
                      {copsoqIIBrGeral && respostasPorSetorMap.has(s.setor) ? (
                        <CopsoqIIBrColetivoTables
                          apuracao={apurarColetivoCopsoqIIBrPorGes({
                            respostas: respostasPorSetorMap.get(s.setor) ?? [],
                            trabalhadoresCadastrados: ind.trabalhadoresCadastrados,
                          })}
                        />
                      ) : (
                        <ApuracaoTabelaInner linhas={linhasSetor} />
                      )}
                    </div>
                  );
                })}
                {!podeVerQualitativoSst && temSetorSigilo && (
                  <div className="rounded-lg border border-amber-200 p-4 bg-amber-50/40">
                    <p className="text-xs text-amber-900/90">
                      Existem setores/GES com número reduzido de respostas (&lt; 3) ocultos para este
                      perfil gerencial por política de confidencialidade (nomes e quantidades
                      omitidos; o acesso técnico detalhado e a complementação em campo competem ao
                      perfil técnico SST autorizado).
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="respostas">
          <RespostasTab
            setores={apuracaoSetores}
            historicasCount={pv.respostasSemVersao.length}
            dimensoes={dimensoes}
            usaCopsoqIIBr={!!copsoqIIBrGeral}
            recorteSigiloInsuficiente={recorteSigiloInsuficiente}
            podeVerQualitativoSst={podeVerQualitativoSst}
            obterIndicadoresGes={obterIndicadoresGes}
          />
        </TabsContent>

        <TabsContent value="aep">
          <Card>
            <CardContent className="pt-6 space-y-3">
              <h2 className="text-lg font-semibold tracking-tight">AEP</h2>
              <p className="text-sm text-muted-foreground">
                Relatório por setor com resultados dos GES, classificações aplicáveis e plano de ação.
                Use <strong>Exportar AEP Premium</strong> no topo para gerar o PDF.
              </p>
              <ul className="text-sm text-muted-foreground space-y-1 list-disc pl-5">
                <li>
                  Empresa selecionada: <strong className="text-foreground">{empresaNome}</strong>
                </li>
                <li>
                  Respostas no recorte:{" "}
                  <strong className="text-foreground tabular-nums">
                    {recorteSigiloInsuficiente
                      ? "< 3 (sigilo)"
                      : ocultarTotalRecorte
                        ? "Sigilo ativo"
                        : filtradas.length}
                  </strong>
                </li>
                <li>
                  GES avaliados (recorte):{" "}
                  <strong className="text-foreground tabular-nums">{apuracaoSetores.length}</strong>
                </li>
                <li>
                  Avaliações P×S confirmadas em campo:{" "}
                  <strong className="text-foreground tabular-nums">{campoAvaliacoesCount}</strong>
                  {campoAvaliacoesCount === 0 && (
                    <span className="ml-1 text-xs">
                      (enquanto 0, o PDF mantém P e P×S como &quot;Pendente em campo&quot;)
                    </span>
                  )}
                </li>
                <li>
                  Medidas aprovadas no Plano de Ação:{" "}
                  <strong className="text-foreground tabular-nums">
                    {medidasStore.acoes.filter((a) => a.status !== "cancelada").length}
                  </strong>
                </li>
              </ul>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="pgr">
          <Card>
            <CardContent className="pt-6 space-y-4">
              <h2 className="text-lg font-semibold tracking-tight">Inventário PGR</h2>
              <p className="text-sm text-muted-foreground">
                Subsídios ao Inventário de Riscos Psicossociais conforme NR-01.
              </p>
              <Button
                variant="primary"
                disabled={
                  empresaSel === ALL ||
                  (modoAgregado ? !resumoAgregadoSel?.versaoId : filtradas.length === 0)
                }
                onClick={async () => {
                  const emp = empresas.find((e) => e.codigo === empresaSel);
                  if (!emp) {
                    toast.error("Selecione uma empresa específica.");
                    return;
                  }
                  try {
                    if (modoAgregado) {
                      if (!resumoAgregadoSel) {
                        toast.error("Resumo da empresa não carregado.");
                        return;
                      }
                      await gerarPgrPdfGerencial(resumoAgregadoSel);
                    } else {
                      await gerarPgrPdf(
                        emp as any,
                        filtradas,
                        dimensoes,
                        pv.nomeVersao(pv.versaoId),
                        pv.contagem,
                        {
                          perfilTecnico: podeVerQualitativoSst,
                          avaliacoesCampo: campoRegistros?.avaliacoes,
                        },
                      );
                    }
                    toast.success("Subsídios ao PGR gerados.");
                  } catch (err) {
                    toast.error(
                      `Falha ao gerar PGR: ${err instanceof Error ? err.message : String(err)}`,
                    );
                  }
                }}
              >
                <Download className="h-4 w-4" /> Exportar Inventário PGR
              </Button>
              {empresaSel === ALL && (
                <p className="text-xs text-warning-foreground">
                  Selecione uma empresa específica para habilitar a exportação.
                </p>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="plano" className="space-y-4">
          <div className="flex items-center gap-2">
            <ClipboardList className="h-5 w-5 text-primary" />
            <h2 className="text-lg font-semibold tracking-tight">
              Plano de Ação — Controle Existente, Sugestões e Aprovação
            </h2>
          </div>
          <PlanoTab
            linhas={apuracaoSetores}
            dimensoes={dimensoes}
            podeVerQualitativoSst={podeVerQualitativoSst}
            obterIndicadoresGes={obterIndicadoresGes}
            medidasStore={medidasStore}
            onChangeMedidasStore={handleChangeMedidasStore}
            empresaId={empresaSelecionadaObj?.id ?? empresaStoreKey}
            codigoEmpresa={empresaSelecionadaObj?.codigo ?? empresaStoreKey}
            usuarioAtual={(empresaSelecionadaObj as any)?.responsavel_nome || "Responsável Técnico — SST"}
          />
        </TabsContent>

        {podeVerQualitativoSst && (
          <TabsContent value="campo">
            <AvaliacaoOcupacionalPanel
              empresaId={empresaAtivaObj?.id ?? null}
              empresaNome={empresaAtivaObj?.nome ?? "Empresa"}
              campanhaId={campanhaObj?.id ?? null}
              gesOpcoes={gesOpcoesCampo}
              responsavelPadrao={(empresaAtivaObj as any)?.responsavel_nome ?? ""}
              podeEditar={podeVerQualitativoSst}
              onRegistrosAlterados={({ dados }) => {
                if (dados) setCampoRegistros(dados);
              }}
            />
          </TabsContent>
        )}
      </Tabs>

      {/* Versão imprimível: tudo aberto */}
      <div className="hidden print:block space-y-4">
        <h1 className="text-2xl font-bold">Apuração dos Resultados</h1>
        <p className="text-sm">
          Empresa: <strong>{empresaNome}</strong> • Setor:{" "}
          <strong>{setorSel === ALL ? "Todos" : setorSel}</strong> • Respostas:{" "}
          <strong>
            {recorteSigiloInsuficiente
              ? "< 3 (sigilo)"
              : ocultarTotalRecorte
                ? "Sigilo ativo"
                : filtradas.length}
          </strong>
        </p>
        {recorteSigiloInsuficiente ? (
          <p className="text-sm">
            Setor com menos de 3 respostas válidas protegido para este perfil gerencial.
          </p>
        ) : copsoqIIBrGeral ? (
          <div className="space-y-2">
            <h2 className="font-bold text-primary uppercase tracking-wide text-sm">
              GERAL — COPSOQ II-Br (Tabela 1 / Figura 1)
            </h2>
            <CopsoqIIBrColetivoTables apuracao={copsoqIIBrGeral} />
          </div>
        ) : (
          <ApuracaoTabela titulo="GERAL" linhas={apuracaoGeral} />
        )}
        {apuracaoSetores.map((s) => {
          if (!podeVerQualitativoSst && gesAvaliacaoQualitativa(s.n)) {
            return null;
          }
          const ind = obterIndicadoresGes(s);
          const linhasSetor = dimensoes.map((d) => {
            const pd = s.porDim.find((x) => x.dimId === d.id);
            const avCampo = obterAvaliacaoCampoDim(s, d.id);
            return linhaApuracao(d, pd?.score ?? 0, pd?.nResp ?? 0, avCampo);
          });
          return (
            <div key={s.setor} className="space-y-2 mt-4">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="font-bold text-primary uppercase tracking-wide text-sm">{s.setor}</h3>
                <span className="text-xs text-muted-foreground">
                  Trab. cadastrados: {ind.trabalhadoresCadastrados ?? "Não informado"} · Resp.
                  válidas: {ind.respostasValidas} · Participação:{" "}
                  {ind.participacaoPct !== null ? `${ind.participacaoPct}%` : "A calcular"}
                </span>
              </div>
              {ind.alertas.map((alerta) => (
                <p key={alerta} className="text-xs text-amber-900">
                  {alerta}
                </p>
              ))}
              {copsoqIIBrGeral && respostasPorSetorMap.has(s.setor) ? (
                <CopsoqIIBrColetivoTables
                  apuracao={apurarColetivoCopsoqIIBrPorGes({
                    respostas: respostasPorSetorMap.get(s.setor) ?? [],
                    trabalhadoresCadastrados: ind.trabalhadoresCadastrados,
                  })}
                />
              ) : (
                <ApuracaoTabelaInner linhas={linhasSetor} />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function CopsoqIIBrColetivoTables({
  apuracao,
}: {
  apuracao: ReturnType<typeof apurarColetivoCopsoqIIBrPorGes>;
}) {
  return (
    <div className="space-y-4">
      <div className="overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Dimensão (1–19)</TableHead>
              <TableHead className="text-center">Válidos</TableHead>
              <TableHead className="text-center">Incompletos</TableHead>
              <TableHead className="text-center text-emerald-700">Seguro (%)</TableHead>
              <TableHead className="text-center text-amber-700">Atenção (%)</TableHead>
              <TableHead className="text-center text-red-700">Risco (%)</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {apuracao.distribuicaoDimensoes.map((d) => (
              <TableRow key={d.dimensaoId}>
                <TableCell className="font-medium text-sm">
                  {d.numero}. {d.titulo}
                </TableCell>
                <TableCell className="text-center text-xs tabular-nums">{d.nValidos}</TableCell>
                <TableCell className="text-center text-xs tabular-nums text-muted-foreground">
                  {d.nIncompletos}
                </TableCell>
                <TableCell className="text-center text-xs font-semibold tabular-nums text-emerald-700">
                  {d.nValidos > 0 ? `${d.pctSeguro}%` : "—"}
                </TableCell>
                <TableCell className="text-center text-xs font-semibold tabular-nums text-amber-700">
                  {!d.temCategoriaAtencao
                    ? "Não possui"
                    : d.nValidos > 0
                      ? `${d.pctAtencao}%`
                      : "—"}
                </TableCell>
                <TableCell className="text-center text-xs font-semibold tabular-nums text-red-700">
                  {d.nValidos > 0 ? `${d.pctRisco}%` : "—"}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <div className="space-y-2">
        <h3 className="text-sm font-semibold">
          Comportamentos ofensivos (itens 20–23 — registro protegido sem semáforo)
        </h3>
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Dimensão</TableHead>
                <TableHead className="text-center">Respondidos</TableHead>
                <TableHead className="text-center">Ocorrências</TableHead>
                <TableHead>Fontes de exposição relatadas</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {apuracao.comportamentosOfensivos.map((o) => {
                const fontesStr = Object.entries(o.porFonte)
                  .filter(([, q]) => q > 0)
                  .map(([k, q]) => {
                    const rot = FONTES_EXPOSICAO_OFENSIVOS.find((f) => f.id === k)?.rotulo ?? k;
                    return `${rot}: ${q}`;
                  })
                  .join(" · ");
                return (
                  <TableRow key={o.dimensaoId}>
                    <TableCell className="font-medium text-sm">
                      {o.numero}. {o.titulo}
                    </TableCell>
                    <TableCell className="text-center text-xs tabular-nums">
                      {o.nRespondidos}
                    </TableCell>
                    <TableCell className="text-center text-xs tabular-nums">
                      {o.nOcorrencias}
                      {o.percentualExposicao !== null ? ` (${o.percentualExposicao}%)` : ""}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {fontesStr || "Sem exposição relatada"}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </div>
    </div>
  );
}

function ApuracaoTabela({ titulo, linhas }: { titulo: string; linhas: ApuLinha[] }) {
  return (
    <Card className="overflow-hidden">
      <CardContent className="pt-6">
        <h3 className="font-bold text-primary uppercase tracking-wide text-sm mb-3">{titulo}</h3>
        <ApuracaoTabelaInner linhas={linhas} />
      </CardContent>
    </Card>
  );
}

function ApuracaoTabelaInner({ linhas }: { linhas: ApuLinha[] }) {
  if (linhas.every((l) => l.n === 0)) {
    return (
      <p className="text-sm text-muted-foreground py-6 text-center">Sem respostas no recorte.</p>
    );
  }
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="bg-primary text-primary-foreground">
              <Th className="w-[13%]">DOMÍNIO</Th>
              <Th className="w-[7%] text-center">
                CRITICIDADE<div className="text-[10px] font-normal opacity-80">(Etapa 1)</div>
              </Th>
              <Th className="w-[14%] text-center">
                TRIAGEM QUESTIONÁRIO<div className="text-[10px] font-normal opacity-80">(não é P×S)</div>
              </Th>
              <Th className="w-[15%]">
                AGENTE / SITUAÇÃO<div className="text-[10px] font-normal opacity-80">(Etapa 2)</div>
              </Th>
              <Th className="w-[14%]">
                FATOR A VERIFICAR<div className="text-[10px] font-normal opacity-80">(Guia MTE)</div>
              </Th>
              <Th className="w-[13%]">
                POSSÍVEL CONSEQUÊNCIA
                <div className="text-[10px] font-normal opacity-80">(ref. Guia MTE)</div>
              </Th>
              <Th className="w-[8%] text-center">
                P OCUP.<div className="text-[10px] font-normal opacity-80">(Etapa 3)</div>
              </Th>
              <Th className="w-[7%] text-center">
                S REF. / CAMPO<div className="text-[10px] font-normal opacity-80">(catálogo)</div>
              </Th>
              <Th className="w-[9%] text-center">CLASSIF. P×S</Th>
            </tr>
          </thead>
          <tbody>
            {linhas.map((l) => {
              const meta = mteParaDimensao(l.dim);
              const c = celulasApuracao(l);
              const crit = criticidadeFromScorePct(l.score);
              const pctCls = c.semRespostas ? "bg-muted text-muted-foreground" : crit.soft;
              return (
                <tr key={l.dim.id} className="border-t align-top">
                  <Td className="font-medium">{l.dim.title}</Td>
                  <Td className="text-center">
                    <span
                      className={`inline-block px-2 py-1 rounded font-bold tabular-nums ${pctCls}`}
                    >
                      {c.pct}
                    </span>
                  </Td>
                  <Td className="text-center">
                    {c.semRespostas ? (
                      <span className="text-xs text-muted-foreground">—</span>
                    ) : c.pendente ? (
                      <span className="text-xs text-muted-foreground">{c.nivel}</span>
                    ) : (
                      <span className={`inline-block px-2 py-0.5 rounded text-xs font-bold ${crit.soft}`}>
                        {rotuloTriagemQuestionario(crit.label)}
                      </span>
                    )}
                  </Td>
                  <Td className="text-muted-foreground">{meta.agente}</Td>
                  <Td className="font-medium">{meta.perigo}</Td>
                  <Td className="text-muted-foreground">{meta.consequencia}</Td>
                  <Td className="text-center text-xs text-muted-foreground">
                    {c.semRespostas || c.pendente
                      ? "—"
                      : c.p !== "—"
                        ? `P${c.p} (campo)`
                        : "A definir em campo"}
                  </Td>
                  <Td className="text-center text-xs text-muted-foreground">
                    {c.semRespostas || c.pendente
                      ? "—"
                      : c.s !== "—"
                        ? `S${c.s} (campo)`
                        : `S${c.sRef} (ref. met. — não atribuído)`}
                  </Td>
                  <Td className="text-center">
                    {c.semRespostas ? (
                      <span className="text-xs text-muted-foreground">—</span>
                    ) : l.avaliacaoOcupacionalConfirmada ? (
                      <span className={`inline-block px-2 py-1 rounded font-semibold text-xs ${l.risco.soft}`}>
                        {l.risco.nivel} — {c.nivel}
                      </span>
                    ) : (
                      <span className="inline-block px-2 py-1 rounded font-medium text-xs bg-muted text-muted-foreground">
                        {c.pendente ? c.nivel : "Pendente em campo"}
                      </span>
                    )}
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">{NOTA_TRIAGEM_PRELIMINAR}</p>
    </div>
  );
}

function Th({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <th className={`text-left text-xs font-bold uppercase tracking-wide px-3 py-2.5 ${className}`}>
      {children}
    </th>
  );
}
function Td({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <td className={`px-3 py-3 text-sm ${className}`}>{children}</td>;
}

function RespostasTab({
  setores,
  historicasCount,
  dimensoes,
  usaCopsoqIIBr = false,
  recorteSigiloInsuficiente,
  podeVerQualitativoSst,
  obterIndicadoresGes,
}: {
  setores: LinhaSetor[];
  /** Sem versão identificada: nunca pontuadas individualmente. */
  historicasCount: number;
  dimensoes: Dimension[];
  usaCopsoqIIBr?: boolean;
  recorteSigiloInsuficiente: boolean;
  podeVerQualitativoSst: boolean;
  obterIndicadoresGes: (s: LinhaSetor) => ReturnType<typeof calcularIndicadoresParticipacaoGes>;
}) {
  if (recorteSigiloInsuficiente) {
    return (
      <Card className="border-amber-200 bg-amber-50/40">
        <CardContent className="pt-6 text-sm space-y-1">
          <p className="font-semibold text-amber-900">
            Visualização bloqueada por confidencialidade gerencial (&lt; 3 respostas)
          </p>
          <p className="text-xs text-amber-900/80">
            Para este perfil gerencial, recortes com menos de 3 respondentes ficam restritos ao
            perfil técnico SST autorizado.
          </p>
        </CardContent>
      </Card>
    );
  }

  const setoresExibidos = podeVerQualitativoSst
    ? setores
    : setores.filter((s) => !gesAvaliacaoQualitativa(s.n));
  const setoresOmitidosGerencial = podeVerQualitativoSst
    ? []
    : setores.filter((s) => gesAvaliacaoQualitativa(s.n));

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="pt-6 space-y-3">
          <p className="text-xs text-muted-foreground">
            {podeVerQualitativoSst
              ? "Exibição agregada e individualizada por GES/Setor a partir de 1 resposta válida (acesso técnico SST). Nomes, cargos isolados, respostas individuais e comentários nunca são expostos."
              : "Exibição agregada por GES/Setor com pelo menos 3 respostas válidas para o perfil gerencial. Registros individuais e subgrupos por cargo não são listados para preservar o anonimato."}
          </p>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>GES / Setor</TableHead>
                  <TableHead className="text-center">Trab. cadast.</TableHead>
                  <TableHead className="text-center">Resp. válidas</TableHead>
                  <TableHead className="text-center">Participação</TableHead>
                  {!usaCopsoqIIBr &&
                    dimensoes.map((d) => (
                      <TableHead key={d.id} className="text-center text-xs">
                        {d.title.split(" ")[0]}
                      </TableHead>
                    ))}
                  {usaCopsoqIIBr && (
                    <TableHead>Classificação COPSOQ II-Br (Tabela 1)</TableHead>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {setoresExibidos.map((s) => {
                  const ind = obterIndicadoresGes(s);
                  return (
                    <TableRow key={s.setor}>
                      <TableCell className="font-medium text-sm">
                        <div>{s.setor}</div>
                        {ind.amostraReduzida && (
                          <div className="text-[11px] text-amber-800 mt-0.5">
                            Amostra reduzida: interpretar os resultados considerando a quantidade de respostas.
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="text-center text-xs font-mono">
                        {ind.trabalhadoresCadastrados ?? "—"}
                      </TableCell>
                      <TableCell className="text-center text-xs font-mono">{s.n}</TableCell>
                      <TableCell className="text-center text-xs font-mono">
                        {ind.participacaoPct !== null ? `${ind.participacaoPct}%` : "—"}
                      </TableCell>
                      {usaCopsoqIIBr ? (
                        <TableCell className="text-xs text-muted-foreground">
                          Distribuição individualizada por soma (Seguro / Atenção / Risco)
                          disponível na aba Apuração.
                        </TableCell>
                      ) : (
                        dimensoes.map((d) => {
                          const pd = s.porDim.find((x) => x.dimId === d.id);
                          if (!pd || pd.nResp === 0) {
                            return (
                              <TableCell key={d.id} className="text-center text-muted-foreground">
                                —
                              </TableCell>
                            );
                          }
                          return (
                            <TableCell key={d.id} className="text-center font-mono text-xs">
                              {pd.score}%
                            </TableCell>
                          );
                        })
                      )}
                    </TableRow>
                  );
                })}
                {setoresExibidos.length === 0 && (
                  <TableRow>
                    <TableCell
                      colSpan={usaCopsoqIIBr ? 5 : 4 + dimensoes.length}
                      className="text-center text-muted-foreground py-8"
                    >
                      {setores.length === 0 && historicasCount === 0
                        ? "Sem respostas no recorte selecionado."
                        : "Nenhum GES disponível para exibição neste perfil no recorte selecionado."}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {setoresOmitidosGerencial.length > 0 && (
        <Card className="border-amber-200 bg-amber-50/40">
          <CardContent className="pt-6 text-sm space-y-1">
            <p className="font-semibold text-amber-900">
              Setores restritos ao perfil técnico SST (&lt; 3 respostas)
            </p>
            <p className="text-xs text-amber-900/80">
              Existem setores com menos de 3 respostas ocultos para este perfil gerencial (nomes e
              quantidades omitidos; análise técnica conduzida pelo perfil SST autorizado).
            </p>
          </CardContent>
        </Card>
      )}

      {historicasCount > 0 && (
        <p className="text-xs text-muted-foreground">
          Existem registros históricos sem versão do questionário vinculada no recorte; eles não
          entram na pontuação quantitativa.
        </p>
      )}
    </div>
  );
}

function PlanoTab({
  linhas,
  dimensoes,
  podeVerQualitativoSst,
  obterIndicadoresGes,
  medidasStore,
  onChangeMedidasStore,
  empresaId,
  codigoEmpresa,
  usuarioAtual,
}: {
  linhas: LinhaSetor[];
  dimensoes: Dimension[];
  podeVerQualitativoSst: boolean;
  obterIndicadoresGes: (s: LinhaSetor) => ReturnType<typeof calcularIndicadoresParticipacaoGes>;
  medidasStore: MedidasPreventivasState;
  onChangeMedidasStore: (next: MedidasPreventivasState) => void;
  empresaId: string;
  codigoEmpresa: string;
  usuarioAtual: string;
}) {
  if (linhas.length === 0) {
    return (
      <Card>
        <CardContent className="py-12 text-center text-sm text-muted-foreground">
          Sem respostas para gerar recomendações preliminares.
        </CardContent>
      </Card>
    );
  }
  const temSigilo = linhas.some((p) => gesAvaliacaoQualitativa(p.n));
  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">
        Medidas preliminares baseadas na triagem por setor/GES; prazos e responsáveis definitivos são
        confirmados no PGR após validação em campo.
      </p>
      {!podeVerQualitativoSst && temSigilo && (
        <Card className="border-amber-200 bg-amber-50/40">
          <CardContent className="pt-6 text-xs text-amber-900/90">
            Existem setores com menos de 3 respostas restritos ao perfil técnico SST (nomes omitidos
            para este perfil gerencial; encaminhamento à avaliação em campo conduzido pelo perfil
            técnico autorizado).
          </CardContent>
        </Card>
      )}
      {linhas.map((p) => {
        if (!podeVerQualitativoSst && gesAvaliacaoQualitativa(p.n)) {
          return null;
        }
        const ind = obterIndicadoresGes(p);
        // Recomendações preliminares orientadas pela triagem de criticidade: domínios
        // descritivos ou não mapeados não geram medida ocupacional automática.
        const dims = p.porDim
          .filter((d) => d.nResp > 0)
          .map((d) => ({
            ...d,
            ...medidasDoDominio(dimRef(d.dimId, dimensoes), d.score),
            crit: criticidadeFromScorePct(d.score),
          }));
        return (
          <Card key={p.setor}>
            <CardContent className="pt-6 space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <h2 className="text-lg font-semibold">{p.setor}</h2>
                  <p className="text-xs text-muted-foreground">
                    Trab. cadastrados: {ind.trabalhadoresCadastrados ?? "Não informado"} · Resp.
                    válidas: {ind.respostasValidas} · Participação:{" "}
                    {ind.participacaoPct !== null ? `${ind.participacaoPct}%` : "A calcular"}
                  </p>
                </div>
              </div>
              {ind.alertas.length > 0 && (
                <div className="rounded-md border border-amber-300/70 bg-amber-50/70 p-3 text-xs text-amber-950 space-y-1">
                  {ind.alertas.map((alerta) => (
                    <p key={alerta}>{alerta}</p>
                  ))}
                </div>
              )}
              {dims.length === 0 ? (
                <p className="mt-4 text-sm text-muted-foreground">
                  Nenhum domínio com recomendação preliminar neste setor.
                </p>
              ) : (
                <Accordion type="multiple" className="mt-4">
                  {dims.map((d) => {
                    const acoes = d.acoes;
                    return (
                      <AccordionItem key={d.dimId} value={d.dimId}>
                        <AccordionTrigger>
                          <div className="flex items-center justify-between flex-1 pr-3">
                            <span className="text-left font-medium">{d.dimTitle}</span>
                            <div className="flex items-center gap-2 text-xs">
                              <span className="text-muted-foreground tabular-nums">{d.score}%</span>
                              <span
                                className={`px-2 py-0.5 rounded-full font-medium ${
                                  !d.enquadrado ? d.risco.soft : d.crit.soft
                                }`}
                              >
                                {!d.enquadrado
                                  ? rotuloSemClassificacao(dimRef(d.dimId, dimensoes))
                                  : `${rotuloTriagemQuestionario(d.crit.label)} — P×S pendente em campo`}
                              </span>
                            </div>
                          </div>
                        </AccordionTrigger>
                        <AccordionContent>
                          <SugestoesPlanoAcaoPanel
                            store={medidasStore}
                            onChangeStore={onChangeMedidasStore}
                            empresaId={empresaId}
                            codigoEmpresa={codigoEmpresa}
                            setor={p.setor}
                            ges={p.ges ?? p.setor}
                            dominioId={d.dimId}
                            dominioTitulo={d.dimTitle}
                            scorePct={d.score}
                            nRespostas={d.nResp}
                            fatorRisco={mteParaDim(d.dimId).perigo || d.dimTitle}
                            ehDescritivo={dominioDescritivo(d.dimId)}
                            podeEditarSst={podeVerQualitativoSst}
                            usuarioAtual={usuarioAtual}
                          />
                        </AccordionContent>
                      </AccordionItem>
                    );
                  })}
                </Accordion>
              )}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
