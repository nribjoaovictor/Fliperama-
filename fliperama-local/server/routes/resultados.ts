import type { FastifyInstance } from 'fastify'
import { adicionarResultado } from '../services/filaResultadosService'
import { registrarPartidaNoHistorico } from '../services/rankingService'
import { reenviarPendentes } from '../services/reenvioService'

export type OpcoesRotaResultados = {
  reenviarImediato?: boolean
}

export async function registrarRotaResultados(
  fastify: FastifyInstance,
  opcoes?: OpcoesRotaResultados
) {
  fastify.post('/resultados', async (request, reply) => {
    const resultado = request.body as {
      matricula?: unknown
      apelido?: unknown
      jogoId?: unknown
      pontuacao?: unknown
      avaliacao?: unknown
      duracao_s?: unknown
      acertos?: unknown
      erros?: unknown
      tema?: unknown
    } | undefined
    const apelido = typeof resultado?.apelido === 'string'
      ? resultado.apelido.trim().toUpperCase() || 'ANON'
      : ''
    const anonimo = apelido === 'ANON'

    const duracaoValida =
      resultado?.duracao_s === undefined ||
      (typeof resultado.duracao_s === 'number' &&
        Number.isFinite(resultado.duracao_s) &&
        resultado.duracao_s >= 0)
    const acertosValido =
      resultado?.acertos === undefined ||
      (typeof resultado.acertos === 'number' &&
        Number.isInteger(resultado.acertos) &&
        resultado.acertos >= 0)
    const errosValido =
      resultado?.erros === undefined ||
      (typeof resultado.erros === 'number' &&
        Number.isInteger(resultado.erros) &&
        resultado.erros >= 0)
    const temaValido =
      resultado?.tema === undefined || typeof resultado.tema === 'string'

    if (
      !resultado ||
      typeof resultado.matricula !== 'string' ||
      (!anonimo && resultado.matricula !== '' && !/^\d{12}$/.test(resultado.matricula)) ||
      typeof resultado.apelido !== 'string' ||
      !/^[A-Z0-9]{1,9}$/.test(apelido) ||
      typeof resultado.jogoId !== 'string' ||
      !resultado.jogoId.trim() ||
      typeof resultado.pontuacao !== 'number' ||
      !Number.isFinite(resultado.pontuacao) ||
      resultado.pontuacao < 0 ||
      typeof resultado.avaliacao !== 'number' ||
      !Number.isInteger(resultado.avaliacao) ||
      resultado.avaliacao < 1 ||
      resultado.avaliacao > 5 ||
      !duracaoValida ||
      !acertosValido ||
      !errosValido ||
      !temaValido
    ) {
      return reply.code(400).send({ sucesso: false, erro: 'Dados da partida inválidos.' })
    }

    const temaNormalizado =
      typeof resultado.tema === 'string' && resultado.tema.trim().length > 0
        ? resultado.tema.trim()
        : undefined
    const extras = {
      ...(resultado.duracao_s !== undefined ? { duracao_s: resultado.duracao_s as number } : {}),
      ...(resultado.acertos !== undefined ? { acertos: resultado.acertos as number } : {}),
      ...(resultado.erros !== undefined ? { erros: resultado.erros as number } : {}),
      ...(temaNormalizado !== undefined ? { tema: temaNormalizado } : {}),
    }

    if (process.env.MODO_OPERACAO === 'web') {
      const resultadoWeb = {
        id: crypto.randomUUID(),
        matricula: anonimo ? '' : resultado.matricula,
        apelido,
        jogoId: resultado.jogoId,
        pontuacao: resultado.pontuacao,
        avaliacao: resultado.avaliacao,
        jogadoEm: new Date().toISOString(),
      }
      console.log('[MODO WEB] Placar recebido (log):', JSON.stringify(resultadoWeb))
      return {
        sucesso: true,
        resultado: resultadoWeb,
      }
    }

    const resultadoSalvo = await adicionarResultado({
      matricula: anonimo ? '' : resultado.matricula,
      apelido,
      jogoId: resultado.jogoId,
      pontuacao: resultado.pontuacao,
      avaliacao: resultado.avaliacao,
      ...extras,
    })

    // A partida já está na fila: falha no histórico não pode virar 500,
    // senão o reenvio da tela duplica o placar com outro id_partida.
    try {
      await registrarPartidaNoHistorico(resultadoSalvo)
    } catch (erro) {
      console.error('Erro ao gravar partida no histórico local:', erro)
    }

    if (opcoes?.reenviarImediato) {
      reenviarPendentes({ respeitarBackoff: true }).catch((erro) => {
        console.error('Erro ao reenviar resultados imediatamente:', erro)
      })
    }

    return {
      sucesso: true,
      resultado: resultadoSalvo,
    }
  })
}
