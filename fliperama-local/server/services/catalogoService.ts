import { mkdir, readFile } from 'node:fs/promises'
import { gravarArquivoAtomico } from '../utils/arquivos'

const PASTA_DATA = './data'
const PASTA_JOGOS = './data/jogos'
const ARQUIVO_CATALOGO = './data/catalogo.json'

export type ItemCatalogo = {
  id: string
  nome: string
  autores: string
  caminho: string
  versao?: string
  sha256?: string
  origem?: 'api' | 'fallback'
}

export async function prepararCatalogo() {
  await mkdir(PASTA_DATA, { recursive: true })
  await mkdir(PASTA_JOGOS, { recursive: true })

  try {
    await readFile(ARQUIVO_CATALOGO, 'utf-8')
  } catch {
    await gravarArquivoAtomico(
      ARQUIVO_CATALOGO,
      JSON.stringify([], null, 2)
    )
  }
}

export async function buscarCatalogo(): Promise<ItemCatalogo[]> {
  try {
    const conteudo = await readFile(
      ARQUIVO_CATALOGO,
      'utf-8'
    )

    const parsed = JSON.parse(conteudo)
    return Array.isArray(parsed) ? (parsed as ItemCatalogo[]) : []
  } catch (erro) {
    if ((erro as NodeJS.ErrnoException).code === 'ENOENT') {
      return []
    }
    throw erro
  }
}

export async function salvarCatalogo(jogos: unknown[]) {
  await gravarArquivoAtomico(
    ARQUIVO_CATALOGO,
    JSON.stringify(jogos, null, 2)
  )
}
