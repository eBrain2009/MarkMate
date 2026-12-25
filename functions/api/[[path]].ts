import firebaseConfig from '../../firebase-applet-config.json';
import {
  type EdgeRuntimeEnv,
  handleEdgeApiRequest,
} from '../../src/utils/cloudflareApi.ts';

interface CloudflarePagesContext {
  request: Request;
  env: EdgeRuntimeEnv;
}

export const onRequest = async (
  context: CloudflarePagesContext
): Promise<Response> => {
  return handleEdgeApiRequest(
    context.request,
    context.env ?? {},
    firebaseConfig.apiKey
  );
};

export const onRequestGet = onRequest;
export const onRequestPost = onRequest;
export const onRequestPut = onRequest;
export const onRequestPatch = onRequest;
export const onRequestDelete = onRequest;
export const onRequestOptions = onRequest;
