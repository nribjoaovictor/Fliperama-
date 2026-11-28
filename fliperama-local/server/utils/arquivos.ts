import { mkdir, open, rename, rm } from 'node:fs/promises'
import path from 'node:path'

/**
 * Grava conteúdo em arquivo temporário com fsync e renomeação atômica.
 */
export async function gravarArquivoAtomico(
  caminhoDestino: string,
  conteudo: string
): Promise<void> {
  await mkdir(path.dirname(caminhoDestino), { recursive: true })
  const caminhoTmp = `${caminhoDestino}.tmp`
  let handle
  try {
    handle = await open(caminhoTmp, 'w')
    await handle.writeFile(conteudo, 'utf-8')
    await handle.sync()
  } catch (erro) {
    if (handle) {
      await handle.close().catch(() => {})
    }
    await rm(caminhoTmp, { force: true }).catch(() => {})
    throw erro
  }
  await handle.close()

  try {
    await rename(caminhoTmp, caminhoDestino)
  } catch (erro) {
    await rm(caminhoTmp, { force: true }).catch(() => {})
    throw erro
  }
}
