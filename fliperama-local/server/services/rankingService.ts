import { appendFile, mkdir, readFile } from 'node:fs/promises'
import { gravarArquivoAtomico } from '../utils/arquivos'
import { fetchComTimeout } from '../utils/http'
import { extrairMetricasDefinidas } from '../utils/metricas'
import { obterConfiguracaoG1 } from './configService'
import { normalizarJogoId } from './envioResultadosService'
import type { ResultadoPartida } from './filaResultadosService'

const ARQUIVO_HISTORICO = './data/partidas.jsonl'
const ARQUIVO_RANKING_OFICIAL = './data/ranking-oficial.json'

export type RegistroHistoricoPartida = {
  id_partida: string
  jogo: string
  jogador: string
  pontos: number
  jogado_em: string
  duracao_s?: number
  acertos?: number
  erros?: number
  tema?: string
}

export type EntradaRanking = {
  posicao: number
  apelido: string
  pontos: number
  jogado_em: string
  origem: 'oficial' | 'local'
}

export type CacheRankingOficial = {
  sincronizadoEm: string | null
  online: boolean
  porJogo: Record<string, EntradaRanking[]>
}

export type RankingJogoResposta = {
  jogoId: string
  origem: 'oficial' | 'local'
  sincronizadoEm: string | null
  entradas: EntradaRanking[]
}

function normalizarApelido(apelido: string): string {
  return apelido.trim().toUpperCase().slice(0, 9) || 'ANON'
}

/**
 * Acrescenta uma partida concluída ao histórico local append-only sem matrícula.
 */
export async function registrarPartidaNoHistorico(
  partida: ResultadoPartida
): Promise<void> {
  await mkdir('./data', { recursive: true })

  const registro: RegistroHistoricoPartida = {
    id_partida: partida.id,
    jogo: normalizarJogoId(partida.jogoId),
    jogador: normalizarApelido(partida.apelido),
    pontos: partida.pontuacao,
    jogado_em: partida.jogadoEm ?? new Date().toISOString(),
    ...extrairMetricasDefinidas(partida),
  }

  await appendFile(ARQUIVO_HISTORICO, `${JSON.stringify(registro)}\n`, 'utf-8')
}

/**
 * Lê todas as linhas válidas do histórico local em disco, tolerando linha corrompida.
 */
export async function lerHistoricoPartidas(): Promise<RegistroHistoricoPartida[]> {
  let conteudo: string
  try {
    conteudo = await readFile(ARQUIVO_HISTORICO, 'utf-8')
  } catch (erro: unknown) {
    if ((erro as NodeJS.ErrnoException).code === 'ENOENT') {
      return []
    }
    throw erro
  }

  const registros: RegistroHistoricoPartida[] = []
  for (const [indice, linha] of conteudo.split('\n').entries()) {
    const limpa = linha.trim()
    if (!limpa) continue

    try {
      const parsed = JSON.parse(limpa) as Partial<RegistroHistoricoPartida>
      if (
        parsed &&
        typeof parsed.id_partida === 'string' &&
        typeof parsed.jogo === 'string' &&
        typeof parsed.jogador === 'string' &&
        typeof parsed.pontos === 'number'
      ) {
        registros.push({
          id_partida: parsed.id_partida,
          jogo: parsed.jogo,
          jogador: normalizarApelido(parsed.jogador),
          pontos: parsed.pontos,
          jogado_em: typeof parsed.jogado_em === 'string' ? parsed.jogado_em : '',
          ...(typeof parsed.duracao_s === 'number' ? { duracao_s: parsed.duracao_s } : {}),
          ...(typeof parsed.acertos === 'number' ? { acertos: parsed.acertos } : {}),
          ...(typeof parsed.erros === 'number' ? { erros: parsed.erros } : {}),
          ...(typeof parsed.tema === 'string' ? { tema: parsed.tema } : {}),
        })
      }
    } catch {
      console.warn(`Linha corrompida ignorada em ${ARQUIVO_HISTORICO} (linha ${indice + 1}).`)
    }
  }

  return registros
}

async function lerCacheRankingOficial(): Promise<CacheRankingOficial> {
  try {
    const conteudo = await readFile(ARQUIVO_RANKING_OFICIAL, 'utf-8')
    const parsed = JSON.parse(conteudo) as Partial<CacheRankingOficial>
    return {
      sincronizadoEm: typeof parsed.sincronizadoEm === 'string' ? parsed.sincronizadoEm : null,
      online: Boolean(parsed.online),
      porJogo: parsed.porJogo && typeof parsed.porJogo === 'object' ? parsed.porJogo : {},
    }
  } catch (erro: unknown) {
    if ((erro as NodeJS.ErrnoException).code === 'ENOENT') {
      return { sincronizadoEm: null, online: false, porJogo: {} }
    }
    throw erro
  }
}

async function gravarCacheOffline(cacheAnterior: CacheRankingOficial): Promise<CacheRankingOficial> {
  const offline: CacheRankingOficial = {
    sincronizadoEm: cacheAnterior.sincronizadoEm,
    online: false,
    porJogo: cacheAnterior.porJogo,
  }
  await gravarArquivoAtomico(ARQUIVO_RANKING_OFICIAL, JSON.stringify(offline, null, 2))
  return offline
}

