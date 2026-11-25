import type { ResultadoPartida } from './filaResultadosService'
import { obterConfiguracaoG1 } from './configService'
import { fetchComTimeout } from '../utils/http'
import { extrairMetricasDefinidas } from '../utils/metricas'

const IDS_ANTIGOS: Record<string, string> = {
  '1': 'orbita-do-saber',
  '2': 'logica-em-dungeon',
  '3': 'corrida-contra-o-sino',
}

const STATUS_REJEICAO_DEFINITIVA = new Set([400, 404, 409])

export type ResultadoEnvioG1 =
  | { status: 'enviado'; httpStatus: number; duplicada: boolean }
  | { status: 'rejeitado'; httpStatus: number; codigo: string; erro: string }
  | { status: 'transitorio'; httpStatus?: number; erro: string }

export function normalizarJogoId(jogoId: unknown): string {
  const valor = String(jogoId)
  return IDS_ANTIGOS[valor] ?? valor
}

export function formatarPlacar(resultado: ResultadoPartida) {
  const jogoId = normalizarJogoId(resultado.jogoId)

  return {
    id_partida: resultado.id,
    jogo: jogoId,
    jogo_id: jogoId,
    jogador: resultado.apelido.trim().toUpperCase().slice(0, 9),
    pontos: resultado.pontuacao,
    ...extrairMetricasDefinidas(resultado),
    feedback: {
      nota: resultado.avaliacao,
    },
    nota: resultado.avaliacao,
    ...(resultado.jogadoEm ? { jogado_em: resultado.jogadoEm } : {}),
  }
}

async function lerJsonSeguro(resposta: Response): Promise<Record<string, unknown> | null> {
  try {
    const parsed = await resposta.json()
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

export async function enviarPlacarParaG1(
  resultado: ResultadoPartida,
  opcoes?: { timeoutMs?: number }
): Promise<ResultadoEnvioG1> {
  const { apiUrl, tokenEstacao, syncTimeoutMs } = obterConfiguracaoG1()
  const timeoutMs = opcoes?.timeoutMs ?? syncTimeoutMs

  try {
    const resposta = await fetchComTimeout(
      `${apiUrl}/api/placares`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${tokenEstacao}`,
        },
        body: JSON.stringify(formatarPlacar(resultado)),
      },
      timeoutMs
    )

    const corpo = await lerJsonSeguro(resposta)

    if (resposta.ok) {
      return {
        status: 'enviado',
        httpStatus: resposta.status,
        duplicada: Boolean(corpo?.duplicada),
      }
    }

    const codigo =
      typeof corpo?.codigo === 'string' ? corpo.codigo : `HTTP_${resposta.status}`
    const erro =
      typeof corpo?.erro === 'string' ? corpo.erro : `Erro HTTP ${resposta.status}`

    if (STATUS_REJEICAO_DEFINITIVA.has(resposta.status)) {
      return {
        status: 'rejeitado',
        httpStatus: resposta.status,
        codigo,
        erro,
      }
    }

    return {
      status: 'transitorio',
      httpStatus: resposta.status,
      erro: `${codigo}: ${erro}`,
    }
  } catch (erro) {
    return {
      status: 'transitorio',
      erro: erro instanceof Error ? erro.message : 'Falha de conexão com a API G1',
    }
  }
}

export async function enviarResultadoParaG1(
  resultado: ResultadoPartida
): Promise<boolean> {
  const envio = await enviarPlacarParaG1(resultado)
  return envio.status === 'enviado'
}
