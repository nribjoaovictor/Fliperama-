export type EntradaRanking = {
  posicao: number
  apelido: string
  pontos: number
  jogado_em: string
  origem: 'oficial' | 'local'
}

export type RankingJogo = {
  jogoId: string
  origem: 'oficial' | 'local'
  sincronizadoEm: string | null
  entradas: EntradaRanking[]
}
