import AdmZip from 'adm-zip'
import Fastify from 'fastify'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { registrarRotaResultados } from '../server/routes/resultados'
import { adaptarHtmlDoJogo } from '../server/services/adaptacaoJogosService'
import {
  buscarCatalogo,
  prepararCatalogo,
  salvarCatalogo,
} from '../server/services/catalogoService'
import { obterConfiguracaoG1 } from '../server/services/configService'
import {
  enviarPlacarParaG1,
  formatarPlacar,
} from '../server/services/envioResultadosService'
import {
  adicionarResultado,
  buscarFilaResultados,
  buscarRejeitadas,
  prepararFilaResultados,
} from '../server/services/filaResultadosService'
import {
  INTERVALOS_BACKOFF_MS,
  calcularProximoIntervaloMs,
  reenviarPendentes,
} from '../server/services/reenvioService'
import { JOGOS, sincronizarJogos } from '../server/services/sincronizacaoService'
import { extrairPlacarDaMensagemAtiva } from '../src/pages/Jogo/arcadeMessages'
import {
  extrairDadosPlacar,
  extrairPontuacao,
} from '../src/pages/Jogo/extrairPontuacao'

function criarPacoteZipJogo(
  id: string,
  nome: string
): { buffer: Buffer; sha256: string } {
  const zip = new AdmZip()
  const html = `<!doctype html><html><head><title>${nome}</title></head><body><script>fetch('./questoes.json')</script></body></html>`
  const questoes = JSON.stringify([{ pergunta: '1+1?', opcoes: ['2'], correta: 0 }])
  const manifesto = JSON.stringify({ id, nome, versao: '1.0.0', entrada: 'index.html' })

  zip.addFile('index.html', Buffer.from(html, 'utf-8'))
  zip.addFile('questoes.json', Buffer.from(questoes, 'utf-8'))
  zip.addFile('game.json', Buffer.from(manifesto, 'utf-8'))

  const buffer = zip.toBuffer()
  const sha256 = createHash('sha256').update(buffer).digest('hex')
  return { buffer, sha256 }
}

test('Fatia 1: obterConfiguracaoG1 lê SYNC_INTERVAL_MS e SYNC_TIMEOUT_MS com fallback seguro', () => {
  const padrao = obterConfiguracaoG1({})
  assert.equal(padrao.syncIntervalMs, 300_000)
  assert.equal(padrao.syncTimeoutMs, 45_000)

  const custom = obterConfiguracaoG1({
    SYNC_INTERVAL_MS: '120000',
    SYNC_TIMEOUT_MS: '60000',
  })
  assert.equal(custom.syncIntervalMs, 120_000)
  assert.equal(custom.syncTimeoutMs, 60_000)

  const invalidos = obterConfiguracaoG1({
    SYNC_INTERVAL_MS: 'abc',
    SYNC_TIMEOUT_MS: '-10',
  })
  assert.equal(invalidos.syncIntervalMs, 300_000)
  assert.equal(invalidos.syncTimeoutMs, 45_000)
})

