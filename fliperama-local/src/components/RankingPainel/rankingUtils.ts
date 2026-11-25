import type { EntradaRanking } from '../../types/Ranking'

/**
 * Calcula a posição prevista de uma pontuação dentro da lista ordenada de ranking.
 */
export function calcularPosicaoPrevista(
  entradas: Pick<EntradaRanking, 'pontos'>[],
  pontuacao: number
): number {
  let acima = 0
  for (const entrada of entradas) {
    if (entrada.pontos >= pontuacao) {
      acima += 1
    }
  }
  return acima + 1
}
