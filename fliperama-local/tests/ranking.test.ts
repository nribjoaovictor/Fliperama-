import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { prepararFilaResultados } from '../server/services/filaResultadosService'
import {
  lerHistoricoPartidas,
  marcarRankingOffline,
  obterRankingJogo,
  registrarPartidaNoHistorico,
  sincronizarRankingOficial,
} from '../server/services/rankingService'
import { criarApp } from '../server/server'
import { calcularPosicaoPrevista } from '../src/components/RankingPainel/rankingUtils'

test('Fatia 3: registrarPartidaNoHistorico grava partidas.jsonl append-only sem matrícula e tolera linha corrompida', async () => {
  const pastaTeste = await mkdtemp(path.join(tmpdir(), 'fliperama-jsonl-'))
  const pastaOriginal = process.cwd()

  try {
    process.chdir(pastaTeste)

    await registrarPartidaNoHistorico({
      id: 'p-1',
      matricula: '202612345678',
      apelido: 'ANA',
      jogoId: 'caca-fracao-teste',
      pontuacao: 400,
      avaliacao: 5,
      duracao_s: 35,
      acertos: 4,
      erros: 1,
      tema: 'Matemática',
      jogadoEm: '2026-11-24T19:00:00.000Z',
    })
    await registrarPartidaNoHistorico({
      id: 'p-2',
      matricula: '',
      apelido: 'ANON',
      jogoId: 'caca-fracao-teste',
      pontuacao: 999,
      avaliacao: 4,
      jogadoEm: '2026-11-24T19:05:00.000Z',
    })

    const conteudoBruto = await readFile('./data/partidas.jsonl', 'utf-8')
    assert.equal(conteudoBruto.includes('202612345678'), false)

    // Simula última linha corrompida por queda de energia (RNF-L04)
    await writeFile('./data/partidas.jsonl', `${conteudoBruto}{"quebrado":\n`, 'utf-8')

    const avisos: string[] = []
    const warnOriginal = console.warn
    console.warn = (...args: unknown[]) => {
      avisos.push(args.map(String).join(' '))
    }
    try {
      const historico = await lerHistoricoPartidas()
      assert.equal(historico.length, 2)
      assert.equal(historico[0].id_partida, 'p-1')
      assert.equal(historico[0].jogador, 'ANA')
      assert.equal(avisos.length, 1)
    } finally {
      console.warn = warnOriginal
    }
  } finally {
    process.chdir(pastaOriginal)
    await rm(pastaTeste, { recursive: true, force: true })
  }
})

test('Fatia 3: sincronizarRankingOficial e obterRankingJogo combinam ranking oficial e partidas locais excluindo ANON', async () => {
  const pastaTeste = await mkdtemp(path.join(tmpdir(), 'fliperama-ranking-'))
  const pastaOriginal = process.cwd()
  const fetchOriginal = globalThis.fetch

  try {
    process.chdir(pastaTeste)

    globalThis.fetch = async (url) => {
      const urlStr = String(url)
      assert.ok(urlStr.includes('/api/ranking/jogadores?jogo=caca-fracao-teste'))
      return new Response(
        JSON.stringify([
          {
            posicao: 1,
            apelido: 'CAIO',
            pontos: 500,
            jogado_em: '2026-11-24T18:00:00.000Z',
          },
          {
            posicao: 2,
            apelido: 'BIA',
            pontos: 300,
            jogado_em: '2026-11-24T18:05:00.000Z',
          },
        ]),
        { status: 200 }
      )
    }

    await sincronizarRankingOficial(['caca-fracao-teste'])

    // Sem partidas locais ainda: ranking é oficial
    const oficial = await obterRankingJogo('caca-fracao-teste', 10)
    assert.equal(oficial.origem, 'oficial')
    assert.equal(oficial.entradas.length, 2)
    assert.deepEqual(
      oficial.entradas.map((e) => [e.posicao, e.apelido, e.pontos]),
      [
        [1, 'CAIO', 500],
        [2, 'BIA', 300],
      ]
    )

    // Partida local ANON não entra no ranking e mantém origem oficial
    await registrarPartidaNoHistorico({
      id: 'p-anon',
      matricula: '',
      apelido: 'ANON',
      jogoId: 'caca-fracao-teste',
      pontuacao: 9999,
      avaliacao: 5,
      jogadoEm: '2026-11-24T19:00:00.000Z',
    })
    const aindaOficial = await obterRankingJogo('caca-fracao-teste', 10)
    assert.equal(aindaOficial.origem, 'oficial')
    assert.equal(aindaOficial.entradas.length, 2)

    // Partida local identificada nova muda origem para local e ordena empate pelo mais antigo
    await registrarPartidaNoHistorico({
      id: 'p-bia-empate',
      matricula: '',
      apelido: 'EVA',
      jogoId: 'caca-fracao-teste',
      pontuacao: 500,
      avaliacao: 5,
      jogadoEm: '2026-11-24T19:10:00.000Z',
    })
    const combinado = await obterRankingJogo('caca-fracao-teste', 10)
    assert.equal(combinado.origem, 'local')
    assert.deepEqual(
      combinado.entradas.map((e) => [e.posicao, e.apelido, e.pontos]),
      [
        [1, 'CAIO', 500],
        [2, 'EVA', 500],
        [3, 'BIA', 300],
      ]
    )

    // Queda de rede preserva cache e marca offline
    await marcarRankingOffline()
    const offline = await obterRankingJogo('caca-fracao-teste', 10)
    assert.equal(offline.origem, 'local')
    assert.equal(offline.entradas.length, 3)
  } finally {
    globalThis.fetch = fetchOriginal
    process.chdir(pastaOriginal)
    await rm(pastaTeste, { recursive: true, force: true })
  }
})

