import { parseFormattedText, type TextPart } from "./formatted-text"

export const categories = [
  ["politica", "Política"],
  ["economia", "Economia"],
  ["esportes", "Esportes"],
  ["saude", "Saúde"],
  ["educacao", "Educação"],
  ["seguranca", "Segurança"],
  ["cultura", "Cultura"],
  ["tecnologia", "Tecnologia"],
  ["previsao-do-tempo", "Previsão do tempo"],
  ["outros", "Outros"],
] as const
export const blockTypes = [
  ["fala", "Fala"],
  ["retranca", "Retranca"],
  ["vinheta", "Vinheta"],
  ["pausa", "Pausa"],
  ["orientacao", "Orientação"],
] as const
export type BlockType = typeof blockTypes[number][0]
export interface ScriptBlock {
  readonly ordem: number
  readonly texto: string
  readonly tipo: BlockType
}
export interface ScriptDraft {
  readonly title: string
  readonly category: string
  readonly blocks: ReadonlyArray<ScriptBlock>
}
export interface Script extends ScriptDraft {
  readonly id: string
  readonly content: string
  readonly status: string
  readonly createdAt: string
  readonly updatedAt: string
}
// Marks a retranca (story slug) line inside the presentation content. It is a
// private-use character, so it never comes from text typed by the user.
export const retrancaMarker = "\uE000"

export interface ScriptSection {
  readonly label: string
  // Index of the first word of the section, and of the line it starts at.
  readonly start: number
  readonly line: number
}

// Removes retranca lines, for previews and plain-text uses of the content.
export function withoutRetrancas(content: string): string {
  return content
    .split("\n")
    .filter((line) => !line.startsWith(retrancaMarker))
    .join("\n")
}

export interface ScriptWord {
  readonly text: string
  readonly index: number
  readonly parts: ReadonlyArray<TextPart>
}

export function createReaderScript(content: string) {
  let wordOffset = 0
  const lines: Array<ReadonlyArray<ScriptWord>> = []
  const sections: ScriptSection[] = []
  let words: ScriptWord[] = []
  let parts: TextPart[] = []
  const flushWord = () => {
    if (parts.length) words.push({ text: parts.map(part => part.text).join(""), index: wordOffset++, parts })
    parts = []
  }
  const flushLine = () => {
    flushWord()
    if (words.length) lines.push(words)
    words = []
  }
  // Retranca lines split the content into chunks; they are labels, not words,
  // so speech alignment never tries to match them.
  const chunks: string[] = [""]
  for (const line of content.split(/\r?\n/)) {
    if (line.startsWith(retrancaMarker)) {
      const label = line.slice(retrancaMarker.length).trim()
      if (label) chunks.push(retrancaMarker + label, "")
    } else chunks[chunks.length - 1] += line + "\n"
  }
  for (const chunk of chunks) {
    if (chunk.startsWith(retrancaMarker)) {
      flushLine()
      const section = {
        label: chunk.slice(retrancaMarker.length),
        start: wordOffset,
        line: lines.length,
      }
      // Two consecutive retrancas: the later one replaces the empty one.
      if (sections.at(-1)?.start === wordOffset) sections.pop()
      sections.push(section)
      continue
    }
    // Parse before splitting lines so a formatted selection can span paragraphs.
    for (const part of parseFormattedText(chunk)) {
      for (const token of part.text.split(/(\r\n|[\r\n]|[^\S\r\n]+)/)) {
        if (/[\r\n]/.test(token)) flushLine()
        else if (/\s/.test(token)) flushWord()
        else if (token) parts.push({ ...part, text: token })
      }
    }
    flushLine()
  }
  flushLine()
  return { lines, totalWords: wordOffset, sections }
}

// The retranca in effect at a word: the last section that started at or before it.
export function sectionAt(
  sections: ReadonlyArray<ScriptSection>,
  wordIndex: number,
): ScriptSection | null {
  let found: ScriptSection | null = null
  for (const section of sections) {
    if (section.start <= wordIndex) found = section
    else break
  }
  return found
}

export function fromApiScript(value: unknown): Script {
  if (!value || typeof value !== "object")
    throw new Error("Roteiro inválido recebido do servidor.")
  const v = value as Record<string, unknown>
  if (
    typeof v["_id"] !== "string" ||
    !/^[a-f\d]{24}$/i.test(v["_id"]) ||
    typeof v["titulo"] !== "string" ||
    typeof v["categoria"] !== "string" ||
    !Array.isArray(v["blocos"]) ||
    !v["blocos"].length ||
    typeof v["createdAt"] !== "string" ||
    !Number.isFinite(Date.parse(v["createdAt"])) ||
    typeof v["updatedAt"] !== "string" ||
    !Number.isFinite(Date.parse(v["updatedAt"]))
  )
    throw new Error("O roteiro recebido do servidor está incompleto.")
  const blocks: ScriptBlock[] = v["blocos"]
    .map((block: unknown) => {
      if (!block || typeof block !== "object")
        throw new Error("Bloco inválido.")
      const b = block as Record<string, unknown>
      if (
        typeof b["texto"] !== "string" ||
        !Number.isFinite(b["ordem"]) ||
        typeof b["tipo"] !== "string" ||
        !blockTypes.some(([type]) => type === b["tipo"])
      )
        throw new Error("Bloco inválido recebido do servidor.")
      return {
        ordem: Number(b["ordem"]),
        texto: b["texto"],
        tipo: b["tipo"] as BlockType,
      }
    })
    .sort((a, b) => a.ordem - b.ordem)
  return {
    id: v["_id"],
    title: v["titulo"],
    category: v["categoria"],
    blocks,
    content: presentationContent(blocks, v["categoria"]),
    status: typeof v["status"] === "string" ? v["status"] : "rascunho",
    createdAt: v["createdAt"],
    updatedAt: v["updatedAt"],
  }
}
// Speech blocks plus retranca lines. Without any retranca block, the script
// category becomes the retranca, so a label is always shown.
function presentationContent(
  blocks: ReadonlyArray<ScriptBlock>,
  category: string,
): string {
  const used = blocks.filter((b) => b.tipo === "fala" || b.tipo === "retranca")
  const hasRetranca = used.some((b) => b.tipo === "retranca")
  const fallback = categories.find(([key]) => key === category)?.[1]
  const parts = used.map((b) =>
    b.tipo === "retranca"
      ? retrancaMarker + b.texto.replace(/\s+/g, " ").trim()
      : b.texto,
  )
  if (!hasRetranca && fallback && parts.length)
    parts.unshift(retrancaMarker + fallback)
  return parts.join("\n\n")
}

export function toApiDraft(draft: ScriptDraft) {
  const title = draft.title.trim()
  if (title.length < 3 || title.length > 160)
    throw new Error("O título deve ter entre 3 e 160 caracteres.")
  if (!categories.some(([key]) => key === draft.category))
    throw new Error("Selecione uma categoria.")
  if (!draft.blocks.length) throw new Error("Adicione pelo menos um bloco.")
  const blocks = draft.blocks.map((b, i) => {
    if (
      !b.texto.trim() ||
      b.texto.length > 5000 ||
      !blockTypes.some(([type]) => type === b.tipo)
    )
      throw new Error(
        `Confira o texto e o tipo do bloco ${i + 1}. O limite é de 5.000 caracteres.`,
      )
    return { ordem: i + 1, texto: b.texto.trim(), tipo: b.tipo }
  })
  return { titulo: title, categoria: draft.category, blocos: blocks }
}
