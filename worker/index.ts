import firebaseConfig from '../firebase-applet-config.json';
import {
  type EdgeRuntimeEnv,
  handleEdgeApiRequest,
} from '../src/utils/cloudflareApi.ts';

interface StaticAssetsBinding {
  fetch(request: Request): Promise<Response>;
}

export interface MarkMateWorkerEnv extends EdgeRuntimeEnv {
  ASSETS: StaticAssetsBinding;
}

export default {
  async fetch(
    request: Request,
    env: MarkMateWorkerEnv
  ): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, '') || '/';

    if (pathname === '/api' || pathname.startsWith('/api/')) {
      return handleEdgeApiRequest(request, env, firebaseConfig.apiKey);
    }

    return env.ASSETS.fetch(request);
  },
};
