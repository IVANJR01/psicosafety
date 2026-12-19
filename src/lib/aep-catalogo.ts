/**
 * Banco oficial de 20 itens do questionário enxuto e o enquadramento de cada
 * um num perigo do Guia MTE (2025), com a severidade S fixa por item.
 *
 * Mesmas regras da planilha "modelo_calculo_psicosafety_aep.xlsx":
 *   criticidade (direta)    = (média − 1) / 4 × 100
 *   criticidade (invertida) = (5 − média) / 4 × 100
 *   P: 0–20% → 1 · 21–40% → 2 · 41–60% → 3 · 61–80% → 4 · 81–100% → 5
 *   R = P × S. Plano de ação só com R ≥ 9.
 *
 * Fica FORA do risco: Saúde e bem-estar (sintomas, não perigo), satisfação
 * geral (indicador global) e "canal seguro" (medida de proteção, não perigo).
 */

import { dimensaoCanonica } from "@/lib/risco-matriz";

export type Sentido = "direta" | "invertida";

export type Perigo =
  | "Excesso de demandas no trabalho (sobrecarga)"
  | "Baixa clareza de papel/função"
  | "Trabalho em condições de difícil comunicação"
  | "Baixo controle no trabalho/Falta de autonomia"
  | "Má gestão de mudanças organizacionais"
  | "Falta de suporte/apoio no trabalho"
  | "Más relacionamentos no local de trabalho"
  | "Baixa justiça organizacional"
  | "Baixas recompensas e reconhecimento"
  | "Assédio de qualquer natureza no trabalho"
  | "Eventos violentos ou traumáticos";

export type ItemCatalogo = {
  codigo: string;
  dominio: string;
  texto: string;
  sentido: Sentido;
  perigo: Perigo;
  /** Detalhe do perigo mostrado como indício (ex.: "ritmo acelerado"). */
  indicio: string;
  s: 1 | 2 | 3 | 4 | 5;
};

export const DOMINIO_TITULO: Record<string, string> = {
  demandas: "Demandas no trabalho",
  organizacao: "Organização e conteúdo",
  relacoes: "Relações e liderança",
  interface: "Interface trabalho-vida",
  ofensivos: "Comportamentos ofensivos",
};

