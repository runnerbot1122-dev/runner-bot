# GitHub Integration — etapa 09

Consulta somente leitura do repositório runnerbot1122-dev/runner-bot, no privado do dono.

## Configuração

- Configure BOT_GITHUB_READ_TOKEN no ambiente do serviço do bot, nunca no código ou no WhatsApp.
- Use uma credencial limitada exclusivamente a esse repositório, com Metadata, Contents e Actions em leitura, sem permissões de escrita. Respeite as regras de acesso da organização e do GitHub.
- Não reutilize tokens de deploy ou administração.
- Sem credencial, o comando informa que a integração não está configurada.

## Uso

- devgithub repo: metadados e branch padrão.
- devgithub branches: até cinco branches.
- devgithub commits: até cinco commits da branch padrão (SHA e data).
- devgithub ci: até cinco execuções recentes do Actions.

O prefixo é o configurado no chat. Solicitações naturais equivalentes também estão registradas.

O cliente usa GET em endpoints fixos, não segue redirects, limita tempo, tamanho e concorrência. Não envia os resultados ao modelo. Não lê arquivos remotos, logs completos, secrets ou mensagens de commits. Não cria branches, commits, PRs ou deployments. Testes usam respostas simuladas; autenticação real deve ser validada posteriormente.
