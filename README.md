# Runner Bot

Bot de WhatsApp em Node.js (CommonJS), com Baileys, comandos, mensagens interativas e integrações de IA.

## Estrutura

| Caminho | Responsabilidade |
| --- | --- |
| `src/commands/` | Comandos do bot |
| `src/core/` | Conexões, ciclo de vida e execução |
| `src/utils/` | Serviços, integrações e utilitários |
| `src/config/` | Configurações da aplicação |
| `src/database/` | Persistência local e acesso a dados |
| `scripts/` | Utilitários de validação e operação |
| `tests/` | Testes automatizados |
| `docs/` | Documentação técnica |

## Desenvolvimento

Runtime de referência: Node.js 24. Consulte os Dockerfiles para dependências nativas, FFmpeg e ambiente de execução. Instale as dependências a partir do lockfile (`npm ci`) e execute `npm test` em ambiente isolado, sem contas ou credenciais reais. Alguns testes dependem de ferramentas nativas e Docker; veja o GitHub Actions.

## Operação e segurança

- Não publique `.env`, arquivos de sessão, tokens ou backups privados.
- Não inicie dois processos de produção sobre a mesma sessão.
- `Dockerfile.render` inicia em modo preflight por padrão. A validação do cofre não exige conexão com WhatsApp.
- O ambiente de recuperação e o Media Engine são serviços independentes; não são atualizados automaticamente por este documento.
- O comando `botinfo tabela imagem` oferece alternativa visual local, sujeita às mesmas permissões do comando de tabela; as variantes existentes são preservadas.

## Branches

A proposta de consolidação parte da versão cumulativa documentada em [docs/branch-consolidation.md](docs/branch-consolidation.md). Alterações de produção dependem de testes, revisão e implantação separada. As branches históricas permanecem disponíveis até verificação de compatibilidade e de referências externas.
