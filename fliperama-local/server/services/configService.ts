const SYNC_INTERVAL_PADRAO_MS = 300_000
const SYNC_TIMEOUT_PADRAO_MS = 45_000

export type ConfiguracaoG1 = {
  apiUrl: string
  tokenEstacao: string
  syncIntervalMs: number
  syncTimeoutMs: number
}

function parseInteiroPositivo(valor: string | undefined, padrao: number): number {
  if (!valor) return padrao
  const numero = Number(valor.trim())
  if (!Number.isFinite(numero) || numero <= 0) {
    return padrao
  }
  return Math.floor(numero)
}

export function obterConfiguracaoG1(
  env: NodeJS.ProcessEnv = process.env
): ConfiguracaoG1 {
  const apiUrl = (env.API_G1?.trim() || 'http://localhost:4000').replace(/\/+$/, '')
  const tokenEstacao = env.TOKEN_ESTACAO?.trim() || 'dev-estacao'
  const syncIntervalMs = parseInteiroPositivo(env.SYNC_INTERVAL_MS, SYNC_INTERVAL_PADRAO_MS)
  const syncTimeoutMs = parseInteiroPositivo(env.SYNC_TIMEOUT_MS, SYNC_TIMEOUT_PADRAO_MS)

  return {
    apiUrl,
    tokenEstacao,
    syncIntervalMs,
    syncTimeoutMs,
  }
}

