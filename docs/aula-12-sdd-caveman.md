# Entrega Aula 12 — Caveman + Spec-Kit (`Fliperama-`)

## 1. Lista de Exercícios Refeita
1. **Diagnóstico de verbosidade:** Mapeados trechos redundantes e afirmações sem métrica formal (`100%`, `70/30%`, `Retenção Integral`) em `teste-perda-informacao.md` e `tasks.md`, classificados por impacto em tempo, custo cognitivo e janela de contexto.
2. **Compressão em 3 níveis (`lite`, `full`, `ultra`):**
   - **Lite:** A validação do registro anônimo precisa checar matrícula (12 dígitos), apelido (1–9, `A-Z`/`0-9`, sem espaços internos) e termos em `config.json`, sem persistir inválidos.
   - **Full:** `config.json` bloqueia termos ofensivos; validar matrícula (12 dígitos) e apelido (`1–9`, `A-Z`/`0-9`, sem espaço). Inválidos não salvam.
   - **Ultra:** Validar matrícula/apelido/`config.json`; rejeitar inválidos. *(Perda de rastreabilidade: omite regex/tamanho exato e fonte dos termos).*
3. **Auditoria cruzada Spec-Kit + Caveman:** Cruzamento entre `spec.md`, `plan.md`, `tasks.md` e `FR-008` apontou:
   - **Tarefa faltante:** `T012 [US2/FR-008]` (exclusão de `ANON` no ranking).
   - **Critérios ausentes:** `T003` (atomicidade/queda/UUID), `T006` (contraste a 2 m), `T007`/`T008` (validação completa + `config.json`).
   - **Paridade pendente:** `T009`/`T010`/`T011` sem suíte compartilhada definida.
4. **Teste cego de perda de informação:** Executado na branch `feature/teste-perda-informacao` com auditoria via Copilot Chat. Identificou lacunas verificáveis e levou à criação das seções 3 e 4 em `teste-perda-informacao.md`.
5. **Diff, commit e PR enxutos:** Revisões padronizadas no formato `linha/seção — divergência — correção` e commits em Conventional Commits (`docs(sdd): ...`).

## 2. Relatório: Como o Trabalho Foi Feito com SDD + IA
- **Fonte de verdade (SDD):** A feature `003-registro-anonimo` foi auditada diretamente contra `spec.md`, `plan.md`, `tasks.md` e `FR-008`, evitando invenção de requisitos ou dependências externas.
- **Comunicação enxuta (Caveman):** Revisão em duas camadas — validação técnica no Copilot Chat e compressão do formato de saída sem perder causa, decisão, consequência, risco e teste.
- **Controle de qualidade:** Percentuais sem base foram removidos e cada lacuna virou uma alteração rastreável em `tasks.md`.
- **Pendência explícita:** `T006` em `PENDENTE_MEDICAO_FISICA` (aferição presencial de contraste e legibilidade a 2 m no quiosque).

## 3. To-Do List (Consolidada)
- [x] 1. Congelar artefato base do Fliperama- (`spec.md` / `tasks.md`)
- [x] 2. Rodar diagnóstico de verbosidade e tabela de custos
- [x] 3. Gerar versões lite, full e ultra das tarefas do Fliperama-
- [x] 4. Registrar resultado do teste cego (`feature/teste-perda-informacao`)
- [x] 5. Consolidar relatório SDD + IA e abrir PR no Fliperama-