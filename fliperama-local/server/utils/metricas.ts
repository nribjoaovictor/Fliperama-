export type MetricasPartida = {
  duracao_s?: number
  acertos?: number
  erros?: number
  tema?: string
}

/**
 * Extrai apenas as métricas opcionais definidas sem incluir chaves undefined.
 */
export function extrairMetricasDefinidas(origem: MetricasPartida): MetricasPartida {
  return {
    ...(origem.duracao_s !== undefined ? { duracao_s: origem.duracao_s } : {}),
    ...(origem.acertos !== undefined ? { acertos: origem.acertos } : {}),
    ...(origem.erros !== undefined ? { erros: origem.erros } : {}),
    ...(origem.tema !== undefined ? { tema: origem.tema } : {}),
  }
}
