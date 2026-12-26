export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  all<T = Record<string, unknown>>(): Promise<{ results?: T[] }>;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<{ success?: boolean; meta?: { changes?: number } }>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
}

export interface R2ObjectLike {
  arrayBuffer(): Promise<ArrayBuffer>;
  httpMetadata?: { contentType?: string };
}

export interface R2BucketLike {
  get(key: string): Promise<R2ObjectLike | null>;
  put(
    key: string,
    value: ArrayBuffer | Uint8Array | string,
    options?: { httpMetadata?: { contentType?: string } }
  ): Promise<unknown>;
  delete?(key: string): Promise<unknown>;
}

export interface CloudflareStorageEnv {
  DB?: D1DatabaseLike;
  PAPERS_BUCKET?: R2BucketLike;
}

export interface StoragePaperRow {
  id: string;
  owner_id: string;
  shared_by: string;
  title: string;
  board: string;
  subject: string;
  paper_code: string;
  session: string;
  level: string;
  is_community_shared: number;
  total_marks: number;
  page_count: number;
  check_count: number;
  like_count?: number;
  comment_count?: number;
  cover_r2_key: string | null;
  mark_scheme_summary: string | null;
  mark_scheme_sources_json: string | null;
  created_at: string;
  updated_at: string;
}

export interface CloudflareStorageStatus {
  d1Configured: boolean;
  r2Configured: boolean;
  ready: boolean;
  mode: 'cloudflare-d1-r2' | 'cloudflare-d1' | 'firestore-fallback';
}

export function getCloudflareStorageStatus(
  env: CloudflareStorageEnv
): CloudflareStorageStatus {
  const d1Configured = Boolean(env.DB && typeof env.DB.prepare === 'function');
  const r2Configured = Boolean(
    env.PAPERS_BUCKET &&
      typeof env.PAPERS_BUCKET.get === 'function' &&
      typeof env.PAPERS_BUCKET.put === 'function'
  );
  return {
    d1Configured,
    r2Configured,
    ready: d1Configured && r2Configured,
    mode:
      d1Configured && r2Configured
        ? 'cloudflare-d1-r2'
        : d1Configured
          ? 'cloudflare-d1'
          : 'firestore-fallback',
  };
}

export function sanitizeStorageKeySegment(raw: string, maxLen = 96): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, maxLen) || 'item';
}

export function buildR2PageObjectKey(
  paperId: string,
  pageNumber: number,
  variant: 'original' | 'annotated' = 'original'
): string {
  const safePaper = sanitizeStorageKeySegment(paperId);
  const safePage = Math.max(1, Math.min(60, Math.floor(pageNumber)));
  return `papers/${safePaper}/page-${safePage}-${variant}.bin`;
}

export function decodeDataUrlToBytes(
  dataUrl: string
): { bytes: Uint8Array; contentType: string } | null {
  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) return null;
  const contentType = match[1];
  const base64 = match[2].replace(/\s+/g, '');
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return { bytes, contentType };
}

export function mapPaperRowToClient(row: StoragePaperRow) {
  let sources: unknown[] = [];
  if (row.mark_scheme_sources_json) {
    try {
      const parsed = JSON.parse(row.mark_scheme_sources_json);
      if (Array.isArray(parsed)) sources = parsed;
    } catch {
      sources = [];
    }
  }
  return {
    id: row.id,
    ownerId: row.owner_id,
    sharedBy: row.shared_by,
    title: row.title,
    board: row.board,
    subject: row.subject,
    paperCode: row.paper_code,
    session: row.session,
    level: row.level,
    isCommunityShared: Boolean(row.is_community_shared),
    totalMarks: row.total_marks,
    pageCount: row.page_count,
    checkCount: row.check_count,
    likeCount: Number(row.like_count) || 0,
    commentCount: Number(row.comment_count) || 0,
    coverUrl: row.cover_r2_key
      ? `/api/storage/pages/${encodeURIComponent(row.id)}/1?variant=original`
      : null,
    markSchemeSummary: row.mark_scheme_summary ?? undefined,
    markSchemeSources: sources,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
