import {
  buscarFilaResultados,
  moverResultadoParaRejeitadas,
  registrarTentativaFalha,
  removerResultado,
} from './filaResultadosService'

import { enviarPlacarParaG1 } from './envioResultadosService'

export const INTERVALOS_BACKOFF_MS = [5_000, 15_000, 60_000, 300_000] as const

export function calcularProximoIntervaloMs(tentativasFalhas: number): number {
  const indice = Math.min(
    Math.max(0, tentativasFalhas - 1),
    INTERVALOS_BACKOFF_MS.length - 1
  )
  return INTERVALOS_BACKOFF_MS[indice]
}

export type OpcoesReenvio = {
  respeitarBackoff?: boolean
  agora?: number
}

let reenvioEmAndamento = false

export async function reenviarPendentes(opcoes: OpcoesReenvio = {}) {
  if (reenvioEmAndamento) {
    return
  }

  reenvioEmAndamento = true
  try {
    const respeitarBackoff = opcoes.respeitarBackoff ?? false
    const agora = opcoes.agora ?? Date.now()
    const fila = await buscarFilaResultados()

    for (const resultado of fila) {
      if (respeitarBackoff && resultado.proximaTentativaEm) {
        const proximaMs = Date.parse(resultado.proximaTentativaEm)
        if (Number.isFinite(proximaMs) && agora < proximaMs) {
          continue
        }
      }

      const envio = await enviarPlacarParaG1(resultado)

      if (envio.status === 'enviado') {
        await removerResultado(resultado.id)
        console.log(`Resultado ${resultado.id} enviado com sucesso.`)
        continue
      }

      if (envio.status === 'rejeitado') {
        await moverResultadoParaRejeitadas(resultado.id, {
          httpStatus: envio.httpStatus,
          codigo: envio.codigo,
          erro: envio.erro,
        })
        console.warn(
          `Resultado ${resultado.id} movido para rejeitadas (${envio.httpStatus} ${envio.codigo}).`
        )
        continue
      }

      const tentativas = (resultado.tentativas ?? 0) + 1
      const proximaTentativaEm = new Date(
        agora + calcularProximoIntervaloMs(tentativas)
      ).toISOString()

      await registrarTentativaFalha(
        resultado.id,
        tentativas,
        proximaTentativaEm,
        envio.erro
      )
    }
  } finally {
    reenvioEmAndamento = false
  }
}