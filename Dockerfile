# Usa uma imagem do Node.js
# Docker Official Image via verified public ECR distribution.
FROM public.ecr.aws/docker/library/node:24-slim

# Instala o FFmpeg, Python e o yt-dlp
# O yt-dlp precisa do Python, e o FFmpeg é essencial para converter áudio e vídeo
RUN apt-get update && \
    apt-get install -y ffmpeg python3 python3-pip curl && \
    curl -L https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp && \
    chmod a+rx /usr/local/bin/yt-dlp && \
    rm -rf /var/lib/apt/lists/*

# Define o diretório de trabalho
WORKDIR /app

# Copia os arquivos do projeto
COPY package*.json ./
RUN npm ci --no-audit --no-fund

# Copia o resto do código
COPY . .

# SDK isolado: não modifica o package-lock.json nem as dependências existentes.
RUN npm install --prefix /opt/railway-sdk --save-exact --ignore-scripts --no-audit --no-fund railway@3.20.3 && \
    test ! -e /app/node_modules/railway && \
    ln -s /opt/railway-sdk/node_modules/railway /app/node_modules/railway && \
    node --input-type=module -e 'import { Sandbox } from "railway"; if (typeof Sandbox.create !== "function") process.exit(1)'

# Comando para iniciar o bot
CMD ["node", "index.js"]
