export type DadosPlacar = {
  pontos: number
  duracao_s?: number
  acertos?: number
  erros?: number
  tema?: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function numeroNaoNegativo(valor: unknown): number | undefined {
  return typeof valor === 'number' && Number.isFinite(valor) && valor >= 0
    ? valor
    : undefined
}

function inteiroNaoNegativo(valor: unknown): number | undefined {
  return typeof valor === 'number' && Number.isInteger(valor) && valor >= 0
    ? valor
    : undefined
}

export function extrairDadosPlacar(
  mensagem: unknown,
  jogoEsperado: string
): DadosPlacar | null {
  if (!isRecord(mensagem) || mensagem.jogo !== jogoEsperado) {
    return null
  }

  const tipo = mensagem.type ?? mensagem.tipo
  if (tipo !== 'PLACAR' && tipo !== 'GAME_OVER') return null

  const payload = isRecord(mensagem.payload) ? mensagem.payload : undefined
  const campoPontuacao = tipo === 'PLACAR' ? 'pontos' : 'score'
  const pontos =
    numeroNaoNegativo(payload?.[campoPontuacao]) ??
    numeroNaoNegativo(mensagem[campoPontuacao])

  if (pontos === undefined) {
    return null
  }

  const duracao_s =
    numeroNaoNegativo(payload?.duracao_s) ??
    numeroNaoNegativo(payload?.duration_seconds) ??
    numeroNaoNegativo(mensagem.duracao_s) ??
    numeroNaoNegativo(mensagem.duration_seconds)

  const acertos =
    inteiroNaoNegativo(payload?.acertos) ?? inteiroNaoNegativo(mensagem.acertos)

  const erros =
    inteiroNaoNegativo(payload?.erros) ?? inteiroNaoNegativo(mensagem.erros)

  const temaBruto = payload?.tema ?? mensagem.tema
  const tema =
    typeof temaBruto === 'string' && temaBruto.trim().length > 0
      ? temaBruto.trim()
      : undefined

  return {
    pontos,
    ...(duracao_s !== undefined ? { duracao_s } : {}),
    ...(acertos !== undefined ? { acertos } : {}),
    ...(erros !== undefined ? { erros } : {}),
    ...(tema !== undefined ? { tema } : {}),
  }
}

export function extrairPontuacao(mensagem: unknown, jogoEsperado: string): number | null {
  return extrairDadosPlacar(mensagem, jogoEsperado)?.pontos ?? null
}

