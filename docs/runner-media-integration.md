# Runner Media Engine / Runner Bot

Este PR substitui o fluxo play/ytplay/playmusic e os aliases playaudio/playdoc/ytmp3 por biblioteca local autorizada. Mantém o estilo e quick replies do WhatsApp. Não há fallback para download arbitrário de plataformas. Outros comandos de download fora desse fluxo não foram modificados. A busca de metadados MusicBrainz é informativa quando nenhuma mídia local está disponível. A primeira faixa autorizada encontrada é exibida; refine a pesquisa para selecionar outra. Somente formatos possíveis aparecem. Botões anteriores, expirados (5 minutos), de outro usuário/chat/sessão ou já consumidos são rejeitados. A fila local permite um processamento simultâneo; a engine mantém seus próprios limites. O POST não é repetido automaticamente. O polling é limitado a cinco consultas, a cada 5 s, para não esgotar o rate limit; jobs demorados podem continuar na engine sem envio automático. O download é limitado a 50 MiB, valida MIME e SHA-256 e não segue redirects. Não expõe chave, URL de download, caminhos ou evidência na conversa.

## Implantação

Implante primeiro o PR da biblioteca no runner-media-engine e valide o endpoint privado. No serviço runner-bot, defina RUNNER_MEDIA_URL=http://runner-media-engine.railway.internal:8080 e RUNNER_MEDIA_API_KEY por referência ao segredo API_KEY do serviço runner-media-engine. Não faça commit da chave. A configuração da API deve estar online antes do merge/rollout do bot. No volume do media engine, um operador registra exclusivamente mídia própria ou licenciada para processamento e redistribuição; consulte docs/runner-bot-integration.md da engine. Por exemplo, registre o áudio sintético Runner Test e execute 7play Runner Test no WhatsApp, clique Documento, compare formato e tamanho; repita para áudio. Vídeo exige fonte com stream de vídeo autorizado. Não altere sessões, volume do bot ou banco ao implantar este PR. Para rollback, reverta o commit de integração no bot; não remova dados nem volumes.

## Testes

node --test tests/runner-media.test.js

Os testes de contrato usam servidor HTTP local e mocks de envio Baileys, sem rede pública, credenciais reais ou conta WhatsApp. A validação real no WhatsApp continua necessária.
