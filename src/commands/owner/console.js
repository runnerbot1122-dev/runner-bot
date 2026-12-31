// src/commands/owner/console.js
// Console JS local — executa código no contexto Baileys do bot.
// Substitui o executor externo. Uso restrito ao dono (category: 'owner').

const util = require('util');

module.exports = {
  name: ['console', 'eval'],
  category: 'owner',
  description: 'Executa JavaScript no contexto do bot',
  // ownerOnly não é necessário: category 'owner' já exige ctx.isOwner no commandRunner.

  execute: async (ctx) => {
    const { sock, m, args, prefix } = ctx;
    const code = args.join(' ').trim();

    if (!code) {
      return ctx.replyNYX(
        `Uso: ${prefix}console <código JS>\n` +
        `Ex: ${prefix}console return sock.user.id`
      );
    }

    const start = Date.now();
    let logOutput = '';

    // Contexto exposto ao código do operador.
    // sock e m já vêm do handler; replyNYX também.
    const sandboxConsole = {
      log: (...a) => { logOutput += util.format(...a) + '\n'; },
    };

    try {
      // Function isola o escopo do módulo e recebe sock/m/replyNYX/console como parâmetros.
      const fn = new Function(
        'sock', 'm', 'replyNYX', 'console',
        `"use strict";\n${code}`
      );

      const result = await fn(sock, m, ctx.replyNYX, sandboxConsole);
      const elapsed = Date.now() - start;

      const parts = [];
      if (logOutput) parts.push(logOutput.trimEnd());
      if (result !== undefined) {
        parts.push(util.inspect(result, { depth: 4, colors: false }));
      }
      if (parts.length === 0) parts.push('(sem retorno)');

      return ctx.replyNYX(
        `\`\`\`\n${parts.join('\n')}\n\`\`\`\n` +
        `_${elapsed}ms_`
      );
    } catch (err) {
      const elapsed = Date.now() - start;
      return ctx.replyNYX(
        `\`\`\`\n${err.name}: ${err.message}\n\`\`\`\n` +
        `_${elapsed}ms_`
      );
    }
  },
};
