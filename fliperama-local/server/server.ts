import Fastify from 'fastify'
import cors from '@fastify/cors'
import fastifyStatic from '@fastify/static'
import path from 'node:path'
import { sincronizarJogos, type OpcoesSincronizacao } from './services/sincronizacaoService'
import { prepararFilaResultados } from './services/filaResultadosService'
import { prepararCatalogo, buscarCatalogo } from './services/catalogoService'
import { obterConfiguracaoG1 } from './services/configService'
import { obterRankingJogo } from './services/rankingService'
import { reenviarPendentes } from './services/reenvioService'
import { registrarRotaResultados } from './routes/resultados'

const fastify = Fastify()

await fastify.register(cors, {
  origin: process.env.CORS_ORIGIN || 'http://localhost:5173',
})

await fastify.register(fastifyStatic, {
  root: path.resolve('./data/jogos'),
  prefix: '/arquivos-jogos/',
})

fastify.get('/health', async () => {
  return {
    status: 'ok',
    modo: process.env.MODO_OPERACAO || 'local',
    sistema: 'Recreio Arcade',
  }
})

let sincronizando = false
async function executarSyncSeguro(opcoes: OpcoesSincronizacao = {}) {
  if (sincronizando) return buscarCatalogo()
  sincronizando = true
  try {
    return await sincronizarJogos({ maxTentativasApi: 2, ...opcoes })
  } finally {
    sincronizando = false
  }
}

fastify.get('/jogos', async () => {
  return buscarCatalogo()
})

fastify.post('/sincronizar', async () => {
  const jogos = await executarSyncSeguro()

  return {
    sucesso: true,
    quantidade: jogos.length,
  }
})

fastify.get<{ Params: { jogoId: string }; Querystring: { limite?: string } }>(
  '/ranking/:jogoId',
  async (request, reply) => {
    if (process.env.MODO_OPERACAO === 'web') {
      return reply.code(204).send()
    }

    const limiteBruto = Number(request.query?.limite)
    const limite =
      Number.isFinite(limiteBruto) && limiteBruto > 0
        ? Math.min(100, Math.floor(limiteBruto))
        : 10

    return obterRankingJogo(request.params.jogoId, limite)
  }
)

await fastify.register(registrarRotaResultados, {
  reenviarImediato: true,
})

export async function criarApp() {
  return fastify
}

async function iniciarServidor() {
  try {
    const modoWeb = process.env.MODO_OPERACAO === 'web'
    const porta = Number(process.env.PORT) || 3000

    if (!modoWeb) {
      await prepararCatalogo()
      await prepararFilaResultados()

      try {
        await executarSyncSeguro()
      } catch (erro) {
        console.error('Não foi possível atualizar os jogos. Usando o catálogo local.', erro)
      }

      const { syncIntervalMs } = obterConfiguracaoG1()
      setInterval(() => {
        // Ciclo periódico: só a API de Gestão; fallbacks já em disco não são rebaixados do GitHub.
        executarSyncSeguro({ atualizarFallbackExistente: false }).catch((erro) => {
          console.error('Erro na sincronização periódica:', erro)
        })
      }, syncIntervalMs)
    }

    await fastify.listen({
      port: porta,
      host: '0.0.0.0',
    })

    console.log(
      `Servidor rodando em http://0.0.0.0:${porta} (modo: ${process.env.MODO_OPERACAO || 'local'})`
    )

    if (!modoWeb) {
      reenviarPendentes({ respeitarBackoff: true }).catch((erro) => {
        console.error('Erro ao reenviar resultados:', erro)
      })

      setInterval(() => {
        reenviarPendentes({ respeitarBackoff: true }).catch((erro) => {
          console.error(
            'Erro ao reenviar resultados:',
            erro
          )
        })
      }, 5_000)
    }

  } catch (erro) {
    fastify.log.error(erro)
    process.exit(1)
  }
}

import { fileURLToPath } from 'node:url'

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  iniciarServidor()
}

