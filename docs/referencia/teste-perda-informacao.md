# Teste de Perda de Informação — Feature `003-registro-anonimo` (Base: F2 / DSM)

Auditoria de rastreabilidade entre os artefatos de planejamento da EaD 07 (`constitution.md`, `features-fim-a-fim.md` e `dsm.md`) e os artefatos gerados pelo GitHub Spec-Kit (`spec.md`, `plan.md` e `tasks.md`) para o Fliperama Local (Grupo 03).

---

## 1. Tabela de Rastreabilidade (Origem EaD 07 → Artefatos Spec-Kit)

| Transição | O que o grupo definiu na Origem (EaD 07) | O que o Spec-Kit gerou (Destino) | Classificação | Impacto no Produto / Critério de Aceite |
| :--- | :--- | :--- | :--- | :--- |
| **F2 (`features-fim-a-fim.md`) → `spec.md`** | Coleta de matrícula (12 dígitos) + apelido (1–9 caracteres, `A-Z`/`0-9`, caixa automática, sem espaços internos), com filtro de termos ofensivos via `config.json`. | Matrícula tornou-se opcional (`FR-004`); criado botão **JOGAR SEM IDENTIFICAÇÃO** (`FR-001`); filtro de termos ofensivos removido do escopo (*Assumptions*). | **Distorção + Perda (Omissão)** | Risco de apelidos ofensivos ou malformados passarem sem bloqueio. **Correção exigida:** definir em `config.json` os termos bloqueados; validar espaço interno, apelido inválido e matrícula inválida; confirmar que campo inválido não é salvo. |
| **`constitution.md` → `spec.md` / `tasks.md`** | Navegação 100% por teclado (`Tab`/`Enter`), foco visível, alto contraste a 2 m, erros em `pt-BR` e testes com `node --test`. | Preservado parcialmente em `FR-002`, `FR-007` e nas tarefas `T003`, `T005`, `T006` e `T007`. | **Retenção Parcial (Exige medição)** | Evitar tratar como "retenção integral": é necessário separar e testar cada requisito individualmente — teclado (`Tab`+`Enter`), contraste e legibilidade mensuráveis a 2 m (pendente em `T006`), mensagens de erro em `pt-BR` e execução de `node --test`. |
| **`constitution.md` (Princípio III) → `tasks.md`** | Toda escrita persistente em disco deve usar persistência atômica (*write-then-rename*), com UUID/idempotência em reenvio e retry após falha local preservando pontuação/avaliação. | `tasks.md` verifica persistência na fila (`T003`), mas não explicita validação de escrita atômica (arquivo temporário + renomeação) nem prova de corte de energia na gravação do registro anônimo. | **Perda Parcial** | Risco de corrupção ou duplicação offline sem teste verificável. **Correção exigida:** testar escrita em arquivo temporário + renomeação e reinício após queda abrupta, mantendo o mesmo UUID/identificador no reenvio; referenciar o *Constitution Check III* do `plan.md`. |
| **`dsm.md` → `tasks.md`** | A DSM indicava que a tela de identificação (E3) poderia avançar em paralelo sem esperar regras de backend. | `tasks.md` bloqueou o frontend (`T005`) atrás da refatoração da rota Fastify (`T002`) e do teste falho de backend (`T003`). | **Decisão Técnica (Não contradiz DSM)** | Tarefa técnica adotada para congelar o contrato HTTP antes da UI; não contradiz a paralelização geral prevista na DSM. |

---

## 2. Análise e Conclusões do Teste

1. **Taxa de Retenção (Sem percentuais arbitrários):** A afirmação anterior de "100%" e "70/30%" foi removida por não ter denominador formal. A cobertura deve ser medida apenas pela contagem direta de requisitos verificáveis:
   - *Constitution:* navegação por teclado, erros em `pt-BR` e `node --test` possuem rastreabilidade; contraste a 2 m e persistência atômica em queda de energia ainda precisam de teste explícito.
   - *Feature F2:* criação do fluxo anônimo (`FR-001`) e matrícula opcional (`FR-004`) foram mapeados, mas o filtro de `config.json` e as regras estritas de validação de apelido/matrícula ficaram pendentes.
