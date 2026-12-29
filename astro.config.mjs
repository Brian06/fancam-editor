// @ts-check
/// <reference types="node" />
import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

/** Runs the serverless function inside `astro dev`, which knows nothing about Cloudflare. */
const captionsInDev = {
  name: 'captions-in-dev',
  apply: /** @type {const} */ ('serve'),
  /** @param {any} server */
  configureServer(server) {
    server.middlewares.use('/api/captions', async (/** @type {import('node:http').IncomingMessage} */ req, /** @type {import('node:http').ServerResponse} */ res) => {
      try {
        // Read each time, so a new key works without a restart
        const env = existsSync('.env') ? parseEnv(readFileSync('.env', 'utf8')) : {};
        // Cloudflare's public test secret, which accepts the test widget
        env.TURNSTILE_SECRET_KEY ||= '1x0000000000000000000000000000000AA';
        const chunks = [];
        for await (const c of req) chunks.push(c);
        const headers = new Headers(Object.entries(req.headers).flatMap(([k, v]) => (typeof v === 'string' ? [[k, v]] : [])));
        const request = new Request(`http://${req.headers.host}/api/captions`, { method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined });
        const { handleCaptions } = await server.ssrLoadModule('/src/server/captions.ts');
        const response = await handleCaptions(request, env);
        res.writeHead(response.status, Object.fromEntries(response.headers));
        res.end(Buffer.from(await response.arrayBuffer()));
      } catch (error) { console.error(error); res.writeHead(500).end(); }
    });
  },
};

// https://astro.build/config
export default defineConfig({
  devToolbar: { enabled: false },
  vite: { plugins: [tailwindcss(), captionsInDev] },
});
