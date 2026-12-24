# Consolidação de branches — 2026-12-22

## Base proposta

- main antes da consolidação: `6b95b93b7f6c36ba16970a862e29ea86e7683a6d`
- base cumulativa: `c9a7007e90ad9d6ecbbf39d1c2ba201609543525` (feat/render-free-migration)
- a base inclui o histórico de feat/media-engine-production-compat, Baileys v7 e os marcos anteriores de IA. O teste histórico do cofre passou; isso não substitui a regressão da consolidação.

## Melhorias adicionais nesta proposta

- Renderer de tabela em imagem e testes, a partir de release/visual-table (`b1e5c6fd0b1c265bcccfb7cd700ea8b1967d1c5b`); integração mantém a autorização atual e formatos nativos/texto.
- Compatibilidade HTTPS com domínio Railway permitido e correção de timeout do cliente de mídia, extraídas de feat/runner-media-direct-client (`0114518892b87201b03679ee912eadc0b06a93ee`). Preservado o fluxo existente de pesquisa, opções de formato e entrega; sem ativar novas rotas de aquisição de mídia.
- README, inventário e CI do cofre/container em pull requests para main.

## Inventário e política de integração

| Branch ou conjunto | Tratamento |
| --- | --- |
| feat/ai-agent-orchestrator, ai-command-registry, ai-developer-agent, ai-final-audit, ai-function-calling, ai-github-integration, ai-hosting-integration, ai-live-update, ai-natural-conversation, ai-persistent-memory, ai-personality-engine, ai-rich-messages, ai-terminal-sandbox, ai-whatsapp-tools | Históricos contidos na base cumulativa |
| feat/baileys-v7-migration, feat/media-engine-production-compat, feat/media-social-dl-245, feat/catalog-fallback, feat/play-cover-video, feat/play-savetube-audio, feat/resolve-reviewed-external-recording, feat/runner-media-integration | Históricos contidos na base |
| stable/v1.0.0, fix/play-production-install | Históricos ancestrais |
| feat/ai-terminal-v2, release/visual-table | Portabilidade seletiva da tabela em imagem; workflow histórico não sobrescreve versão atual |
| feat/runner-media-direct-client | Compatibilidade de transporte portada; fluxo direto de áudio diverge do contrato atual e requer teste integrado |
| feat/ytdlp-on-demand-play | Alternativa de fluxo de mídia divergente; requer conciliação com a versão atual, sem substituir recursos funcionais |
| audit/plogme-2-2-27 | Auditoria experimental preservada fora da base principal |
| experiment/savetube-config, experiment/social-dl-143-smoke, experiment/social-dl-authorized-source, test/ytmp3-live-provider | Experimentos preservados; não incorporar automaticamente |

Nenhuma branch histórica deve ser apagada antes de confirmar ancestralidade, conteúdo equivalente e ausência de referências por hospedagens/CI. Não ativar deploy, pareamento ou migração de dados como parte da consolidação. As configurações e credenciais permanecem fora do Git.

## Atualização de dependências — 2026-12-23

Removida a dependência indisponível social-dl 2.4.5 e seus adaptadores experimentais. O CI do código atual será executado em Node.js 24. O histórico não foi reescrito.