test('Fatia 3: POST /resultados alimenta partidas.jsonl e GET /ranking/:jogoId expõe o ranking', async () => {
  const pastaTeste = await mkdtemp(path.join(tmpdir(), 'fliperama-rota-ranking-'))
  const pastaOriginal = process.cwd()

  try {
    process.chdir(pastaTeste)
    await prepararFilaResultados()

    const app = await criarApp()
    const respostaPost = await app.inject({
      method: 'POST',
      url: '/resultados',
      payload: {
        matricula: '',
        apelido: 'LUCAS',
        jogoId: 'orbita-do-saber',
        pontuacao: 250,
        avaliacao: 5,
      },
    })
    assert.equal(respostaPost.statusCode, 200)

    const respostaGet = await app.inject({
      method: 'GET',
      url: '/ranking/orbita-do-saber?limite=5',
    })
    assert.equal(respostaGet.statusCode, 200)
    const corpo = respostaGet.json()
    assert.equal(corpo.jogoId, 'orbita-do-saber')
    assert.equal(corpo.origem, 'local')
    assert.equal(corpo.entradas.length, 1)
    assert.equal(corpo.entradas[0].apelido, 'LUCAS')
    assert.equal(corpo.entradas[0].pontos, 250)
  } finally {
    process.chdir(pastaOriginal)
    await rm(pastaTeste, { recursive: true, force: true })
  }
})

test('Fatia 4: calcularPosicaoPrevista calcula posição correta na lista', () => {
  const entradas = [
    { posicao: 1, apelido: 'A', pontos: 500, jogado_em: '2026-01-01T00:00:00Z', origem: 'oficial' as const },
    { posicao: 2, apelido: 'B', pontos: 300, jogado_em: '2026-01-01T00:00:00Z', origem: 'oficial' as const },
  ]
  assert.equal(calcularPosicaoPrevista(entradas, 600), 1)
  assert.equal(calcularPosicaoPrevista(entradas, 500), 2)
  assert.equal(calcularPosicaoPrevista(entradas, 350), 2)
  assert.equal(calcularPosicaoPrevista(entradas, 100), 3)
  assert.equal(calcularPosicaoPrevista([], 0), 1)
})

test('Fatia 3: empate no ranking compara instante real com fusos diferentes e não favorece timestamp vazio', async () => {
  const pastaTeste = await mkdtemp(path.join(tmpdir(), 'fliperama-fuso-'))
  const pastaOriginal = process.cwd()

  try {
    process.chdir(pastaTeste)

    // 17:00-03:00 == 20:00Z (mais antigo que 20:05Z); timestamp vazio vai por último
    await registrarPartidaNoHistorico({
      id: 'p-vazio',
      matricula: '',
      apelido: 'SEMHORA',
      jogoId: 'caca-fracao-teste',
      pontuacao: 500,
      avaliacao: 5,
      jogadoEm: '',
    })
    await registrarPartidaNoHistorico({
      id: 'p-utc',
      matricula: '',
      apelido: 'UTC',
      jogoId: 'caca-fracao-teste',
      pontuacao: 500,
      avaliacao: 5,
      jogadoEm: '2026-11-24T20:05:00.000Z',
    })
    await registrarPartidaNoHistorico({
      id: 'p-brt',
      matricula: '',
      apelido: 'BRT',
      jogoId: 'caca-fracao-teste',
      pontuacao: 500,
      avaliacao: 5,
      jogadoEm: '2026-11-24T17:00:00.000-03:00',
    })

    const ranking = await obterRankingJogo('caca-fracao-teste', 10)
    assert.deepEqual(
      ranking.entradas.map((e) => e.apelido),
      ['BRT', 'UTC', 'SEMHORA']
    )
  } finally {
    process.chdir(pastaOriginal)
    await rm(pastaTeste, { recursive: true, force: true })
  }
})