2. **Onde ocorreu o maior vazamento:** Existe uma divergência observável entre o documento base (`docs/planejamento/features-fim-a-fim.md`) e a `spec.md` gerada (especialmente a remoção do filtro de termos ofensivos em *Assumptions*). É necessário confirmar a decisão registrada na **Issue #17** antes de declarar desatualização formal da documentação antiga.
3. **Comparação DSM vs. `tasks.md`:** A sequência adotada (`T002` e `T003` antes de `T005`) reduz risco de integração, mas não garante sozinha paridade entre servidor e interface: `T007`/`T008`/`T009` criam a cobertura esperada, e `T010`/`T011` devem verificar conformidade via testes compartilhados antes da revisão.
4. **Veredito sobre SDD:** A abordagem *spec-anchored* evitou invenção de dependências externas e manteve o foco em offline/teclado. Contudo, exige vigilância humana ativa nas seções **Assumptions**, **Edge Cases** e **FR-008** para evitar que requisitos da EaD 07 sejam silenciosamente descartados ou fiquem sem teste verificável.

## 3. Critérios Executáveis Pendentes (Fechamento da Auditoria)

| Critério / Requisito | Tarefa Alvo | Caso / Assert Executável Exigido | Evidência de Conclusão |
| :--- | :--- | :--- | :--- |
| **Config e validação (`F2` / `config.json`)** | `tasks.md` (validações) | Rejeitar matrícula fora de 12 dígitos; rejeitar apelido fora de `1–9` (`A-Z`/`0-9`) ou com espaço interno; bloquear termos listados em `config.json`; assert de que nenhum registro inválido é persistido. | Teste `node --test` com fixtures de entrada válida, inválida e bloqueada. |
| **Contraste e legibilidade a 2 m** | `T006` | Medir razão de contraste (WCAG AA/AAA), tamanho de fonte em `px`/`rem` e foco visível via `Tab`/`Enter`; registrar valor medido ou marcar explicitamente como `PENDENTE_MEDICAO_FISICA`. | Log/print ou asserção de token de tema + nota de status. |
| **Persistência atômica, queda e UUID** | `T003` / `plan.md` (Check III) | Simular falha na gravação (`write-then-rename`), queda abrupta e reinício; assert de que a fila mantém o mesmo `UUID`/identificador no reenvio (sem duplicar). | Teste de integração/unidade com mock de FS e reenvio idempotente. |
| **Paridade servidor ↔ UI ↔ fila** | `T009`, `T010`, `T011` | Compartilhar o mesmo schema/fixture de validação entre backend, frontend e fila; assert de que erro/aceite idêntico ocorre nas três camadas (incluindo checagem visual/contraste em `T010`). | Suite compartilhada rodando em `node --test` + checklist de `T011`. |
| **Exclusão de `ANON` no ranking** | `FR-008` | Submeter sessão anônima (`ANON`) e consultar o ranking; assert de que `ANON` não aparece na ordenação nem altera posições de jogadores identificados. | Teste de contrato/integração no endpoint e na UI do ranking. |

## 4. Tasks Necessárias em `tasks.md`

- Ajustar `T003`: incluir assert de arquivo temporário + renomeação, reinício após queda abrupta e preservação do mesmo UUID em reenvios idempotentes.
- Ajustar `T006`: registrar medição física ou automatizável de contraste e legibilidade a 2 m, além do foco visível por `Tab`/`Enter`.
- Ajustar `T007` e `T008`: adicionar fixtures e asserts compartilhados para matrícula de 12 dígitos, apelido de 1–9 `A-Z/0-9`, espaços internos e termos bloqueados por `config.json`.
- Ajustar `T009`: consumir o mesmo schema/fixture de validação do backend e da fila, sem regras divergentes na interface.
- Ajustar `T010`: executar a suite compartilhada junto com os testes existentes, build e lint.
- Ajustar `T011`: tornar os cenários de `T006`, `T009`, persistência/UUID e ranking parte obrigatória da evidência de revisão.
- Adicionar `T012 [US2/FR-008]`: consultar o ranking após enviar `ANON` e assertar que `ANON` não aparece nem altera a posição dos identificados.