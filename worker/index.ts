import firebaseConfig from '../firebase-applet-config.json';
import {
  buildRobotsTxt,
  buildSitemapXml,
  findCanonicalPaper,
} from '../src/utils/canonicalPapers.ts';
import {
  renderCanonicalPaperHtml,
  renderNotFoundPaperHtml,
  renderPapersIndexHtml,
} from '../src/utils/paperSeoHtml.ts';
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

async function fetchBaseHtml(request: Request, env: MarkMateWorkerEnv): Promise<string> {
  const indexUrl = new URL('/index.html', request.url);
  const res = await env.ASSETS.fetch(new Request(indexUrl.toString(), { method: 'GET' }));
  return res.text();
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

    if (pathname === '/robots.txt' && request.method === 'GET') {
      return new Response(buildRobotsTxt(), {
        status: 200,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'public, max-age=3600',
        },
      });
    }

    if (pathname === '/sitemap.xml' && request.method === 'GET') {
      return new Response(buildSitemapXml(), {
        status: 200,
        headers: {
          'Content-Type': 'application/xml; charset=utf-8',
          'Cache-Control': 'public, max-age=3600',
        },
      });
    }

    if (pathname === '/papers' && request.method === 'GET') {
      const baseHtml = await fetchBaseHtml(request, env);
      return new Response(renderPapersIndexHtml(baseHtml), {
        status: 200,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'public, max-age=1800',
        },
      });
    }

    if (pathname.startsWith('/papers/') && request.method === 'GET') {
      const parts = pathname.slice('/papers/'.length).split('/').filter(Boolean);
      const baseHtml = await fetchBaseHtml(request, env);
      if (parts.length === 2) {
        const entry = findCanonicalPaper(parts[0], parts[1]);
        if (entry) {
          return new Response(renderCanonicalPaperHtml(baseHtml, entry), {
            status: 200,
            headers: {
              'Content-Type': 'text/html; charset=utf-8',
              'Cache-Control': 'public, max-age=1800',
            },
          });
        }
      }
      return new Response(renderNotFoundPaperHtml(baseHtml), {
        status: 404,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      });
    }

    return env.ASSETS.fetch(request);
  },
};
