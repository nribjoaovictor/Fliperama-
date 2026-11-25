import type { RankingJogo } from '../../types/Ranking'
import { calcularPosicaoPrevista } from './rankingUtils'
import './RankingPainel.css'

type RankingPainelProps = {
  ranking: RankingJogo | null
  pontuacaoAtual?: number
  limiteExibicao?: number
}

export function RankingPainel({
  ranking,
  pontuacaoAtual,
  limiteExibicao = 5,
}: RankingPainelProps) {
  if (!ranking) {
    return null
  }

  const oficial = ranking.origem === 'oficial'
  const entradasVisiveis = ranking.entradas.slice(0, limiteExibicao)
  const posicaoPrevista =
    pontuacaoAtual !== undefined
      ? calcularPosicaoPrevista(ranking.entradas, pontuacaoAtual)
      : null

  return (
    <section className="ranking-painel" aria-label="Ranking do jogo">
      <header className="ranking-painel-cabecalho">
        <h2>RANKING</h2>
        <span
          className={
            oficial
              ? 'ranking-selo ranking-selo-oficial'
              : 'ranking-selo ranking-selo-local'
          }
        >
          {oficial ? 'OFICIAL' : 'LOCAL'}
        </span>
      </header>

      {entradasVisiveis.length === 0 ? (
        <p className="ranking-painel-vazio">Nenhuma pontuação registrada ainda.</p>
      ) : (
        <ol className="ranking-painel-lista">
          {entradasVisiveis.map((entrada) => (
            <li key={`${entrada.posicao}-${entrada.apelido}`} className="ranking-painel-item">
              <span className="ranking-posicao">#{entrada.posicao}</span>
              <span className="ranking-apelido">{entrada.apelido}</span>
              <strong className="ranking-pontos">{entrada.pontos} PTS</strong>
            </li>
          ))}
        </ol>
      )}

      {posicaoPrevista !== null && (
        <p className="ranking-previa">
          SUA PONTUAÇÃO ENTRARIA EM <strong>#{posicaoPrevista}</strong>
        </p>
      )}
    </section>
  )
}
