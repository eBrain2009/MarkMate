import 'dotenv/config';
import express from 'express';
import { createServer as createHttpServer } from 'http';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { Modality, type LiveServerMessage } from '@google/genai';
import { WebSocketServer, type WebSocket } from 'ws';
import type {
  AiModelPreference,
  ExamBoard,
  PastPaper,
  SpeakingExamBoardId,
  SpeakingExamScript,
  SpeakingTranscriptTurn,
  SpeakingVoiceName,
  SubscriptionPlanId,
} from './src/types.ts';
import { verifyFirebaseIdToken } from './src/server/authVerify.ts';
import {
  confirmDodoPayment,
  createDodoCustomerPortal,
  createDodoProCheckout,
  getDodoStatus,
  handleDodoWebhookRaw,
  reconcileDodoProForUser,
} from './src/server/dodoService.ts';
import { resolveSafeReturnOrigin } from './src/utils/dodoValidation.ts';
import { createGeminiClient } from './src/server/geminiService.ts';
import {
  annotatePaperPageBatch,
  evaluateEnglishSpeakingExam,
  prepareEnglishSpeakingScript,
  runExaminerCheckWithWebSearch,
  searchPaperMarkScheme,
} from './src/server/openrouterService.ts';
import { loadStore, saveStore } from './src/server/store.ts';
import {
  classifySafeApiError,
  normalizeOpenRouterModel,
} from './src/utils/openrouter.ts';
import { EXAM_BOARDS, normalizePaperCode } from './src/utils/papers.ts';
import {
  canRunPaperCheck,
  consumePaperCheck,
  switchSubscriptionPlan,
} from './src/utils/quota.ts';
import {
  buildEnglishExaminerSystemInstruction,
  SPEAKING_EXAM_PRESETS,
  SPEAKING_VOICES,
} from './src/utils/speaking.ts';

const PORT = Number(process.env.PORT) || 3000;
const VALID_BOARD_SET = new Set<string>(EXAM_BOARDS);
const VALID_SPEAKING_BOARD_SET = new Set<string>(
  SPEAKING_EXAM_PRESETS.map((p) => p.id)
);
const VALID_VOICE_SET = new Set<string>([
  ...SPEAKING_VOICES.map((v) => v.id),
  'Fenrir',
]);

function isValidImageUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  return (
    url.startsWith('data:image/png;base64,') ||
    url.startsWith('data:image/jpeg;base64,') ||
    url.startsWith('data:image/webp;base64,') ||
    url.startsWith('data:image/svg+xml')
  );
}

/**
 * Nginx proxy_intercept_errors intercepts 403, 502, 503, and 504 and replaces
 * API JSON bodies with HTTP 200 HTML error/warmup pages. Always return safe
 * JSON status codes (400, 429, 500) from /api/* routes.
 */
function toSafeApiError(
  err: unknown,
  fallback: string
): { status: number; message: string } {
  const errSummary = err instanceof Error ? err.message : fallback;
  console.error('[MarkMate API Error]', errSummary);
  return classifySafeApiError(err, fallback);
}

