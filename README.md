# Minha Gestão · Vue 3 + Supabase

A aplicação usa Vue, Vite, Router, Pinia e Supabase Auth. A fonte de verdade financeira é PostgreSQL. O armazenamento anterior é consultado somente quando a pessoa solicita importar o legado.

## Preparar o projeto Supabase

1. Use um projeto Supabase de desenvolvimento separado. Ative login por e-mail e senha, confirmação de e-mail e recuperação. Configure o Site URL para a URL da aplicação e autorize o mesmo endereço de origem e a rota `/redefinir` nas URLs de redirecionamento. Para Vite local, normalmente são `http://localhost:5173/` e `http://localhost:5173/redefinir`. Use sempre a mesma origem. O fluxo PKCE precisa retornar ao navegador que iniciou a operação. Para testar envio de e-mail com mais contas, configure o SMTP apropriado ao projeto.
2. Aplique os SQL de `supabase/migrations` em ordem. Pode usar o SQL Editor do projeto de desenvolvimento, executando um arquivo por vez, ou a CLI já autorizada para esse projeto, com `supabase link --project-ref <REF_DE_DESENVOLVIMENTO>` e `supabase db push`. Confira o projeto vinculado antes de aplicar. Para uma instância já iniciada pela CLI local, use `supabase db push --local`. Os SQL em `supabase/tests` são exclusivos de testes.
3. Copie `.env.example` para `.env.local` e informe a URL do projeto em `VITE_SUPABASE_URL` e a chave **publicável** `sb_publishable_...` em `VITE_SUPABASE_PUBLISHABLE_KEY`. O cliente aceita HTTPS e HTTP apenas em loopback. Chaves secretas e service-role ficam fora do cliente.
4. Execute `npm install` se as dependências ainda não estiverem instaladas e depois `npm run dev`. Abra o endereço mostrado pelo Vite. Em um servidor estático futuro, as rotas do Vue precisam voltar a `index.html`.

## Modelo e permissões

| Tabela | Relacionamentos e finalidade |
| --- | --- |
| `profiles` | Perfil vinculado a `auth.users`. Nome visível para a própria pessoa e seus colegas de família. |
| `households`, `household_members` | Família e associação de perfis. Somente as RPCs controladas criam família ou associação. Uma pessoa responsável gerencia convites. |
| `household_invitations` | Destinatário, hash do código, validade, revogação e consumo. O código original só é devolvido ao criar o convite. |
| `financial_entries` | Receitas, despesas e transferências em centavos. Guarda competência, vencimento, baixa, parcelas, rateio, responsáveis, origem e recorrência da ocorrência. |
| `financial_rules` | Parcelas de recorrência por vigência, dia e valor. Uma referência de lançamento só pode apontar a uma regra com a mesma família, escopo e proprietário aplicável. |
| `financial_investments` | Dado de CDI e saldos dos dois cofrinhos por carteira individual ou compartilhada. |
| `financial_history_issues` | Ocorrências de revisão do histórico. O importador as grava como individuais. |

Categorias são um enum com os valores usados na aplicação atual. Pagamentos, rateios e contagem de parcelas são campos tipados do lançamento. O modelo preserva uma transferência como uma movimentação única, conforme a aplicação anterior. As projeções são feitas por carteira, com o mesmo teto e arredondamento do cálculo original. Os totais das despesas compartilhadas usam a parte registrada para a pessoa responsável. A outra parte já registrada no rateio não entra novamente nesses totais.

A RLS limita cada operação financeira à família autorizada e, no escopo individual, ao proprietário. Campos de auditoria e revisão são definidos no servidor. Família e proprietário não podem ser alterados arbitrariamente. Alterar o escopo exige ação explícita no formulário. Tornar compartilhado em individual é restrito à pessoa que criou o registro, e os vínculos de recorrência impedem cruzar escopos. Pagadores e participantes precisam pertencer à mesma família.

A aplicação verifica revisões em edição e exclusão, e atualiza os dados após uma operação. Outras sessões são consultadas a cada 12 segundos enquanto a aba está visível e ao retornar o foco. Essa estratégia utiliza as mesmas consultas sujeitas a RLS. A geração em lote usa uma RPC atômica e a chave única da regra e competência. A paginação por ID mantém cada resposta do servidor limitada. Sair ou trocar de família limpa a memória da interface e cancela as leituras da sessão anterior.

## Validar duas pessoas