test('Fatia 1: sincronizarJogos tolera cold start (502/erro) fazendo retry no catálogo', async () => {
  const pastaTeste = await mkdtemp(path.join(tmpdir(), 'fliperama-retry-sync-'))
  const pastaOriginal = process.cwd()
  const fetchOriginal = globalThis.fetch

  try {
    process.chdir(pastaTeste)
    await prepararCatalogo()

    const pacote = criarPacoteZipJogo('caca-fracao-teste', 'Caça-Fração')
    let tentativasCatalogo = 0

    globalThis.fetch = async (url) => {
      const urlStr = String(url)
      if (urlStr.endsWith('/api/jogos')) {
        tentativasCatalogo += 1
        if (tentativasCatalogo === 1) {
          return new Response('Bad Gateway', { status: 502 })
        }
        return new Response(
          JSON.stringify([
            {
              id: 'caca-fracao-teste',
              nome: 'Caça-Fração',
              autores: ['Equipe'],
              versao: '1.0.0',
              sha256: pacote.sha256,
              pacote_url: 'http://localhost:4000/api/jogos/caca-fracao-teste/pacote?versao=1.0.0',
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }
      if (urlStr.includes('/api/jogos/caca-fracao-teste/pacote')) {
        return new Response(new Uint8Array(pacote.buffer), {
          status: 200,
          headers: { 'X-Sha256': pacote.sha256 },
        })
      }
      throw new Error(`URL inesperada: ${urlStr}`)
    }

    const catalogo = await sincronizarJogos({
      incluirFallbackGithub: false,
      maxTentativasApi: 2,
      atrasoRetryMs: 0,
    })

    assert.equal(tentativasCatalogo, 2)
    assert.equal(catalogo.length, 1)
    assert.equal(catalogo[0].id, 'caca-fracao-teste')
    assert.equal(catalogo[0].origem, 'api')
  } finally {
    globalThis.fetch = fetchOriginal
    process.chdir(pastaOriginal)
    await rm(pastaTeste, { recursive: true, force: true })
  }
})

test('Fatia 1: sincronizarJogos envia If-None-Match e aceita 304 sem rebaixar zip', async () => {
  const pastaTeste = await mkdtemp(path.join(tmpdir(), 'fliperama-304-'))
  const pastaOriginal = process.cwd()
  const fetchOriginal = globalThis.fetch

  try {
    process.chdir(pastaTeste)
    await prepararCatalogo()

    await mkdir(path.join('data/jogos/caca-fracao-teste'), { recursive: true })
    await writeFile(
      path.join('data/jogos/caca-fracao-teste/index.html'),
      '<html><body>existente</body></html>',
      'utf-8'
    )
    await salvarCatalogo([
      {
        id: 'caca-fracao-teste',
        nome: 'Caça-Fração',
        autores: 'Equipe',
        caminho: 'http://localhost:3000/arquivos-jogos/caca-fracao-teste/index.html',
        versao: '1.0.0',
        sha256: 'hash-local-anterior',
        origem: 'api',
      },
    ])

    let headerIfNoneMatch: string | undefined

    globalThis.fetch = async (url, init) => {
      const urlStr = String(url)
      if (urlStr.endsWith('/api/jogos')) {
        return new Response(
          JSON.stringify([
            {
              id: 'caca-fracao-teste',
              nome: 'Caça-Fração',
              autores: ['Equipe'],
              versao: '1.0.0',
              sha256: 'hash-remoto-sem-zip',
              pacote_url: 'http://localhost:4000/api/jogos/caca-fracao-teste/pacote?versao=1.0.0',
            },
          ]),
          { status: 200 }
        )
      }
      if (urlStr.includes('/api/jogos/caca-fracao-teste/pacote')) {
        const headers = new Headers(init?.headers)
        headerIfNoneMatch = headers.get('If-None-Match') ?? undefined
        return new Response(null, { status: 304 })
      }
      throw new Error(`URL inesperada: ${urlStr}`)
    }

    const catalogo = await sincronizarJogos({
      incluirFallbackGithub: false,
      maxTentativasApi: 1,
      atrasoRetryMs: 0,
    })

    assert.equal(headerIfNoneMatch, '"hash-local-anterior"')
    assert.equal(catalogo.length, 1)
    assert.equal(catalogo[0].id, 'caca-fracao-teste')
  } finally {
    globalThis.fetch = fetchOriginal
    process.chdir(pastaOriginal)
    await rm(pastaTeste, { recursive: true, force: true })
  }
})

test('Fatia 1: sincronizarJogos remove jogos obsoletos da API mas preserva fallback local', async () => {
  const pastaTeste = await mkdtemp(path.join(tmpdir(), 'fliperama-cleanup-'))
  const pastaOriginal = process.cwd()
  const fetchOriginal = globalThis.fetch

  try {
    process.chdir(pastaTeste)
    await prepararCatalogo()

    await mkdir(path.join('data/jogos/jogo-removido'), { recursive: true })
    await writeFile(path.join('data/jogos/jogo-removido/index.html'), '<html></html>', 'utf-8')
    await mkdir(path.join('data/jogos/Orbita-do-Saber-main'), { recursive: true })
    await writeFile(
      path.join('data/jogos/Orbita-do-Saber-main/index.html'),
      '<html><script>/* fliperama: placar da copia local */</script></html>',
      'utf-8'
    )

    await salvarCatalogo([
      {
        id: 'jogo-removido',
        nome: 'Removido',
        autores: 'G1',
        caminho: 'http://localhost:3000/arquivos-jogos/jogo-removido/index.html',
        sha256: 'abc',
        origem: 'api',
      },
      {
        id: 'orbita-do-saber',
        nome: 'Órbita do Saber',
        autores: 'Grupo',
        caminho: 'http://localhost:3000/arquivos-jogos/Orbita-do-Saber-main/index.html',
        origem: 'fallback',
      },
    ])

    globalThis.fetch = async (url) => {
      if (String(url).endsWith('/api/jogos')) {
        return new Response(JSON.stringify([]), { status: 200 })
      }
      throw new Error(`URL inesperada: ${url}`)
    }

    const catalogo = await sincronizarJogos({
      incluirFallbackGithub: false,
      maxTentativasApi: 1,
      atrasoRetryMs: 0,
    })

    assert.equal(catalogo.length, 0)
    assert.deepEqual(await buscarCatalogo(), [])
    await assert.rejects(() => stat(path.join('data/jogos/jogo-removido')), { code: 'ENOENT' })
    const statFallback = await stat(path.join('data/jogos/Orbita-do-Saber-main/index.html'))
    assert.equal(statFallback.isFile(), true)
  } finally {
    globalThis.fetch = fetchOriginal
    process.chdir(pastaOriginal)
    await rm(pastaTeste, { recursive: true, force: true })
  }
})

test('Fatia 1: adaptarHtmlDoJogo embute questoes.json com caminho relativo ./questoes.json', () => {
  const html = `<!doctype html><html><head></head><body><script>fetch('./questoes.json')</script></body></html>`
  const adaptado = adaptarHtmlDoJogo(html, 'caca-fracao-teste', '[{"q":1}]')
  assert.ok(adaptado.includes('/* fliperama: questoes embutidas */'))
})

test('Fatia 1: sincronizarJogos não repete tentativa quando API devolve 4xx', async () => {
  const pastaTeste = await mkdtemp(path.join(tmpdir(), 'fliperama-no-retry-4xx-'))
  const pastaOriginal = process.cwd()
  const fetchOriginal = globalThis.fetch

  try {
    process.chdir(pastaTeste)
    await prepararCatalogo()

    let tentativas = 0
    globalThis.fetch = async () => {
      tentativas += 1
      return new Response('Not Found', { status: 404 })
    }

    const catalogo = await sincronizarJogos({
      incluirFallbackGithub: false,
      maxTentativasApi: 3,
      atrasoRetryMs: 0,
    })

    assert.equal(tentativas, 1)
    assert.deepEqual(catalogo, [])
  } finally {
    globalThis.fetch = fetchOriginal
    process.chdir(pastaOriginal)
    await rm(pastaTeste, { recursive: true, force: true })
  }
})

test('Fatia 2: extrairDadosPlacar preserva duracao_s, acertos, erros e tema sem quebrar extrairPontuacao', () => {
  const placarCaca = {
    tipo: 'PLACAR',
    jogo: 'caca-fracao-teste',
    versao: '1.0.0',
    pontos: 500,
    duracao_s: 42,
    acertos: 5,
    erros: 1,
    tema: 'Matemática - frações',
  }

  assert.deepEqual(extrairDadosPlacar(placarCaca, 'caca-fracao-teste'), {
    pontos: 500,
    duracao_s: 42,
    acertos: 5,
    erros: 1,
    tema: 'Matemática - frações',
  })
  assert.equal(extrairPontuacao(placarCaca, 'caca-fracao-teste'), 500)

  const gameOver = {
    type: 'GAME_OVER',
    jogo: 'corrida-contra-o-sino',
    payload: { score: 150, duration_seconds: 80 },
  }
  assert.deepEqual(extrairDadosPlacar(gameOver, 'corrida-contra-o-sino'), {
    pontos: 150,
    duracao_s: 80,
  })

  const frame = {
    isConnected: true,
    contentWindow: { postMessage() {} },
  }
  assert.deepEqual(
    extrairPlacarDaMensagemAtiva(frame.contentWindow, frame, 'caca-fracao-teste', placarCaca),
    {
      pontos: 500,
      duracao_s: 42,
      acertos: 5,
      erros: 1,
      tema: 'Matemática - frações',
    }
  )
  assert.equal(
    extrairPlacarDaMensagemAtiva({}, frame, 'caca-fracao-teste', placarCaca),
    null
  )
})

test('Fatia 2: enviarPlacarParaG1 inclui campos extras e classifica enviado, rejeitado e transitório', async () => {
  const fetchOriginal = globalThis.fetch
  const envApiOriginal = process.env.API_G1

  try {
    process.env.API_G1 = 'http://localhost:4555'

    const base = {
      id: '550e8400-e29b-41d4-a716-446655440001',
      matricula: '202612345678',
      apelido: 'ana',
      jogoId: 'caca-fracao-teste',
      pontuacao: 500,
      avaliacao: 5,
      duracao_s: 42,
      acertos: 5,
      erros: 1,
      tema: 'Matemática - frações',
      jogadoEm: '2026-11-24T20:00:00.000Z',
    }

    const formatado = formatarPlacar(base)
    assert.equal(formatado.duracao_s, 42)
    assert.equal(formatado.acertos, 5)
    assert.equal(formatado.erros, 1)
    assert.equal(formatado.tema, 'Matemática - frações')
    assert.equal('matricula' in formatado, false)

    globalThis.fetch = async () =>
      new Response(JSON.stringify({ ok: true, duplicada: true }), { status: 200 })
    const ok200 = await enviarPlacarParaG1(base)
    assert.deepEqual(ok200, { status: 'enviado', httpStatus: 200, duplicada: true })

    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({ codigo: 'JOGO_NAO_ENCONTRADO', erro: 'Jogo não cadastrado' }),
        { status: 404 }
      )
    const rej404 = await enviarPlacarParaG1(base)
    assert.deepEqual(rej404, {
      status: 'rejeitado',
      httpStatus: 404,
      codigo: 'JOGO_NAO_ENCONTRADO',
      erro: 'Jogo não cadastrado',
    })

    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({ codigo: 'TOKEN_INVALIDO', erro: 'Token inválido' }),
        { status: 401 }
      )
    const trans401 = await enviarPlacarParaG1(base)
    assert.equal(trans401.status, 'transitorio')
    assert.equal(trans401.httpStatus, 401)
  } finally {
    globalThis.fetch = fetchOriginal
    if (envApiOriginal === undefined) delete process.env.API_G1
    else process.env.API_G1 = envApiOriginal
  }
})

test('Fatia 2: reenviarPendentes move 404 para data/rejeitadas e aplica backoff progressivo em 401/5xx', async () => {
  assert.deepEqual(INTERVALOS_BACKOFF_MS, [5_000, 15_000, 60_000, 300_000])
  assert.equal(calcularProximoIntervaloMs(1), 5_000)
  assert.equal(calcularProximoIntervaloMs(2), 15_000)
  assert.equal(calcularProximoIntervaloMs(3), 60_000)
  assert.equal(calcularProximoIntervaloMs(4), 300_000)
  assert.equal(calcularProximoIntervaloMs(9), 300_000)

  const pastaTeste = await mkdtemp(path.join(tmpdir(), 'fliperama-rejeitadas-'))
  const pastaOriginal = process.cwd()
  const fetchOriginal = globalThis.fetch

  try {
    process.chdir(pastaTeste)
    await prepararFilaResultados()

    const fallback = await adicionarResultado({
      matricula: '',
      apelido: 'BIA',
      jogoId: 'orbita-do-saber',
      pontuacao: 200,
      avaliacao: 4,
    })
    const transitorio = await adicionarResultado({
      matricula: '',
      apelido: 'CAIO',
      jogoId: 'caca-fracao-teste',
      pontuacao: 500,
      avaliacao: 5,
    })

    let chamadasTransitorio = 0
    globalThis.fetch = async (_url, init) => {
      const body = JSON.parse(String(init?.body))
      if (body.jogo === 'orbita-do-saber') {
        return new Response(
          JSON.stringify({ codigo: 'JOGO_NAO_ENCONTRADO', erro: 'Jogo não existe' }),
          { status: 404 }
        )
      }
      chamadasTransitorio += 1
      if (chamadasTransitorio === 1) {
        return new Response(JSON.stringify({ codigo: 'TOKEN_INVALIDO', erro: 'Token' }), {
          status: 401,
        })
      }
      return new Response(JSON.stringify({ ok: true, duplicada: false }), { status: 201 })
    }

    const t0 = Date.parse('2026-11-24T20:00:00.000Z')
    await reenviarPendentes({ respeitarBackoff: true, agora: t0 })

    // 404 saiu da fila para data/rejeitadas
    const filaAposT0 = await buscarFilaResultados()
    assert.equal(filaAposT0.length, 1)
    assert.equal(filaAposT0[0].id, transitorio.id)
    assert.equal(filaAposT0[0].tentativas, 1)
    assert.equal(filaAposT0[0].proximaTentativaEm, new Date(t0 + 5_000).toISOString())

    const rejeitadas = await buscarRejeitadas()
    assert.equal(rejeitadas.length, 1)
    assert.equal(rejeitadas[0].id, fallback.id)
    assert.equal(rejeitadas[0].rejeicao.httpStatus, 404)
    assert.equal(rejeitadas[0].rejeicao.codigo, 'JOGO_NAO_ENCONTRADO')

    // Antes dos 5s, backoff pula a nova tentativa
    await reenviarPendentes({ respeitarBackoff: true, agora: t0 + 3_000 })
    assert.equal(chamadasTransitorio, 1)

    // Após 5s, reenvia com sucesso e limpa a fila
    await reenviarPendentes({ respeitarBackoff: true, agora: t0 + 5_000 })
    assert.equal(chamadasTransitorio, 2)
    assert.equal((await buscarFilaResultados()).length, 0)
  } finally {
    globalThis.fetch = fetchOriginal
    process.chdir(pastaOriginal)
    await rm(pastaTeste, { recursive: true, force: true })
  }
})

test('Fatia 2: POST /resultados valida e persiste duracao_s, acertos, erros e tema', async () => {
  const pastaTeste = await mkdtemp(path.join(tmpdir(), 'fliperama-rota-extras-'))
  const pastaOriginal = process.cwd()
  const fastify = Fastify()

  try {
    process.chdir(pastaTeste)
    await prepararFilaResultados()
    await fastify.register(registrarRotaResultados)

    const ok = await fastify.inject({
      method: 'POST',
      url: '/resultados',
      payload: {
        matricula: '',
        apelido: 'ANA',
        jogoId: 'caca-fracao-teste',
        pontuacao: 500,
        avaliacao: 5,
        duracao_s: 42,
        acertos: 5,
        erros: 1,
        tema: 'Matemática - frações',
      },
    })
    assert.equal(ok.statusCode, 200)
    const corpo = ok.json().resultado
    assert.equal(corpo.duracao_s, 42)
    assert.equal(corpo.acertos, 5)
    assert.equal(corpo.erros, 1)
    assert.equal(corpo.tema, 'Matemática - frações')

    const invalido = await fastify.inject({
      method: 'POST',
      url: '/resultados',
      payload: {
        matricula: '',
        apelido: 'ANA',
        jogoId: 'caca-fracao-teste',
        pontuacao: 500,
        avaliacao: 5,
        acertos: -2,
      },
    })
    assert.equal(invalido.statusCode, 400)
  } finally {
    await fastify.close()
    process.chdir(pastaOriginal)
    await rm(pastaTeste, { recursive: true, force: true })
  }
})

test('Fatia 1: sincronização periódica não rebaixa do GitHub fallbacks já presentes em disco', async () => {
  const pastaTeste = await mkdtemp(path.join(tmpdir(), 'fliperama-fallback-periodico-'))
  const pastaOriginal = process.cwd()
  const fetchOriginal = globalThis.fetch
  const urlsChamadas: string[] = []

  try {
    process.chdir(pastaTeste)
    await prepararCatalogo()

    for (const jogo of JOGOS) {
      const nomeRepositorio = jogo.repositorio.split('/').pop()
      const caminhoHtml = path.join('data/jogos', `${nomeRepositorio}-main`, jogo.arquivoInicial)
      await mkdir(path.dirname(caminhoHtml), { recursive: true })
      await writeFile(
        caminhoHtml,
        '<html><script>/* fliperama: placar da copia local */</script></html>',
        'utf-8'
      )
    }

    globalThis.fetch = async (url) => {
      urlsChamadas.push(String(url))
      if (String(url).endsWith('/api/jogos')) {
        return new Response(JSON.stringify([]), { status: 200 })
      }
      throw new Error(`URL inesperada: ${url}`)
    }

    const catalogo = await sincronizarJogos({
      atualizarFallbackExistente: false,
      maxTentativasApi: 1,
      atrasoRetryMs: 0,
    })

    assert.equal(urlsChamadas.some((url) => url.includes('github.com')), false)
    assert.deepEqual(
      catalogo.map((item) => item.id).sort(),
      JOGOS.map((jogo) => jogo.id).sort()
    )
    assert.ok(catalogo.every((item) => item.origem === 'fallback'))
  } finally {
    globalThis.fetch = fetchOriginal
    process.chdir(pastaOriginal)
    await rm(pastaTeste, { recursive: true, force: true })
  }
})

test('POST /resultados responde 200 sem duplicar a fila quando o histórico local falha', async () => {
  const pastaTeste = await mkdtemp(path.join(tmpdir(), 'fliperama-historico-falha-'))
  const pastaOriginal = process.cwd()
  const fastify = Fastify()
  const consoleErrorOriginal = console.error

  try {
    process.chdir(pastaTeste)
    await prepararFilaResultados()
    // Diretório no lugar do arquivo força EISDIR no appendFile do histórico.
    await mkdir('data/partidas.jsonl', { recursive: true })
    console.error = () => {}

    await fastify.register(registrarRotaResultados)
    const resposta = await fastify.inject({
      method: 'POST',
      url: '/resultados',
      payload: {
        matricula: '',
        apelido: 'ANA',
        jogoId: 'orbita-do-saber',
        pontuacao: 100,
        avaliacao: 4,
      },
    })

    assert.equal(resposta.statusCode, 200)
    assert.equal(resposta.json().sucesso, true)
    assert.equal((await buscarFilaResultados()).length, 1)
  } finally {
    console.error = consoleErrorOriginal
    await fastify.close()
    process.chdir(pastaOriginal)
    await rm(pastaTeste, { recursive: true, force: true })
  }
})