export const CATALOGO_20: readonly ItemCatalogo[] = [
  // 1. Demandas (diretas, S4)
  {
    codigo: "d1",
    dominio: "demandas",
    sentido: "direta",
    s: 4,
    perigo: "Excesso de demandas no trabalho (sobrecarga)",
    indicio: "sobrecarga",
    texto: "A sua carga de trabalho se acumula porque você não consegue dar conta?",
  },
  {
    codigo: "d2",
    dominio: "demandas",
    sentido: "direta",
    s: 4,
    perigo: "Excesso de demandas no trabalho (sobrecarga)",
    indicio: "ritmo acelerado",
    texto: "Você tem que trabalhar muito rapidamente?",
  },
  {
    codigo: "d3",
    dominio: "demandas",
    sentido: "direta",
    s: 4,
    perigo: "Excesso de demandas no trabalho (sobrecarga)",
    indicio: "sobrecarga emocional",
    texto: "Seu trabalho exige que você esconda os seus sentimentos?",
  },
  {
    codigo: "d4",
    dominio: "demandas",
    sentido: "direta",
    s: 4,
    perigo: "Excesso de demandas no trabalho (sobrecarga)",
    indicio: "sobrecarga emocional",
    texto: "Seu trabalho é emocionalmente desgastante?",
  },
  // 2. Organização e conteúdo (invertidas, S3)
  {
    codigo: "o1",
    dominio: "organizacao",
    sentido: "invertida",
    s: 3,
    perigo: "Baixa clareza de papel/função",
    indicio: "clareza do que é esperado",
    texto: "Você sabe exatamente o que é esperado de você no trabalho?",
  },
  {
    codigo: "o2",
    dominio: "organizacao",
    sentido: "invertida",
    s: 3,
    perigo: "Trabalho em condições de difícil comunicação",
    indicio: "informação com antecedência",
    texto: "Você recebe com antecedência as informações necessárias para fazer bem o seu trabalho?",
  },
  {
    codigo: "o3",
    dominio: "organizacao",
    sentido: "invertida",
    s: 3,
    perigo: "Baixo controle no trabalho/Falta de autonomia",
    indicio: "autonomia sobre a atividade",
    texto: "Você tem influência/autonomia sobre como realizar suas atividades?",
  },
  {
    codigo: "o4",
    dominio: "organizacao",
    sentido: "invertida",
    s: 3,
    perigo: "Baixo controle no trabalho/Falta de autonomia",
    indicio: "decidir a pausa",
    texto: "Você pode decidir quando fazer uma pausa?",
  },
  {
    codigo: "o5",
    dominio: "organizacao",
    sentido: "invertida",
    s: 3,
    perigo: "Má gestão de mudanças organizacionais",
    indicio: "informado e ouvido nas mudanças",
    texto: "Quando há mudanças no trabalho, você é informado e ouvido com antecedência?",
  },
  // 3. Relações e liderança (invertidas)
  {
    codigo: "r1",
    dominio: "relacoes",
    sentido: "invertida",
    s: 3,
    perigo: "Falta de suporte/apoio no trabalho",
    indicio: "apoio dos colegas",
    texto: "Você recebe ajuda e apoio dos seus colegas quando precisa?",
  },
  {
    codigo: "r2",
    dominio: "relacoes",
    sentido: "invertida",
    s: 3,
    perigo: "Falta de suporte/apoio no trabalho",
    indicio: "apoio da chefia",
    texto: "Você recebe apoio da sua chefia imediata?",
  },
  {
    codigo: "r3",
    dominio: "relacoes",
    sentido: "invertida",
    s: 3,
    perigo: "Trabalho em condições de difícil comunicação",
    indicio: "comunicação com a liderança",
    texto: "Existe boa comunicação entre liderança e trabalhadores?",
  },
  {
    codigo: "r4",
    dominio: "relacoes",
    sentido: "invertida",
    s: 3,
    perigo: "Baixa justiça organizacional",
    indicio: "conflitos tratados com justiça",
    texto: "Os conflitos são tratados de forma justa?",
  },
  {
    codigo: "r5",
    dominio: "relacoes",
    sentido: "invertida",
    s: 4,
    perigo: "Más relacionamentos no local de trabalho",
    indicio: "respeito no ambiente",
    texto: "Você se sente respeitado no ambiente de trabalho?",
  },
  {
    codigo: "r6",
    dominio: "relacoes",
    sentido: "invertida",
    s: 3,
    perigo: "Baixas recompensas e reconhecimento",
    indicio: "reconhecimento",
    texto: "Você sente que seu trabalho é reconhecido e valorizado?",
  },
  // 4. Interface trabalho-vida (diretas, S4)
  {
    codigo: "i1",
    dominio: "interface",
    sentido: "direta",
    s: 4,
    perigo: "Excesso de demandas no trabalho (sobrecarga)",
    indicio: "conflito trabalho–vida (energia)",
    texto: "Você sente que o trabalho consome energia que faria falta para a vida pessoal?",
  },
  {
    codigo: "i2",
    dominio: "interface",
    sentido: "direta",
    s: 4,
    perigo: "Excesso de demandas no trabalho (sobrecarga)",
    indicio: "conflito trabalho–vida (tempo)",
    texto: "Você sente que o trabalho exige tempo que faria falta para a vida pessoal?",
  },
  // 5. Comportamentos ofensivos (diretas)
  {
    codigo: "of1",
    dominio: "ofensivos",
    sentido: "direta",
    s: 4,
    perigo: "Assédio de qualquer natureza no trabalho",
    indicio: "humilhação / assédio moral",
    texto: "Você sofreu humilhação, constrangimento ou assédio moral no trabalho?",
  },
  {
    codigo: "of2",
    dominio: "ofensivos",
    sentido: "direta",
    s: 5,
    perigo: "Assédio de qualquer natureza no trabalho",
    indicio: "discriminação / assédio sexual",
    texto: "Você sofreu comentários ofensivos, discriminação ou assédio sexual no trabalho?",
  },
  {
    codigo: "of3",
    dominio: "ofensivos",
    sentido: "direta",
    s: 5,
    perigo: "Eventos violentos ou traumáticos",
    indicio: "ameaça / violência física",
    texto: "Você sofreu ameaça, intimidação ou violência física no trabalho?",
  },
];

/**
 * Possíveis lesões ou agravos, por perigo: texto LITERAL da coluna
 * "Consequências" do Guia MTE (2025), o mesmo de `MTE_MAPA` em
 * `exports/aep-data.ts` (um teste garante que os dois não divergem).
 *
 * Critério único: DORT aparece onde o Guia o lista (sobrecarga, baixo
 * controle e má gestão de mudanças), em todo GES com esse perigo, sem
 * depender de qual item puxou a nota. A S continua vindo do item (escala
 * psicológica); DORT é avaliado na parte ergonômica da NR-17.
 */
/** Agravos de "Eventos violentos ou traumáticos" (Guia: "Transtorno mental"). */
export const AGRAVO_EVENTOS_VIOLENTOS = "Lesões físicas traumáticas; Transtorno mental";

export const AGRAVOS: Record<Perigo, string> = {
  "Excesso de demandas no trabalho (sobrecarga)": "Transtorno mental; DORT",
  "Baixa clareza de papel/função": "Transtorno mental",
  "Trabalho em condições de difícil comunicação": "Transtorno mental",
  "Baixo controle no trabalho/Falta de autonomia": "Transtorno mental; DORT",
  "Má gestão de mudanças organizacionais": "Transtorno mental; DORT",
  "Falta de suporte/apoio no trabalho": "Transtorno mental",
  "Más relacionamentos no local de trabalho": "Transtorno mental",
  "Baixa justiça organizacional": "Transtorno mental",
  "Baixas recompensas e reconhecimento": "Transtorno mental",
  "Assédio de qualquer natureza no trabalho": "Transtorno mental",
  // Única exceção ao texto literal do Guia (decisão do responsável técnico):
  // ameaça e violência física têm risco físico direto além do psíquico.
  "Eventos violentos ou traumáticos": AGRAVO_EVENTOS_VIOLENTOS,
};