async function startServer() {
  const app = express();

  // Dodo Payments webhook MUST receive raw unparsed JSON bytes before express.json()
  app.post(
    '/api/payments/dodo/webhook',
    express.raw({ type: 'application/json' }),
    (req, res) => {
      try {
        const rawBody = Buffer.isBuffer(req.body)
          ? req.body.toString('utf8')
          : String(req.body ?? '');
        const result = handleDodoWebhookRaw(rawBody, {
          'webhook-id': String(req.headers['webhook-id'] ?? ''),
          'webhook-signature': String(req.headers['webhook-signature'] ?? ''),
          'webhook-timestamp': String(req.headers['webhook-timestamp'] ?? ''),
        });
        res.status(200).json({ received: true, ...result });
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Invalid webhook signature.';
        res.status(401).json({ error: msg });
      }
    }
  );

  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      aiProvider: 'openrouter',
      aiModel: normalizeOpenRouterModel(process.env.OPENROUTER_MODEL),
    });
  });

  app.get('/api/bootstrap', (_req, res) => {
    const store = loadStore();
    res.json({
      ...store,
      dodo: getDodoStatus(),
    });
  });

  // Dodo Payments status & authenticated checkout creation
  app.get('/api/payments/dodo/status', (_req, res) => {
    res.json(getDodoStatus());
  });

  app.post('/api/payments/dodo/checkout', async (req, res) => {
    const verifiedUser = await verifyFirebaseIdToken(req.headers.authorization);
    if (!verifiedUser || !verifiedUser.emailVerified) {
      res.status(401).json({
        error:
          'Please sign in with a verified MarkMate account before starting checkout.',
      });
      return;
    }

    const baseUrl = resolveSafeReturnOrigin({
      originHeader:
        typeof req.headers.origin === 'string' ? req.headers.origin : undefined,
      protocol: req.protocol,
      host: typeof req.headers.host === 'string' ? req.headers.host : undefined,
      envAppUrl: process.env.APP_URL,
    });

    try {
      const returnUrl = `${baseUrl}/?dodo_status=success`;
      const cancelUrl = `${baseUrl}/?dodo_status=cancelled`;
      const result = await createDodoProCheckout({
        uid: verifiedUser.uid,
        email: verifiedUser.email,
        name: verifiedUser.displayName,
        returnUrl,
        cancelUrl,
      });
      res.json(result);
    } catch (err) {
      const { status, message } = toSafeApiError(
        err,
        'Could not create Dodo checkout.'
      );
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/payments/dodo/confirm', async (req, res) => {
    const verifiedUser = await verifyFirebaseIdToken(req.headers.authorization);
    if (!verifiedUser || !verifiedUser.emailVerified) {
      res.status(401).json({ error: 'Verified authentication required.' });
      return;
    }

    const sessionId =
      typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim() : '';
    const paymentId =
      typeof req.body?.paymentId === 'string' ? req.body.paymentId.trim() : '';
    const subscriptionId =
      typeof req.body?.subscriptionId === 'string'
        ? req.body.subscriptionId.trim()
        : '';

    if (!sessionId && !paymentId && !subscriptionId) {
      res.status(400).json({
        error:
          'Missing Dodo checkout session, payment, or subscription identifier.',
      });
      return;
    }

    try {
      const confirmation = await confirmDodoPayment({
        uid: verifiedUser.uid,
        email: verifiedUser.email,
        sessionId: sessionId || undefined,
        paymentId: paymentId || undefined,
        subscriptionId: subscriptionId || undefined,
      });
      res.json(confirmation);
    } catch (err) {
      const { status, message } = toSafeApiError(
        err,
        'Unable to verify Dodo payment session.'
      );
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/payments/dodo/reconcile', async (req, res) => {
    const verifiedUser = await verifyFirebaseIdToken(req.headers.authorization);
    if (!verifiedUser || !verifiedUser.emailVerified) {
      res.status(401).json({ error: 'Verified authentication required.' });
      return;
    }

    try {
      const result = await reconcileDodoProForUser({
        uid: verifiedUser.uid,
        email: verifiedUser.email,
      });
      res.json(result);
    } catch (err) {
      const { status, message } = toSafeApiError(
        err,
        'Unable to check Dodo subscription status.'
      );
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/payments/dodo/portal', async (req, res) => {
    const verifiedUser = await verifyFirebaseIdToken(req.headers.authorization);
    if (!verifiedUser || !verifiedUser.emailVerified) {
      res.status(401).json({ error: 'Verified authentication required.' });
      return;
    }

    const baseUrl = resolveSafeReturnOrigin({
      originHeader:
        typeof req.headers.origin === 'string' ? req.headers.origin : undefined,
      protocol: req.protocol,
      host: typeof req.headers.host === 'string' ? req.headers.host : undefined,
      envAppUrl: process.env.APP_URL,
    });

    try {
      const portal = await createDodoCustomerPortal({
        uid: verifiedUser.uid,
        email: verifiedUser.email,
        returnUrl: `${baseUrl}/`,
      });
      res.json(portal);
    } catch (err) {
      const { status, message } = toSafeApiError(
        err,
        'Unable to open Dodo billing portal.'
      );
      res.status(status).json({ error: message });
    }
  });

  // Authenticated Gemini Examiner + Web Mark Scheme endpoint for Firestore papers
  app.post('/api/examiner/check', async (req, res) => {
    const verifiedUser = await verifyFirebaseIdToken(req.headers.authorization);
    if (!verifiedUser) {
      res.status(401).json({
        error: 'Sign in with a verified Firebase account to run AI Examiner checks.',
      });
      return;
    }

    const body = req.body as {
      paper?: Partial<PastPaper>;
      pageNumber?: unknown;
      rasterImageDataUrl?: unknown;
      focusNote?: unknown;
      aiModelPreference?: unknown;
    };

    const pageNumber = Number(body.pageNumber);
    if (!body.paper || !Number.isInteger(pageNumber) || pageNumber < 1) {
      res.status(400).json({ error: 'Invalid paper metadata or page number.' });
      return;
    }
    if (!isValidImageUrl(body.rasterImageDataUrl)) {
      res.status(400).json({ error: 'Valid extracted page image is required.' });
      return;
    }

    const paperStub: PastPaper = {
      id: String(body.paper.id || 'paper'),
      title: String(body.paper.title || 'Past Paper'),
      board: VALID_BOARD_SET.has(String(body.paper.board))
        ? (body.paper.board as ExamBoard)
        : 'Cambridge CAIE',
      subject: String(body.paper.subject || 'Mathematics'),
      paperCode: String(body.paper.paperCode || '9709'),
      session: String(body.paper.session || '2024'),
      level: String(body.paper.level || 'A-Level'),
      sharedBy: verifiedUser.displayName || verifiedUser.email,
      isCommunityShared: Boolean(body.paper.isCommunityShared),
      createdAt: new Date().toISOString(),
      totalMarks: Number(body.paper.totalMarks) || 75,
      pages: [],
      checkCount: 0,
    };

    const focusNote =
      typeof body.focusNote === 'string'
        ? body.focusNote.trim().slice(0, 300)
        : undefined;
    const aiModelPreference: AiModelPreference =
      body.aiModelPreference === 'deepseek-free' ? 'deepseek-free' : 'auto-free';

    try {
      const result = await runExaminerCheckWithWebSearch({
        paper: paperStub,
        pageNumber,
        pageImageDataUrl: body.rasterImageDataUrl,
        focusNote,
        aiModelPreference,
      });
      res.json(result);
    } catch (err) {
      const { status, message } = toSafeApiError(
        err,
        'Examiner check failed while querying OpenRouter AI.'
      );
      res.status(status).json({ error: message });
    }
  });

  // Step 1 of Full-PDF Examiner Check: Model-only mark scheme generation
  app.post('/api/examiner/mark-scheme', async (req, res) => {
    const verifiedUser = await verifyFirebaseIdToken(req.headers.authorization);
    if (!verifiedUser || !verifiedUser.emailVerified) {
      res.status(401).json({
        error: 'Sign in with a verified Firebase account to generate marking schemes.',
      });
      return;
    }

    const body = req.body as {
      paper?: Partial<PastPaper>;
      sampleImages?: unknown;
      focusNote?: unknown;
      aiModelPreference?: unknown;
    };

    if (!body.paper) {
      res.status(400).json({ error: 'Paper metadata is required.' });
      return;
    }

    const paperStub: PastPaper = {
      id: String(body.paper.id || 'paper'),
      title: String(body.paper.title || 'Past Paper'),
      board: VALID_BOARD_SET.has(String(body.paper.board))
        ? (body.paper.board as ExamBoard)
        : 'Cambridge CAIE',
      subject: String(body.paper.subject || 'Mathematics'),
      paperCode: String(body.paper.paperCode || '9709'),
      session: String(body.paper.session || '2024'),
      level: String(body.paper.level || 'A-Level'),
      sharedBy: verifiedUser.displayName || verifiedUser.email,
      isCommunityShared: Boolean(body.paper.isCommunityShared),
      createdAt: new Date().toISOString(),
      totalMarks: Number(body.paper.totalMarks) || 75,
      pages: [],
      checkCount: 0,
    };

    const sampleImages = Array.isArray(body.sampleImages)
      ? body.sampleImages.filter(isValidImageUrl).slice(0, 2)
      : [];

    const focusNote =
      typeof body.focusNote === 'string'
        ? body.focusNote.trim().slice(0, 300)
        : undefined;
    const aiModelPreference: AiModelPreference =
      body.aiModelPreference === 'deepseek-free' ? 'deepseek-free' : 'auto-free';

    try {
      const result = await searchPaperMarkScheme({
        paper: paperStub,
        sampleImages,
        focusNote,
        aiModelPreference,
      });
      res.json(result);
    } catch (err) {
      const { status, message } = toSafeApiError(
        err,
        'Mark scheme generation failed while querying OpenRouter AI.'
      );
      res.status(status).json({ error: message });
    }
  });

  // Step 2 of Full-PDF Examiner Check: Annotate up to 6 pages per batch against retrieved mark scheme
  app.post('/api/examiner/check-batch', async (req, res) => {
    const verifiedUser = await verifyFirebaseIdToken(req.headers.authorization);
    if (!verifiedUser || !verifiedUser.emailVerified) {
      res.status(401).json({
        error: 'Sign in with a verified Firebase account to run AI Examiner checks.',
      });
      return;
    }

    const body = req.body as {
      paper?: Partial<PastPaper>;
      markSchemeSummary?: unknown;
      pages?: Array<{ pageNumber?: unknown; rasterImageDataUrl?: unknown }>;
      focusNote?: unknown;
      aiModelPreference?: unknown;
    };

    if (!body.paper || !Array.isArray(body.pages) || body.pages.length === 0) {
      res.status(400).json({ error: 'Paper metadata and at least one page are required.' });
      return;
    }
    if (body.pages.length > 6) {
      res.status(400).json({ error: 'Maximum 6 pages per AI annotation batch.' });
      return;
    }

    const validPages: Array<{ pageNumber: number; pageImageDataUrl: string }> = [];
    for (const item of body.pages) {
      const pageNumber = Number(item?.pageNumber);
      if (
        !Number.isInteger(pageNumber) ||
        pageNumber < 1 ||
        pageNumber > 60 ||
        !isValidImageUrl(item?.rasterImageDataUrl)
      ) {
        res.status(400).json({ error: 'Invalid page number or page image data URL.' });
        return;
      }
      validPages.push({ pageNumber, pageImageDataUrl: item.rasterImageDataUrl });
    }

    const paperStub: PastPaper = {
      id: String(body.paper.id || 'paper'),
      title: String(body.paper.title || 'Past Paper'),
      board: VALID_BOARD_SET.has(String(body.paper.board))
        ? (body.paper.board as ExamBoard)
        : 'Cambridge CAIE',
      subject: String(body.paper.subject || 'Mathematics'),
      paperCode: String(body.paper.paperCode || '9709'),
      session: String(body.paper.session || '2024'),
      level: String(body.paper.level || 'A-Level'),
      sharedBy: verifiedUser.displayName || verifiedUser.email,
      isCommunityShared: Boolean(body.paper.isCommunityShared),
      createdAt: new Date().toISOString(),
      totalMarks: Number(body.paper.totalMarks) || 75,
      pages: [],
      checkCount: 0,
    };

    const markSchemeSummary =
      typeof body.markSchemeSummary === 'string' && body.markSchemeSummary.trim()
        ? body.markSchemeSummary.trim()
        : `Official ${paperStub.board} ${paperStub.paperCode} marking scheme.`;
    const focusNote =
      typeof body.focusNote === 'string'
        ? body.focusNote.trim().slice(0, 300)
        : undefined;
    const aiModelPreference: AiModelPreference =
      body.aiModelPreference === 'deepseek-free' ? 'deepseek-free' : 'auto-free';

    try {
      const pageResults = await annotatePaperPageBatch({
        paper: paperStub,
        markSchemeSummary,
        pages: validPages,
        focusNote,
        aiModelPreference,
      });
      res.json({ pageResults });
    } catch (err) {
      const { status, message } = toSafeApiError(
        err,
        'Batch examiner annotation failed while querying OpenRouter AI.'
      );
      res.status(status).json({ error: message });
    }
  });

  // Prepare English speaking script & rubric via OpenRouter AI model
  app.post('/api/speaking/script', async (req, res) => {
    const verifiedUser = await verifyFirebaseIdToken(req.headers.authorization);
    if (!verifiedUser || !verifiedUser.emailVerified) {
      res.status(401).json({
        error:
          'Sign in with a verified Firebase account to fetch speaking exam scripts.',
      });
      return;
    }

    const rawBoard = String(req.body?.examBoardId ?? '');
    if (!VALID_SPEAKING_BOARD_SET.has(rawBoard)) {
      res.status(400).json({ error: 'Unsupported English speaking exam board.' });
      return;
    }

    const topicHint =
      typeof req.body?.topicHint === 'string'
        ? req.body.topicHint.trim().slice(0, 140)
        : undefined;
    const customScriptText =
      typeof req.body?.customScriptText === 'string'
        ? req.body.customScriptText.trim().slice(0, 4000)
        : undefined;

    try {
      const script = await prepareEnglishSpeakingScript({
        examBoardId: rawBoard as SpeakingExamBoardId,
        topicHint,
        customScriptText,
      });
      res.json({ script });
    } catch (err) {
      const { status, message } = toSafeApiError(
        err,
        'Could not retrieve English speaking script from OpenRouter AI.'
      );
      res.status(status).json({ error: message });
    }
  });

  // Evaluate English speaking transcript and award official rubric marks
  app.post('/api/speaking/evaluate', async (req, res) => {
    const verifiedUser = await verifyFirebaseIdToken(req.headers.authorization);
    if (!verifiedUser || !verifiedUser.emailVerified) {
      res.status(401).json({
        error:
          'Sign in with a verified Firebase account to grade your English speaking exam.',
      });
      return;
    }

    const script = req.body?.script as SpeakingExamScript | undefined;
    const transcript = Array.isArray(req.body?.transcript)
      ? (req.body.transcript as SpeakingTranscriptTurn[])
      : [];
    const durationSeconds = Math.max(
      0,
      Math.min(3600, Math.round(Number(req.body?.durationSeconds) || 0))
    );

    if (
      !script ||
      !VALID_SPEAKING_BOARD_SET.has(String(script.examBoardId)) ||
      !Array.isArray(script.rubricCriteria) ||
      script.rubricCriteria.length === 0
    ) {
      res.status(400).json({ error: 'Valid speaking exam script and rubric are required.' });
      return;
    }

    try {
      const evaluation = await evaluateEnglishSpeakingExam({
        script,
        transcript,
        durationSeconds,
      });
      res.json({ evaluation });
    } catch (err) {
      const { status, message } = toSafeApiError(
        err,
        'Failed to evaluate speaking transcript.'
      );
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/papers', (req, res) => {
    const body = req.body as {
      title?: unknown;
      board?: unknown;
      subject?: unknown;
      paperCode?: unknown;
      session?: unknown;
      level?: unknown;
      sharedBy?: unknown;
      isCommunityShared?: unknown;
      totalMarks?: unknown;
      pages?: unknown;
    };

    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const board = typeof body.board === 'string' ? body.board.trim() : '';
    const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
    const paperCode =
      typeof body.paperCode === 'string'
        ? normalizePaperCode(body.paperCode)
        : '';
    const session = typeof body.session === 'string' ? body.session.trim() : '';
    const level = typeof body.level === 'string' ? body.level.trim() : 'A-Level';
    const sharedBy =
      typeof body.sharedBy === 'string' && body.sharedBy.trim()
        ? body.sharedBy.trim().slice(0, 60)
        : 'MarkMate Member';
    const isCommunityShared = Boolean(body.isCommunityShared ?? true);
    const totalMarks = Math.max(1, Math.min(300, Number(body.totalMarks) || 75));

    if (!title || !VALID_BOARD_SET.has(board) || !subject || !paperCode || !session) {
      res.status(400).json({
        error:
          'Please provide a valid title, exam board, subject, paper code, and session.',
      });
      return;
    }

    if (!Array.isArray(body.pages) || body.pages.length === 0 || body.pages.length > 60) {
      res.status(400).json({
        error: 'Upload between 1 and 60 extracted PDF page images.',
      });
      return;
    }

    const pages = [];
    for (let i = 0; i < body.pages.length; i++) {
      const p = body.pages[i] as { originalImageUrl?: unknown };
      if (!isValidImageUrl(p?.originalImageUrl)) {
        res.status(400).json({
          error: `Page ${i + 1} does not contain a valid PNG/JPEG/SVG image.`,
        });
        return;
      }
      pages.push({
        pageNumber: i + 1,
        originalImageUrl: p.originalImageUrl,
        annotations: [],
        criteria: [],
      });
    }

    const newPaper: PastPaper = {
      id: `paper-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title: title.slice(0, 120),
      board: board as ExamBoard,
      subject: subject.slice(0, 60),
      paperCode: paperCode.slice(0, 24),
      session: session.slice(0, 40),
      level: level.slice(0, 30),
      sharedBy,
      isCommunityShared,
      createdAt: new Date().toISOString(),
      totalMarks,
      pages,
      checkCount: 0,
    };

    const store = loadStore();
    store.papers = [newPaper, ...store.papers];
    saveStore(store);

    res.status(201).json({ paper: newPaper });
  });

  app.patch('/api/papers/:id/share', (req, res) => {
    const store = loadStore();
    const paper = store.papers.find((p) => p.id === req.params.id);
    if (!paper) {
      res.status(404).json({ error: 'Past paper not found.' });
      return;
    }
    const nextShared = Boolean(req.body?.isCommunityShared);
    paper.isCommunityShared = nextShared;
    saveStore(store);
    res.json({ paper });
  });

  app.post('/api/papers/:id/check', async (req, res) => {
    const store = loadStore();
    const quotaGate = canRunPaperCheck(store.subscription);
    if (!quotaGate.allowed) {
      res.status(429).json({ error: quotaGate.reason });
      return;
    }

    const paper = store.papers.find((p) => p.id === req.params.id);
    if (!paper) {
      res.status(404).json({ error: 'Past paper not found.' });
      return;
    }

    const pageNumber = Number(req.body?.pageNumber);
    const page = paper.pages.find((p) => p.pageNumber === pageNumber);
    if (!page) {
      res.status(400).json({ error: 'Invalid page number selected.' });
      return;
    }

    const rasterImage = req.body?.rasterImageDataUrl;
    const imageToSend = isValidImageUrl(rasterImage)
      ? rasterImage
      : page.originalImageUrl;
    const focusNote =
      typeof req.body?.focusNote === 'string'
        ? req.body.focusNote.trim().slice(0, 300)
        : undefined;

    try {
      const result = await runExaminerCheckWithWebSearch({
        paper,
        pageNumber,
        pageImageDataUrl: imageToSend,
        focusNote,
      });

      const checkedAt = new Date().toISOString();
      page.annotations = result.annotations;
      page.criteria = result.criteria;
      page.pageScoreAwarded = result.pageScoreAwarded;
      page.pageScoreTotal = result.pageScoreTotal;
      page.lastCheckedAt = checkedAt;

      paper.markSchemeSummary = result.markSchemeSummary;
      paper.markSchemeSources = result.markSchemeSources;
      paper.checkCount += 1;

      store.subscription = consumePaperCheck(store.subscription, {
        id: `chk-${Date.now()}`,
        paperId: paper.id,
        paperTitle: paper.title,
        board: paper.board,
        paperCode: paper.paperCode,
        pageNumber,
        checkedAt,
        scoreAwarded: result.pageScoreAwarded,
        scoreTotal: result.pageScoreTotal,
        sourcesCount: result.markSchemeSources.length,
      });

      saveStore(store);
      res.json({ paper, subscription: store.subscription });
    } catch (err) {
      const { status, message } = toSafeApiError(
        err,
        'Examiner check failed while querying OpenRouter AI.'
      );
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/papers/:id/pages/:pageNumber/annotated-image', (req, res) => {
    const store = loadStore();
    const paper = store.papers.find((p) => p.id === req.params.id);
    if (!paper) {
      res.status(404).json({ error: 'Past paper not found.' });
      return;
    }
    const pageNumber = Number(req.params.pageNumber);
    const page = paper.pages.find((p) => p.pageNumber === pageNumber);
    if (!page) {
      res.status(404).json({ error: 'Page not found.' });
      return;
    }
    const annotatedImageUrl = req.body?.annotatedImageUrl;
    if (!isValidImageUrl(annotatedImageUrl)) {
      res.status(400).json({ error: 'Invalid annotated image data URL.' });
      return;
    }
    page.annotatedImageUrl = annotatedImageUrl;
    saveStore(store);
    res.json({ ok: true });
  });

  app.post('/api/subscription/plan', async (req, res) => {
    const verifiedUser = await verifyFirebaseIdToken(req.headers.authorization);
    if (!verifiedUser || !verifiedUser.emailVerified) {
      res.status(401).json({ error: 'Verified authentication required.' });
      return;
    }
    const planId = req.body?.planId as SubscriptionPlanId | undefined;
    if (planId !== 'starter_free') {
      res.status(400).json({
        error:
          'Upgrading to MarkMate Pro requires verified Dodo Payments checkout.',
      });
      return;
    }
    const store = loadStore();
    store.subscription = switchSubscriptionPlan(store.subscription, planId);
    saveStore(store);
    res.json({ subscription: store.subscription });
  });

  // Guarantee unmatched /api/* routes return JSON instead of falling through to SPA HTML
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Guarantee Express body-parser (413/400) or route errors on /api/* return JSON, never HTML
  app.use(
    '/api',
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      const errObj = err as {
        status?: unknown;
        statusCode?: unknown;
        type?: unknown;
      };
      const rawStatus =
        typeof errObj?.status === 'number'
          ? errObj.status
          : typeof errObj?.statusCode === 'number'
            ? errObj.statusCode
            : 500;
      const status =
        rawStatus === 403
          ? 400
          : rawStatus === 502 || rawStatus === 503 || rawStatus === 504
            ? 500
            : rawStatus;
      const message =
        status === 413 || errObj?.type === 'entity.too.large'
          ? 'Request payload exceeded the server size limit. Try fewer pages per batch.'
          : err instanceof Error
            ? err.message
            : 'Unexpected API server error.';
      res.status(status).json({ error: message });
    }
  );

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const httpServer = createHttpServer(app);
  const speakingWss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (req, socket, head) => {
    const pathname = new URL(
      req.url || '/',
      `http://${req.headers.host || 'localhost'}`
    ).pathname;
    if (pathname === '/ws/speaking-live') {
      speakingWss.handleUpgrade(req, socket, head, (ws) => {
        speakingWss.emit('connection', ws, req);
      });
    } else {
      socket.destroy();
    }
  });

  speakingWss.on('connection', (clientWs: WebSocket) => {
    let liveSessionPromise: Promise<
      Awaited<ReturnType<ReturnType<typeof createGeminiClient>['live']['connect']>>
    > | null = null;
    let isClosed = false;

    const safeSend = (payload: Record<string, unknown>) => {
      if (!isClosed && clientWs.readyState === clientWs.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const closeLiveSession = () => {
      if (!liveSessionPromise) return;
      const promiseRef = liveSessionPromise;
      liveSessionPromise = null;
      void promiseRef
        .then((session) => {
          session.close();
        })
        .catch(() => {});
    };

    clientWs.on('message', async (rawData) => {
      let msg: {
        type?: string;
        idToken?: string;
        voiceName?: string;
        script?: SpeakingExamScript;
        data?: string;
        text?: string;
      };
      try {
        msg = JSON.parse(rawData.toString()) as typeof msg;
      } catch {
        return;
      }

      if (msg.type === 'init') {
        if (liveSessionPromise) return;

        const idToken = typeof msg.idToken === 'string' ? msg.idToken.trim() : '';
        const verified = await verifyFirebaseIdToken(`Bearer ${idToken}`);
        if (!verified || !verified.emailVerified) {
          safeSend({
            type: 'error',
            error:
              'Verified Firebase sign-in is required to start a Gemini Live speaking exam.',
          });
          clientWs.close(4001, 'Unauthorized');
          return;
        }

        const script = msg.script;
        if (
          !script ||
          !VALID_SPEAKING_BOARD_SET.has(String(script.examBoardId))
        ) {
          safeSend({
            type: 'error',
            error: 'Prepare or select an English speaking exam script first.',
          });
          clientWs.close(4002, 'Invalid script');
          return;
        }

        const requestedVoice = String(msg.voiceName ?? 'Zephyr');
        const voiceName: SpeakingVoiceName = VALID_VOICE_SET.has(requestedVoice)
          ? (requestedVoice as SpeakingVoiceName)
          : 'Zephyr';

        try {
          const ai = createGeminiClient();
          const systemInstruction =
            buildEnglishExaminerSystemInstruction(script);

          liveSessionPromise = ai.live.connect({
            model: 'gemini-3.8-live',
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName },
                },
              },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              systemInstruction,
            },
            callbacks: {
              onmessage: (message: LiveServerMessage) => {
                const content = message.serverContent;
                if (content?.inputTranscription?.text) {
                  safeSend({
                    type: 'inputTranscript',
                    text: content.inputTranscription.text,
                  });
                }
                if (content?.outputTranscription?.text) {
                  safeSend({
                    type: 'outputTranscript',
                    text: content.outputTranscription.text,
                  });
                }
                for (const part of content?.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data) {
                    safeSend({
                      type: 'audio',
                      data: part.inlineData.data,
                    });
                  }
                }
                if (content?.interrupted) {
                  safeSend({ type: 'interrupted' });
                }
                if (content?.turnComplete) {
                  safeSend({ type: 'turnComplete' });
                }
              },
              onerror: (event) => {
                safeSend({
                  type: 'error',
                  error:
                    event?.message ||
                    'Gemini Live audio session encountered an error.',
                });
              },
              onclose: () => {
                safeSend({ type: 'closed' });
              },
            },
          });

          const session = await liveSessionPromise;
          if (isClosed) {
            session.close();
            return;
          }

          safeSend({ type: 'ready' });
          session.sendClientContent({
            turns: [
              {
                role: 'user',
                parts: [
                  {
                    text: 'Hello Examiner, I am ready to begin my English speaking examination.',
                  },
                ],
              },
            ],
            turnComplete: true,
          });
        } catch (err) {
          const message =
            err instanceof Error
              ? err.message
              : 'Could not connect to Gemini Live speaking service.';
          safeSend({ type: 'error', error: message });
          clientWs.close(1011, 'Live connection failed');
        }
        return;
      }

      if (msg.type === 'audio' && typeof msg.data === 'string' && liveSessionPromise) {
        const audioData = msg.data;
        void liveSessionPromise
          .then((session) => {
            session.sendRealtimeInput({
              audio: { data: audioData, mimeType: 'audio/pcm;rate=16000' },
            });
          })
          .catch(() => {});
        return;
      }

      if (msg.type === 'prompt' && typeof msg.text === 'string' && liveSessionPromise) {
        const promptText = msg.text.trim().slice(0, 400);
        if (!promptText) return;
        void liveSessionPromise
          .then((session) => {
            session.sendClientContent({
              turns: [{ role: 'user', parts: [{ text: promptText }] }],
              turnComplete: true,
            });
          })
          .catch(() => {});
        return;
      }

      if (msg.type === 'end') {
        closeLiveSession();
      }
    });

    clientWs.on('close', () => {
      isClosed = true;
      closeLiveSession();
    });
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`MarkMate server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start MarkMate server:', err);
  process.exit(1);
});