/**
 * Busca e armazena atomicamente o ranking oficial por jogo da API de Gestão.
 */
export async function sincronizarRankingOficial(
  jogosIds: string[],
  opcoes?: { timeoutMs?: number }
): Promise<CacheRankingOficial> {
  const { apiUrl, syncTimeoutMs } = obterConfiguracaoG1()
  const timeoutMs = opcoes?.timeoutMs ?? syncTimeoutMs
  const cacheAnterior = await lerCacheRankingOficial()
  const porJogo: Record<string, EntradaRanking[]> = {}

  try {
    for (const jogoId of jogosIds) {
      const resposta = await fetchComTimeout(
        `${apiUrl}/api/ranking/jogadores?jogo=${encodeURIComponent(jogoId)}&limite=100`,
        undefined,
        timeoutMs
      )

      if (!resposta.ok) {
        throw new Error(`HTTP ${resposta.status} ao consultar ranking de ${jogoId}`)
      }

      const lista = await resposta.json()
      if (!Array.isArray(lista)) {
        throw new Error(`Ranking inválido retornado para ${jogoId}`)
      }

      porJogo[jogoId] = lista
        .filter(
          (item): item is { apelido: string; pontos: number; jogado_em?: string; posicao?: number } =>
            Boolean(item) &&
            typeof item.apelido === 'string' &&
            typeof item.pontos === 'number'
        )
        .map((item, idx) => ({
          posicao: typeof item.posicao === 'number' ? item.posicao : idx + 1,
          apelido: normalizarApelido(item.apelido),
          pontos: item.pontos,
          jogado_em: typeof item.jogado_em === 'string' ? item.jogado_em : '',
          origem: 'oficial' as const,
        }))
    }

    const atualizado: CacheRankingOficial = {
      sincronizadoEm: new Date().toISOString(),
      online: true,
      porJogo,
    }
    await gravarArquivoAtomico(ARQUIVO_RANKING_OFICIAL, JSON.stringify(atualizado, null, 2))
    return atualizado
  } catch {
    return gravarCacheOffline(cacheAnterior)
  }
}

/**
 * Marca o cache de ranking oficial como offline preservando dados existentes.
 */
export async function marcarRankingOffline(): Promise<void> {
  const cacheAnterior = await lerCacheRankingOficial()
  await gravarCacheOffline(cacheAnterior)
}

function compararInstantesIso(a: string, b: string): number {
  const msA = Date.parse(a)
  const msB = Date.parse(b)
  const validoA = Number.isFinite(msA)
  const validoB = Number.isFinite(msB)

  if (validoA && validoB) return msA - msB
  if (validoA) return -1
  if (validoB) return 1
  return 0
}

function registroSuperaExistente(
  candidato: EntradaRanking,
  atual: EntradaRanking | undefined
): boolean {
  if (!atual) return true
  if (candidato.pontos !== atual.pontos) {
    return candidato.pontos > atual.pontos
  }
  return compararInstantesIso(candidato.jogado_em, atual.jogado_em) < 0
}

/**
 * Combina o Ranking Oficial em cache com o Histórico Local do jogo selecionado.
 */
export async function obterRankingJogo(
  jogoId: string,
  limite = 10
): Promise<RankingJogoResposta> {
  const jogoNormalizado = normalizarJogoId(jogoId)
  const [cache, historico] = await Promise.all([
    lerCacheRankingOficial(),
    lerHistoricoPartidas(),
  ])

  const listaOficial = cache.porJogo[jogoNormalizado]
  const porApelido = new Map<string, EntradaRanking>()

  if (Array.isArray(listaOficial)) {
    for (const item of listaOficial) {
      if (item.apelido === 'ANON') continue
      const entrada: EntradaRanking = { ...item, origem: 'oficial' }
      if (registroSuperaExistente(entrada, porApelido.get(item.apelido))) {
        porApelido.set(item.apelido, entrada)
      }
    }
  }

  let houveAlteracaoLocal = false
  for (const partida of historico) {
    if (partida.jogo !== jogoNormalizado || partida.jogador === 'ANON') {
      continue
    }

    const candidato: EntradaRanking = {
      posicao: 0,
      apelido: partida.jogador,
      pontos: partida.pontos,
      jogado_em: partida.jogado_em,
      origem: 'local',
    }

    const existente = porApelido.get(partida.jogador)
    if (registroSuperaExistente(candidato, existente)) {
      porApelido.set(partida.jogador, candidato)
      houveAlteracaoLocal = true
    }
  }

  const ordenadas = [...porApelido.values()]
    .sort((a, b) => {
      if (b.pontos !== a.pontos) {
        return b.pontos - a.pontos
      }
      return compararInstantesIso(a.jogado_em, b.jogado_em)
    })
    .slice(0, Math.max(1, limite))
    .map((item, idx) => ({
      ...item,
      posicao: idx + 1,
    }))

  const origem: 'oficial' | 'local' =
    cache.online && Array.isArray(listaOficial) && !houveAlteracaoLocal
      ? 'oficial'
      : 'local'

  return {
    jogoId: jogoNormalizado,
    origem,
    sincronizadoEm: cache.sincronizadoEm,
    entradas: ordenadas,
  }
}