/** Itens que medem sintoma, satisfação global ou medida de proteção: fora do risco. */
export function itemForaDoRisco(dominio: string, texto: string): boolean {
  const t = normalizar(texto);
  if (dominio === "saude") return true;
  if (/satisfeit[oa].*trabalho/.test(t)) return true;
  if (/canal\s+(seguro|de\s+denuncia|confidencial)/.test(t)) return true;
  return false;
}

export function normalizar(t: string): string {
  return (t || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const PORTEXTO = new Map(CATALOGO_20.map((i) => [normalizar(i.texto), i]));

/**
 * Variações de texto de versões anteriores. O CÓDIGO não serve para enquadrar:
 * ele muda de significado entre versões (o "o1" antigo media autonomia; o novo
 * mede clareza de papel). Só o texto diz o que a pergunta mede.
 */
const POR_PALAVRA_CHAVE: Array<[RegExp, string]> = [
  [/carga de trabalho.*acumula/, "d1"],
  [/trabalhar muito rapid/, "d2"],
  [/escond.*sentiment/, "d3"],
  [/emocionalmente desgast/, "d4"],
  [/sabe exatamente o que .*espera/, "o1"],
  [/antecedencia.*informac/, "o2"],
  [/(influencia|autonomia).*(trabalho|atividade|faz)/, "o3"],
  [/decidir quando fazer uma pausa/, "o4"],
  [/mudanc.*(informad|ouvid)/, "o5"],
  [/apoio.*colegas|ajuda.*colegas/, "r1"],
  [/chefia.*(apoio|bem estar)|apoio.*chefia/, "r2"],
  [/comunicac.*(lideranc|chefia)/, "r3"],
  [/conflitos.*just/, "r4"],
  [/respeitad/, "r5"],
  [/(reconhecid|valorizad)/, "r6"],
  [/energia.*vida pessoal/, "i1"],
  [/tempo.*vida pessoal/, "i2"],
];

/**
 * Enquadra uma pergunta de QUALQUER versão do questionário no catálogo:
 * 1) pelo texto exato (versão nova ou texto igual em versão antiga);
 * 2) por palavra-chave do texto (variações de redação de versões antigas);
 * 3) comportamentos ofensivos antigos, pelo tipo de ocorrência.
 * Código, domínio e sentido (direta/invertida) vêm SEMPRE da pergunta
 * aplicada, também no casamento por texto exato: a mesma frase pode ter outro
 * código ou outra escala numa versão anterior. Sem `reverse` informado, vale
 * o sentido do catálogo.
 * Sem enquadramento → `null`: a pergunta não entra no risco e o relatório
 * informa quantas ficaram de fora.
 */
export function enquadrarItem(
  dominio: string,
  q: { id: string; text: string; reverse?: boolean },
): ItemCatalogo | null {
  if (itemForaDoRisco(dominio, q.text)) return null;
  // Domínio da pergunta aplicada, no nome canônico (aliases como "exigencias").
  dominio = dimensaoCanonica(dominio) ?? dominio;
  const t = normalizar(q.text);
  const porTexto = PORTEXTO.get(t);
  if (porTexto) {
    const sentido: Sentido =
      q.reverse === undefined ? porTexto.sentido : q.reverse ? "invertida" : "direta";
    return { ...porTexto, codigo: q.id, dominio, sentido };
  }

  const sentido: Sentido = q.reverse ? "invertida" : "direta";
  for (const [re, codigo] of POR_PALAVRA_CHAVE) {
    if (re.test(t)) {
      const base = CATALOGO_20.find((i) => i.codigo === codigo)!;
      return { ...base, codigo: q.id, dominio, texto: q.text, sentido };
    }
  }
  if (dominio === "ofensivos") {
    const base = { codigo: q.id, dominio, texto: q.text, sentido: "direta" as const };
    if (/violencia|ameac|intimid|agress/.test(t))
      return {
        ...base,
        perigo: "Eventos violentos ou traumáticos",
        indicio: "ameaça / violência",
        s: 5,
      };
    if (/sexual|discrimin/.test(t))
      return {
        ...base,
        perigo: "Assédio de qualquer natureza no trabalho",
        indicio: "assédio sexual / discriminação",
        s: 5,
      };
    if (/humilh|ridicul|constrang|assedio|moral|persegu/.test(t))
      return {
        ...base,
        perigo: "Assédio de qualquer natureza no trabalho",
        indicio: "humilhação / assédio moral",
        s: 4,
      };
  }
  return null;
}
