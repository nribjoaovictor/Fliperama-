import { useEffect, useState } from 'react'
import { buscarRankingJogo } from '../../service/apiLocal'
import type { RankingJogo } from '../../types/Ranking'

/**
 * Carrega o ranking do jogo ativo cancelando atualizações obsoletas.
 */
export function useRankingJogo(jogoId: string | undefined, limite = 100): RankingJogo | null {
  const [ranking, setRanking] = useState<RankingJogo | null>(null)

  useEffect(() => {
    if (!jogoId) {
      return
    }

    let ativo = true

    async function carregar() {
      if (!jogoId) return
      const dados = await buscarRankingJogo(jogoId, limite)
      if (ativo) {
        setRanking(dados)
      }
    }

    void carregar()

    return () => {
      ativo = false
    }
  }, [jogoId, limite])

  if (!jogoId || ranking?.jogoId !== jogoId) {
    return null
  }

  return ranking
}
