// Cloudflare Pages serves this file at /api/captions
import { handleCaptions, type Env } from '../../src/server/captions';

export const onRequest = ({ request, env }: { request: Request; env: Env }) => handleCaptions(request, env);
