import AdmZip from 'adm-zip'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { buscarCatalogo, salvarCatalogo, type ItemCatalogo } from './catalogoService'
import { adaptarArquivoDoJogo } from './adaptacaoJogosService'
import { obterConfiguracaoG1 } from './configService'
import { marcarRankingOffline, sincronizarRankingOficial } from './rankingService'
import { fetchComTimeout } from '../utils/http'

export const JOGOS = [
  {
    id: 'orbita-do-saber',
    nome: 'Órbita do Saber',
    autores: 'Grupo do Órbita do Saber',
    repositorio: 'https://github.com/Arcade-IFES/Orbita-do-Saber',
    arquivoInicial: 'index.html',
  },
  {
    id: 'logica-em-dungeon',
    nome: 'Logic Dungeon',
    autores: 'Grupo Logic Dungeon',
    repositorio: 'https://github.com/Arcade-IFES/-Logic-Dungeon-',
    arquivoInicial: 'index.html',
  },
  {
    id: 'corrida-contra-o-sino',
    nome: 'Corrida Contra o Sino',
    autores: 'Grupo Corrida Contra o Sino',
    repositorio: 'https://github.com/Arcade-IFES/Corrida-Contra-o-Sino',
    arquivoInicial: 'corrida-contra-o-sino.html',
  },
  {
    id: 'estrelas-da-ciencia',
    nome: 'Estrelas da Ciência',
    autores: 'Pedro Paglioni, Isac Victor, Eliabe Loureiro',
    repositorio: 'https://github.com/Arcade-IFES/estrelas-da-ciencia',
    arquivoInicial: 'index.html',
  },
  {
    id: 'encaixe-cientifico',
    nome: 'Encaixe Científico',
    autores: 'Eliabe Loureiro, Isac Victor, Pedro Paglioni',
    repositorio: 'https://github.com/Arcade-IFES/Encaixe_cientifico',
    arquivoInicial: 'index.html',
  },
]

const PASTA_JOGOS = './data/jogos'
const IDS_FALLBACK = new Set(JOGOS.map((jogo) => jogo.id))

type JogoRemotoG1 = {
  id: string
  nome: string
  autores?: string[] | string
  versao?: string
  sha256?: string
  pacote_url?: string
}

export type OpcoesSincronizacao = {
  incluirFallbackGithub?: boolean
  /** false: não rebaixa do GitHub fallbacks já presentes em disco (usado no ciclo periódico). */
  atualizarFallbackExistente?: boolean
  maxTentativasApi?: number
  atrasoRetryMs?: number
  timeoutMs?: number
}

function calcularSha256(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex')
}

class ErroHttpCliente extends Error {
  constructor(status: number) {
    super(`HTTP ${status}`)
  }
}

async function consultarCatalogoComRetry(
  apiUrl: string,
  timeoutMs: number,
  maxTentativas: number,
  atrasoRetryMs: number
): Promise<JogoRemotoG1[]> {
  let ultimoErro: unknown

  for (let tentativa = 1; tentativa <= maxTentativas; tentativa++) {
    try {
      const resposta = await fetchComTimeout(`${apiUrl}/api/jogos`, undefined, timeoutMs)
      if (!resposta.ok) {
        if (resposta.status >= 400 && resposta.status < 500) {
          throw new ErroHttpCliente(resposta.status)
        }
        throw new Error(`HTTP ${resposta.status}`)
      }
      const json = await resposta.json()
      if (!Array.isArray(json)) {
        throw new Error('Formato de catálogo inválido na API G1')
      }
      return json as JogoRemotoG1[]
    } catch (erro) {
      ultimoErro = erro
      if (erro instanceof ErroHttpCliente) {
        throw erro
      }
      if (tentativa < maxTentativas && atrasoRetryMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, atrasoRetryMs))
      }
    }
  }

  throw ultimoErro
}

