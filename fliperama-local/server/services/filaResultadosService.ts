import { mkdir, readdir, readFile, rename, rm, stat } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { gravarArquivoAtomico } from '../utils/arquivos'
import { extrairMetricasDefinidas } from '../utils/metricas'

function obterPastaFila() {
  return './data/fila'
}

function obterPastaEnviadas() {
  return './data/enviadas'
}

function obterPastaRejeitadas() {
  return './data/rejeitadas'
}

function caminhoArquivoFila(id: string) {
  return path.join(obterPastaFila(), `${id}.json`)
}

function caminhoArquivoEnviada(id: string) {
  return path.join(obterPastaEnviadas(), `${id}.json`)
}

function caminhoArquivoRejeitada(id: string) {
  return path.join(obterPastaRejeitadas(), `${id}.json`)
}

export type MotivoRejeicao = {
  httpStatus: number
  codigo: string
  erro: string
}

export type ResultadoPartida = {
  id: string
  matricula: string
  apelido: string
  jogoId: string
  pontuacao: number
  avaliacao: number
  jogadoEm?: string
  duracao_s?: number
  acertos?: number
  erros?: number
  tema?: string
  tentativas?: number
  proximaTentativaEm?: string
  ultimoErro?: string
}

export type PartidaRejeitada = ResultadoPartida & {
  rejeicao: MotivoRejeicao & {
    rejeitadoEm: string
  }
}

export async function prepararFilaResultados() {
  await mkdir(obterPastaFila(), { recursive: true })
  await mkdir(obterPastaEnviadas(), { recursive: true })
  await mkdir(obterPastaRejeitadas(), { recursive: true })
}

async function lerArquivosJsonDaPasta<T extends { id: string }>(
  pasta: string,
  rotulo: string
): Promise<T[]> {
  let entradas: string[]
  try {
    entradas = await readdir(pasta)
  } catch (erro: unknown) {
    if ((erro as NodeJS.ErrnoException).code === 'ENOENT') {
      return []
    }
    throw erro
  }

  const resultados: T[] = []

  for (const entrada of entradas) {
    if (!entrada.endsWith('.json')) {
      continue
    }

    const caminhoArquivo = path.join(pasta, entrada)
    try {
      const conteudo = await readFile(caminhoArquivo, 'utf-8')
      const parsed = JSON.parse(conteudo)
      if (parsed && typeof parsed === 'object' && typeof parsed.id === 'string') {
        resultados.push(parsed as T)
      } else {
        console.warn(`Arquivo inválido na ${rotulo}: ${entrada}`)
      }
    } catch {
      console.warn(`Erro ao ler arquivo da ${rotulo}: ${entrada}`)
    }
  }

  return resultados
}

export async function buscarFilaResultados() {
  const resultados = await lerArquivosJsonDaPasta<ResultadoPartida>(
    obterPastaFila(),
    'fila de resultados'
  )

  resultados.sort((a, b) => {
    const tempoA = a.jogadoEm || ''
    const tempoB = b.jogadoEm || ''
    if (tempoA !== tempoB) {
      return tempoA.localeCompare(tempoB)
    }
    return a.id.localeCompare(b.id)
  })

  return resultados
}

export async function buscarRejeitadas(): Promise<PartidaRejeitada[]> {
  return lerArquivosJsonDaPasta<PartidaRejeitada>(
    obterPastaRejeitadas(),
    'pasta de rejeitadas'
  )
}

export async function removerResultado(id: string) {
  const pastaEnviadas = obterPastaEnviadas()

  const caminhoOrigem = caminhoArquivoFila(id)
  const caminhoDestino = caminhoArquivoEnviada(id)

  try {
    await stat(caminhoOrigem)
  } catch (erro: unknown) {
    if ((erro as NodeJS.ErrnoException).code === 'ENOENT') {
      return
    }
    throw erro
  }

  await mkdir(pastaEnviadas, { recursive: true })

  let jaExisteEmEnviadas = false
  try {
    await stat(caminhoDestino)
    jaExisteEmEnviadas = true
  } catch (erro: unknown) {
    if ((erro as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw erro
    }
  }

  if (jaExisteEmEnviadas) {
    await rm(caminhoOrigem, { force: true })
  } else {
    await rename(caminhoOrigem, caminhoDestino)
  }
}

async function lerRegistroFila(id: string): Promise<ResultadoPartida | null> {
  try {
    const conteudo = await readFile(caminhoArquivoFila(id), 'utf-8')
    return JSON.parse(conteudo) as ResultadoPartida
  } catch (erro: unknown) {
    if ((erro as NodeJS.ErrnoException).code === 'ENOENT') {
      return null
    }
    throw erro
  }
}

export async function moverResultadoParaRejeitadas(
  id: string,
  motivo: MotivoRejeicao
): Promise<void> {
  const registro = await lerRegistroFila(id)
  if (!registro) return

  const rejeitada: PartidaRejeitada = {
    ...registro,
    rejeicao: {
      ...motivo,
      rejeitadoEm: new Date().toISOString(),
    },
  }

  await mkdir(obterPastaRejeitadas(), { recursive: true })
  await gravarArquivoAtomico(
    caminhoArquivoRejeitada(id),
    JSON.stringify(rejeitada, null, 2)
  )
  await rm(caminhoArquivoFila(id), { force: true })
}

export async function registrarTentativaFalha(
  id: string,
  tentativas: number,
  proximaTentativaEm: string,
  ultimoErro: string
): Promise<void> {
  const registro = await lerRegistroFila(id)
  if (!registro) return

  const atualizado: ResultadoPartida = {
    ...registro,
    tentativas,
    proximaTentativaEm,
    ultimoErro,
  }

  await gravarArquivoAtomico(
    caminhoArquivoFila(id),
    JSON.stringify(atualizado, null, 2)
  )
}

export async function adicionarResultado(
  resultado: Omit<ResultadoPartida, 'id' | 'jogadoEm'>
) {
  const pastaFila = obterPastaFila()
  await mkdir(pastaFila, { recursive: true })

  const id = randomUUID()
  const novoResultado: ResultadoPartida = {
    id,
    matricula: resultado.matricula,
    apelido: resultado.apelido,
    jogoId: resultado.jogoId,
    pontuacao: resultado.pontuacao,
    avaliacao: resultado.avaliacao,
    jogadoEm: new Date().toISOString(),
    ...extrairMetricasDefinidas(resultado),
  }

  const caminhoDestino = caminhoArquivoFila(id)
  await gravarArquivoAtomico(
    caminhoDestino,
    JSON.stringify(novoResultado, null, 2)
  )

  return novoResultado
}
