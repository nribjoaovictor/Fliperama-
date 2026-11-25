import { useState, useEffect } from 'react'

import Atracao from './pages/Atracao/Atracao'
import Identificacao from './pages/Identificacao/Identificacao'
import Jogos from './pages/Jogos/Jogos'
import Jogo from './pages/Jogo/Jogo'
import Resultado from './pages/Resultado/Resultado'
import type { Jogo as TipoJogo } from './types/Jogo'
import type { DadosPlacar } from './pages/Jogo/extrairPontuacao'
import { enviarResultado, verificarServidorLocal } from './service/apiLocal'
import { Manage } from './pages/Manage/Manage'


function App() {
  const [tela, setTela] = useState('atracao')
  const [jogoSelecionado, setJogoSelecionado] = useState<TipoJogo | null>(null)
  const [dadosPlacar, setDadosPlacar] = useState<DadosPlacar | null>(null)
  const [avaliacao, setAvaliacao] = useState<number | null>(null)

  useEffect(() => {
    async function testarServidor() {
      try {
        const dados = await verificarServidorLocal()
        console.log('Fastify respondeu:', dados)
      } catch (erro) {
        console.error('Erro ao conectar com Fastify:', erro)
      }
    }

    testarServidor()
  }, [])

  function voltarInicio() {
    setJogoSelecionado(null)
    setDadosPlacar(null)
    setAvaliacao(null)
    setTela('atracao')
  }

  function SelecionarJogo(jogo: TipoJogo) {
    setJogoSelecionado(jogo)
    setDadosPlacar(null)
    setAvaliacao(null)
    setTela('jogo')
  }

  function FinalizarJogo(placar: DadosPlacar) {
    setDadosPlacar(placar)
    setTela('resultado')
  }

  function confirmarAvaliacao(nota: number) {
    setAvaliacao(nota)
    setTela('identificacao')
  }

  async function IdentificarJogador(matricula: string, apelido: string) {
    if (!jogoSelecionado || dadosPlacar === null || avaliacao === null) {
      throw new Error('Partida não encontrada')
    }

    const resultadoPartida = {
      matricula,
      apelido,
      jogoId: jogoSelecionado.id,
      pontuacao: dadosPlacar.pontos,
      avaliacao,
      ...(dadosPlacar.duracao_s !== undefined ? { duracao_s: dadosPlacar.duracao_s } : {}),
      ...(dadosPlacar.acertos !== undefined ? { acertos: dadosPlacar.acertos } : {}),
      ...(dadosPlacar.erros !== undefined ? { erros: dadosPlacar.erros } : {}),
      ...(dadosPlacar.tema !== undefined ? { tema: dadosPlacar.tema } : {}),
    }

    await enviarResultado(resultadoPartida)
    voltarInicio()
  }
  if (window.location.pathname === '/manage') {
      return <Manage />
  }

  if (tela === 'atracao') {
    return (<Atracao 
        onContinuar={() => setTela('jogos')}
    />)
  }

  if (tela === 'identificacao') {
    return (<Identificacao 
        onContinuar={IdentificarJogador}
    />)
  }

  if (tela === 'jogos') {
    return (
      <Jogos
        onSelecionarJogo={SelecionarJogo}
        onVoltarInicio={voltarInicio}
      />
  )}

  if (tela === 'jogo' && jogoSelecionado !== null) {
    return (
      <Jogo
        jogo={jogoSelecionado}
        onFinalizar={FinalizarJogo}
        onVoltarInicio={voltarInicio}
      />
    )
  }
  if (tela === 'resultado' && dadosPlacar !== null && jogoSelecionado !== null) {
    return (
      <Resultado
        jogoId={jogoSelecionado.id}
        pontuacao={dadosPlacar.pontos}
        onConfirmar={confirmarAvaliacao}
      />
    )
  }
  
  return null 
}


export default App