async function sincronizarJogosDaApiG1(
  catalogoAnterior: ItemCatalogo[],
  opcoes: OpcoesSincronizacao
): Promise<{ jogosApi: ItemCatalogo[]; apiAcessivel: boolean }> {
  const config = obterConfiguracaoG1()
  const timeoutMs = opcoes.timeoutMs ?? config.syncTimeoutMs
  const maxTentativas = Math.max(1, opcoes.maxTentativasApi ?? 2)
  const atrasoRetryMs = opcoes.atrasoRetryMs ?? 2_000
  let listaRemota: JogoRemotoG1[]

  try {
    listaRemota = await consultarCatalogoComRetry(
      config.apiUrl,
      timeoutMs,
      maxTentativas,
      atrasoRetryMs
    )
  } catch {
    const preservados = catalogoAnterior.filter(
      (item) =>
        (item.origem === 'api' || Boolean(item.sha256)) &&
        existsSync(path.join(PASTA_JOGOS, item.id, 'index.html'))
    )
    return { jogosApi: preservados, apiAcessivel: false }
  }

  const porIdAnterior = new Map(catalogoAnterior.map((item) => [item.id, item]))
  const jogosApi: ItemCatalogo[] = []

  for (const remoto of listaRemota) {
    if (!remoto || typeof remoto.id !== 'string' || !remoto.id.trim()) {
      continue
    }

    const pastaJogo = path.join(PASTA_JOGOS, remoto.id)
    const caminhoHtml = path.join(pastaJogo, 'index.html')
    const anterior = porIdAnterior.get(remoto.id)
    const autores = Array.isArray(remoto.autores)
      ? remoto.autores.join(', ')
      : String(remoto.autores ?? '')

    const cacheValido =
      Boolean(remoto.sha256) &&
      anterior?.sha256 === remoto.sha256 &&
      existsSync(caminhoHtml)

    if (cacheValido) {
      await adaptarArquivoDoJogo(caminhoHtml, remoto.id).catch((erro) => {
        if ((erro as NodeJS.ErrnoException).code !== 'ENOENT') throw erro
      })
    } else {
      const urlPacote =
        remoto.pacote_url ||
        `${config.apiUrl}/api/jogos/${encodeURIComponent(remoto.id)}/pacote`

      const headersPacote: Record<string, string> = {}
      if (anterior?.sha256 && existsSync(caminhoHtml)) {
        headersPacote['If-None-Match'] = `"${anterior.sha256}"`
      }

      const respostaPacote = await fetchComTimeout(
        urlPacote,
        Object.keys(headersPacote).length > 0 ? { headers: headersPacote } : undefined,
        timeoutMs
      )

      if (respostaPacote.status === 304 && existsSync(caminhoHtml)) {
        await adaptarArquivoDoJogo(caminhoHtml, remoto.id).catch((erro) => {
          if ((erro as NodeJS.ErrnoException).code !== 'ENOENT') throw erro
        })
      } else {
        if (!respostaPacote.ok) {
          throw new Error(
            `Erro ao baixar pacote de ${remoto.id} na API G1: ${respostaPacote.status}`
          )
        }

        const buffer = Buffer.from(await respostaPacote.arrayBuffer())
        const hashCalculado = calcularSha256(buffer)
        const hashEsperado = (
          remoto.sha256 ||
          respostaPacote.headers.get('x-sha256') ||
          ''
        )
          .trim()
          .toLowerCase()

        if (hashEsperado && hashCalculado !== hashEsperado) {
          throw new Error(
            `Hash SHA-256 divergente para ${remoto.id}: esperado ${hashEsperado}, calculado ${hashCalculado}`
          )
        }

        await mkdir(pastaJogo, { recursive: true })
        const zip = new AdmZip(buffer)
        zip.extractAllTo(pastaJogo, true)

        await adaptarArquivoDoJogo(caminhoHtml, remoto.id).catch((erro) => {
          if ((erro as NodeJS.ErrnoException).code !== 'ENOENT') throw erro
        })
      }
    }

    jogosApi.push({
      id: remoto.id,
      nome: remoto.nome,
      autores,
      caminho: `http://localhost:3000/arquivos-jogos/${remoto.id}/index.html`,
      origem: 'api',
      ...(remoto.versao ? { versao: remoto.versao } : {}),
      ...(remoto.sha256 ? { sha256: remoto.sha256 } : {}),
    })
  }

  return { jogosApi, apiAcessivel: true }
}