1. Crie duas contas sintéticas em navegadores ou perfis separados, confirme os dois e-mails e entre com a primeira.
2. Em **Perfil e família**, crie um ambiente. Gere um convite para o e-mail exato da segunda conta. Compartilhe o link por um canal privado. A tela gera o link e a pessoa responsável o encaminha.
3. Na segunda conta, abra o link ou cole o código em **Aceitar convite**. O código expira em 48 horas e só funciona com o e-mail confirmado do destinatário. A segunda pessoa pode editar registros compartilhados. O gerenciamento de convites continua restrito à pessoa responsável.
4. Crie um lançamento individual e um compartilhado com a primeira conta. Confirme que a segunda só vê o compartilhado, inclusive no calendário, gráfico e exportação. Edite o compartilhado na segunda conta, retorne à primeira e verifique a atualização. Repita com edição simultânea. Confira a proteção contra versão desatualizada.
5. Com uma terceira conta de teste em outra família, verifique o isolamento. Teste recuperação, redefinição, logout e troca de usuário no projeto de desenvolvimento configurado.

## Trazer o histórico posteriormente

1. No app anterior, exporte um backup JSON. Se rodou em outra origem, abra a versão anterior no navegador em que os dados estão salvos.
2. Depois de entrar na família correta, use **Histórico e backup → Importar arquivo**. O arquivo é validado e a prévia roda localmente. A leitura controlada do LocalStorage anterior também está disponível quando ambas as aplicações compartilham a origem.
3. Escolha o escopo e associe o responsável, o pagador e a outra pessoa do rateio conforme o histórico. Use as exceções para registros que exigem classificação própria. Confira a lista de ambiguidades e os números da prévia. Os vínculos de recorrência precisam manter o mesmo escopo. Registros sem associação válida ficam de fora.
4. Confirme explicitamente a gravação dos elegíveis. O banco preserva os existentes, e o relatório distingue os importados, ignorados e rejeitados. A repetição com o mesmo escopo e os mesmos identificadores não duplica dados.
5. Para trazer somente o histórico e as ocorrências antigas, a tela aceita o `dados.js` original como texto JSON encapsulado. Ele não é executado nem copiado para o bundle. Para regras atualizadas e saldos, prefira o backup JSON.

## Testes

- `npm run build`
- `node --test tests/finance.test.js`
- `bash supabase/tests/run-postgres.sh` aplica as migrations em PostgreSQL 16 descartável e testa as políticas com três identidades sintéticas e duas sessões concorrentes. A imagem `postgres:16-alpine` precisa existir localmente. O shim simula apenas o esquema Auth e a leitura da identidade JWT. Este teste executa PostgreSQL e RLS reais, mas não testa e-mail, JWT HTTP, PostgREST nem o Auth hospedado.

A validação de login por e-mail, SMTP, redirecionamentos e uso ponta a ponta requer um projeto Supabase de desenvolvimento. Guarde arquivos pessoais fora de `src` e `public`.

### Importar Controle de Contas em XLSX

Em **Histórico e backup → Importar Controle de Contas**, selecione uma cópia XLSX. O navegador lê a pasta em um worker local e mostra todas as abas, as competências reconhecidas e os valores em cache. As abas anuais fornecem candidatos. As complementares ficam no inventário.

Na prévia, confirme categoria, escopo e responsável. Uma divisão pode ser mantida pelo valor registrado ou confirmada como rateio quando o total e a participação forem verificáveis. Se confirmar, associe a outra pessoa. Competências repetidas começam fora da seleção. Registros marcados para revisão ficam fora dos totais do painel até serem resolvidos. O total de um financiamento permanece na evidência da origem. Só o valor unitário do mês compõe o lançamento.

O CSV de conciliação contém uma linha por bloco e subtotais anuais. A conciliação usa os valores registrados para comparar receitas, despesas, transferências e saldo com o fechamento da planilha. Depois da revisão, **Confirmar envio ao Supabase** solicita a autorização do lote e usa a RPC existente. A chave de origem combina aba e célula. A prévia também consulta as origens visíveis já importadas. Reexportações em que as linhas mudaram de posição exigem uma nova conferência de duplicidades. Nenhuma recorrência é criada pelo importador XLSX.

Execute `node --test tests/*.test.js` para os testes sintéticos de leitura e classificação. O roteiro PostgreSQL inclui o teste do payload XLSX real gerado de uma planilha sintética.
# som-
