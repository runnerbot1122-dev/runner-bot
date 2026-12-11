# Runner Media Engine / Runner Bot

Este PR substitui o fluxo play/ytplay/playmusic e os aliases playaudio/playdoc/ytmp3 por biblioteca local autorizada. Mantém o estilo e quick replies do WhatsApp. Não há fallback para download arbitrário de plataformas. Outros comandos de download fora desse fluxo não foram modificados. A busca de metadados MusicBrainz é informativa quando nenhuma mídia local está disponível. A primeira faixa autorizada encontrada é exibida; refine a pesquisa para selecionar outra. Somente formatos possíveis aparecem. Botões anteriores, expirados (5 minutos), de outro usuário/chat/sessão ou já consumidos são rejeitados. A fila local permite um processamento simultâneo; a engine mantém seus próprios limites. O POST não é repetido automaticamente. O polling é limitado a cinco consultas, a cada 5 s, para não esgotar o rate limit; jobs demorados podem continuar na engine sem envio automático. O download é limitado a 50 MiB, valida MIME e SHA-256 e não segue redirects. Não expõe chave, URL de download, caminhos ou evidência na conversa.

## Implantação

Implante primeiro o PR da biblioteca no runner-media-engine e valide o endpoint privado. No serviço runner-bot, defina RUNNER_MEDIA_URL=http://runner-media-engine.railway.internal:8080 e RUNNER_MEDIA_API_KEY por referência ao segredo API_KEY do serviço runner-media-engine. Não faça commit da chave. A configuração da API deve estar online antes do merge/rollout do bot. No volume do media engine, um operador registra exclusivamente mídia própria ou licenciada para processamento e redistribuição; consulte docs/runner-bot-integration.md da engine. Por exemplo, registre o áudio sintético Runner Test e execute 7play Runner Test no WhatsApp, clique Documento, compare formato e tamanho; repita para áudio. Vídeo exige fonte com stream de vídeo autorizado. Não altere sessões, volume do bot ou banco ao implantar este PR. Para rollback, reverta o commit de integração no bot; não remova dados nem volumes.

## Testes

node --test tests/runner-media.test.js

Os testes de contrato usam servidor HTTP local e mocks de envio Baileys, sem rede pública, credenciais reais ou conta WhatsApp. A validação real no WhatsApp continua necessária.

## Capas e vídeo

O cabeçalho interativo volta a usar a imagem padrão existente `assets/menus/downloads.jpg`. Para associar uma capa própria ou licenciada a uma faixa da biblioteca, adicione `assets/runner-media-covers/<sha256-da-faixa>.jpg` (máximo 512 KiB). A capa é provisionada pelo operador no bot, não é obtida por URL nem registrada no PostgreSQL. Se a capa estiver ausente, inválida ou o upload falhar, o menu permanece funcional. Os botões continuam dependendo dos streams autorizados: áudio/documento para MP3, vídeo para MP4. O WAV de teste não tem stream de vídeo; registre um vídeo sintético com áudio para exercitar os três botões.

## Fallback de pesquisa

O fluxo mantém prioridade absoluta para o primeiro resultado local disponível. Somente quando não há mídia local, consulta /v1/catalog/youtube?limit=1, com filtro de conteúdo configurado no servidor. Se houver resultado, mostra título, canal e link oficial do YouTube e informa que o arquivo não está disponível para envio. Se a rota não estiver configurada, falhar ou retornar vazio, mantém a pesquisa informativa MusicBrainz. Não cria jobs, menus de formato ou download para resultados externos. A ativação real depende da variável YOUTUBE_DATA_API_KEY na engine. Teste também a resposta completed do cache, que evita polling. Não altera o fluxo de entrega nem as sessões.

## social-dl 2.4.5

O play mantém a biblioteca autorizada como primeira opção e a descoberta oficial do primeiro resultado externo. O fallback SaveTube usa a versão exata 2.4.5 em processo separado, sem substituir o transporte WhatsApp ou o catálogo. Para uma gravação externa cuja licença permita aquisição e envio, o operador configura seu ID de vídeo em RUNNER_MEDIA_AUTHORIZED_VIDEO_IDS (IDs exatos separados por vírgula) e a configuração legítima do provedor. A ausência dessa autorização mantém o resultado como link informativo; a validação é repetida no clique e no adaptador. Não são utilizados cookies de usuários, contorno de bloqueios, downloads em massa ou fontes alternativas automáticas. O formato externo permanece MP3 (áudio/documento); MP4 continua disponível para registros autorizados da engine.

A aprovação do CI confirma apenas contrato local, integridade e validação de arquivos. A entrega do provedor real e a renderização do menu no WhatsApp exigem um teste com gravação própria/licenciada. Não habilitar envio externo sem autorização, nem publicar a dependência antes de revisão de segurança.