async function limparJogosObsoletosDaApi(
  catalogoAnterior: ItemCatalogo[],
  idsSincronizados: Set<string>
): Promise<void> {
  for (const anterior of catalogoAnterior) {
    const veioDaApi = anterior.origem === 'api' || Boolean(anterior.sha256)
    if (!veioDaApi || IDS_FALLBACK.has(anterior.id) || idsSincronizados.has(anterior.id)) {
      continue
    }

    await rm(path.join(PASTA_JOGOS, anterior.id), { recursive: true, force: true })
  }
}

export async function sincronizarJogos(opcoes: OpcoesSincronizacao = {}) {
  const incluirFallback = opcoes.incluirFallbackGithub ?? true
  const atualizarFallbackExistente = opcoes.atualizarFallbackExistente ?? true

  await mkdir(PASTA_JOGOS, {
    recursive: true,
  })

  // Atualiza também o cache existente, mesmo se o download falhar sem internet.
  for (const jogo of JOGOS) {
    const nomeRepositorio = jogo.repositorio.split('/').pop()
    try {
      await adaptarArquivoDoJogo(
        path.join(PASTA_JOGOS, `${nomeRepositorio}-main`, jogo.arquivoInicial),
        jogo.id,
      )
    } catch (erro) {
      if ((erro as NodeJS.ErrnoException).code !== 'ENOENT') throw erro
    }
  }

  const catalogoAnterior = await buscarCatalogo()
  const { jogosApi, apiAcessivel } = await sincronizarJogosDaApiG1(catalogoAnterior, opcoes)
  const idsSincronizados = new Set(jogosApi.map((item) => item.id))

  if (apiAcessivel) {
    await limparJogosObsoletosDaApi(catalogoAnterior, idsSincronizados)
    await sincronizarRankingOficial(
      jogosApi.map((item) => item.id),
      { timeoutMs: opcoes.timeoutMs }
    ).catch(() => {})
  } else {
    await marcarRankingOffline().catch(() => {})
  }

  const catalogo: ItemCatalogo[] = [...jogosApi]

  if (incluirFallback) {
    for (const jogo of JOGOS) {
      if (idsSincronizados.has(jogo.id)) {
        continue
      }

      const nomeRepositorio = jogo.repositorio.split('/').pop()
      const caminhoHtmlLocal = path.join(
        PASTA_JOGOS,
        `${nomeRepositorio}-main`,
        jogo.arquivoInicial
      )
      const itemFallback: ItemCatalogo = {
        id: jogo.id,
        nome: jogo.nome,
        autores: jogo.autores,
        origem: 'fallback',
        caminho:
          `http://localhost:3000/arquivos-jogos/${nomeRepositorio}-main/${jogo.arquivoInicial}`,
      }

      // A cópia em disco já foi readaptada no início da sincronização.
      if (!atualizarFallbackExistente && existsSync(caminhoHtmlLocal)) {
        catalogo.push(itemFallback)
        continue
      }

      console.log(`Baixando ${jogo.nome}...`)
      const urlZip =
        `${jogo.repositorio}/archive/refs/heads/main.zip`

      try {
        const resposta = await fetch(urlZip)

        if (!resposta.ok) {
          throw new Error(
            `Erro ao baixar ${jogo.nome}: ${resposta.status}`
          )
        }

        const arrayBuffer = await resposta.arrayBuffer()
        const buffer = Buffer.from(arrayBuffer)

        const zip = new AdmZip(buffer)

        zip.extractAllTo(PASTA_JOGOS, true)

        await adaptarArquivoDoJogo(caminhoHtmlLocal, jogo.id)
        console.log(`${jogo.nome} baixado com sucesso.`)
      } catch (erro) {
        if (!existsSync(caminhoHtmlLocal) && !apiAcessivel) {
          throw erro
        }
        if (!existsSync(caminhoHtmlLocal)) {
          console.warn(
            `Não foi possível baixar fallback ${jogo.nome} do GitHub; mantendo apenas jogos disponíveis.`
          )
          continue
        }
      }

      catalogo.push(itemFallback)
    }
  }

  await salvarCatalogo(catalogo)

  return catalogo
}
