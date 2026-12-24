import type { User } from 'firebase/auth';
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  Edit3,
  FileUp,
  Flag,
  Globe,
  Heart,
  Lock,
  MessageSquare,
} from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  subscribePublicProfile,
  updatePublicProfile,
} from '../services/firestoreService';
import type {
  ExamBoard,
  PastPaper,
  ProfileAccentTheme,
  PublicProfile,
} from '../types';
import { EXAM_BOARDS } from '../utils/papers';
import {
  PROFILE_THEMES,
  computeCreatorStats,
  filterCreatorPapers,
  getProfileInitials,
  getProfileTheme,
  normalizeHandle,
  type ProfileChannelTab,
} from '../utils/profiles';
import { InkTick, InkUnderline, MessyNote } from './HandMarks';

interface ProfileViewProps {
  profileUserId: string;
  currentUser: User | null;
  papers: PastPaper[];
  onOpenPaper: (paperId: string) => void;
  onToggleLike: (paper: PastPaper) => Promise<void>;
  onToggleShare: (paperId: string, nextShared: boolean) => Promise<void>;
  onBackToLibrary: () => void;
  onGoToUpload: () => void;
  onReportPaper?: (paper: PastPaper) => void;
}

export function ProfileView({
  profileUserId,
  currentUser,
  papers,
  onOpenPaper,
  onToggleLike,
  onToggleShare,
  onBackToLibrary,
  onGoToUpload,
  onReportPaper,
}: ProfileViewProps) {
  const isSelf = Boolean(currentUser && currentUser.uid === profileUserId);

  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [channelTab, setChannelTab] = useState<ProfileChannelTab>('papers');

  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editHandle, setEditHandle] = useState('');
  const [editBio, setEditBio] = useState('');
  const [editBoards, setEditBoards] = useState<ExamBoard[]>([]);
  const [editTheme, setEditTheme] = useState<ProfileAccentTheme>('slate');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [likingPaperId, setLikingPaperId] = useState<string | null>(null);

  useEffect(() => {
    setLoadingProfile(true);
    setIsEditing(false);
    setChannelTab('papers');
    const unsub = subscribePublicProfile(profileUserId, (nextProfile) => {
      setProfile(nextProfile);
      setLoadingProfile(false);
    });
    return () => unsub();
  }, [profileUserId]);

  const allCreatorPapers = useMemo(
    () =>
      filterCreatorPapers(
        papers,
        profileUserId,
        currentUser?.uid ?? null,
        'papers'
      ),
    [papers, profileUserId, currentUser]
  );

  const visiblePapers = useMemo(
    () =>
      filterCreatorPapers(
        papers,
        profileUserId,
        currentUser?.uid ?? null,
        channelTab
      ),
    [papers, profileUserId, currentUser, channelTab]
  );

  const stats = useMemo(
    () => computeCreatorStats(allCreatorPapers),
    [allCreatorPapers]
  );

  const fallbackName =
    profile?.displayName ||
    (isSelf
      ? currentUser?.displayName || currentUser?.email?.split('@')[0]
      : allCreatorPapers[0]?.sharedBy) ||
    'MarkMate Creator';

  const fallbackHandle =
    profile?.handle || normalizeHandle(fallbackName, profileUserId);

  const activeTheme = getProfileTheme(profile?.accentTheme);
  const initials = getProfileInitials(fallbackName);

  function openEditor() {
    setEditName(fallbackName);
    setEditHandle(fallbackHandle);
    setEditBio(profile?.bio ?? '');
    setEditBoards(profile?.specialtyBoards ?? []);
    setEditTheme(profile?.accentTheme ?? 'slate');
    setSaveError(null);
    setIsEditing(true);
  }

  function toggleBoardSelection(board: ExamBoard) {
    setEditBoards((prev) =>
      prev.includes(board) ? prev.filter((b) => b !== board) : [...prev, board]
    );
  }

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    if (!isSelf || !currentUser) return;
    setSaveError(null);
    setSaving(true);
    try {
      await updatePublicProfile(currentUser.uid, {
        displayName: editName,
        handle: editHandle,
        bio: editBio,
        specialtyBoards: editBoards,
        accentTheme: editTheme,
      });
      setIsEditing(false);
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : 'Unable to save channel profile.'
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleLikeClick(paper: PastPaper) {
    setLikingPaperId(paper.id);
    try {
      await onToggleLike(paper);
    } finally {
      setLikingPaperId(null);
    }
  }

  return (
    <section aria-labelledby="profile-channel-heading" className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBackToLibrary}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Back to Shared Library</span>
        </button>

        {isSelf && (
          <button
            type="button"
            onClick={onGoToUpload}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Share Past Paper</span>
          </button>
        )}
      </div>

      {/* YouTube-style Channel Banner + Header Card */}
      <div className="rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div
          className={`relative h-24 sm:h-32 w-full overflow-hidden rounded-t-[15px] bg-gradient-to-r ${activeTheme.bannerClass}`}
          aria-hidden="true"
        >
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(255,255,255,0.14),transparent_55%)]" />
        </div>

        <div className="relative z-10 px-5 pb-5 sm:px-7 sm:pb-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between -mt-10 sm:-mt-12">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:gap-5">
              <div
                className={`relative z-10 flex h-20 w-20 sm:h-24 sm:w-24 shrink-0 items-center justify-center rounded-2xl border-4 border-white font-display text-2xl font-bold shadow-sm ${activeTheme.avatarClass}`}
                aria-hidden="true"
              >
                {initials}
              </div>

              <div className="pt-1 sm:pt-10">
                <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                  <h1
                    id="profile-channel-heading"
                    className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900"
                  >
                    {loadingProfile && !profile && allCreatorPapers.length === 0 ? (
                      'Loading channel...'
                    ) : (
                      <InkUnderline tone="red">{fallbackName}</InkUnderline>
                    )}
                  </h1>
                  <span className="inline-flex items-center gap-1">
                    <InkTick size={15} />
                    <MessyNote tone="green" rotate={-3} className="text-2xl">
                      {isSelf ? 'your shelf!' : 'creator!'}
                    </MessyNote>
                  </span>
                </div>

                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600">
                  <span className="font-mono font-medium text-slate-800">
                    @{fallbackHandle}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    {stats.totalPapers}{' '}
                    {stats.totalPapers === 1 ? 'paper' : 'papers'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    {stats.totalLikes}{' '}
                    {stats.totalLikes === 1 ? 'like' : 'likes'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    {stats.totalChecks} examiner{' '}
                    {stats.totalChecks === 1 ? 'check' : 'checks'}
                  </span>
                </div>
              </div>
            </div>

            {isSelf && (
              <div className="flex items-center gap-2 sm:pt-10">
                <button
                  type="button"
                  onClick={() => (isEditing ? setIsEditing(false) : openEditor())}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{isEditing ? 'Close Editor' : 'Customize Channel'}</span>
                </button>
              </div>
            )}
          </div>

          {(profile?.bio || (profile?.specialtyBoards?.length ?? 0) > 0) && (
            <div className="mt-4 border-t border-slate-100 pt-4 space-y-2">
              {profile?.bio && (
                <p className="text-sm text-slate-700 max-w-2xl leading-relaxed">
                  {profile.bio}
                </p>
              )}
              {profile && profile.specialtyBoards.length > 0 && (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                  <span className="font-medium text-slate-700">
                    Focus boards:
                  </span>
                  <span>{profile.specialtyBoards.join(' · ')}</span>
                </div>
              )}
            </div>
          )}

          {/* Owner-only inline channel customization form */}
          {isSelf && isEditing && (
            <form
              onSubmit={handleSaveProfile}
              className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-5 space-y-4"
            >
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-display text-sm font-semibold text-slate-900">
                  Customize Your Public Channel
                </h2>
                <span className="text-[11px] text-slate-500">
                  Only non-private profile details are shown publicly
                </span>
              </div>

              {saveError && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900"
                >
                  {saveError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="profile-display-name"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Channel Name
                  </label>
                  <input
                    id="profile-display-name"
                    type="text"
                    required
                    maxLength={80}
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-800 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="profile-handle"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Handle
                  </label>
                  <div className="relative mt-1.5">
                    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-sm text-slate-400">
                      @
                    </span>
                    <input
                      id="profile-handle"
                      type="text"
                      required
                      maxLength={32}
                      value={editHandle}
                      onChange={(e) => setEditHandle(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-7 pr-3 font-mono text-sm text-slate-900 focus:border-blue-800 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label
                  htmlFor="profile-bio"
                  className="block text-xs font-medium text-slate-700"
                >
                  Bio &amp; Study Focus
                </label>
                <textarea
                  id="profile-bio"
                  rows={2}
                  maxLength={300}
                  value={editBio}
                  onChange={(e) => setEditBio(e.target.value)}
                  placeholder="Share what subjects, exam boards, or worked scripts you publish on MarkMate."
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-800 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <span className="block text-xs font-medium text-slate-700">
                    Specialty Exam Boards
                  </span>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {EXAM_BOARDS.map((board) => {
                      const selected = editBoards.includes(board);
                      return (
                        <button
                          key={board}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => toggleBoardSelection(board)}
                          className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                            selected
                              ? 'border-blue-800 bg-blue-50 text-blue-900'
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          {selected && (
                            <Check className="h-3 w-3" aria-hidden="true" />
                          )}
                          <span>{board}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-medium text-slate-700">
                    Channel Banner Theme
                  </span>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {PROFILE_THEMES.map((theme) => {
                      const active = editTheme === theme.id;
                      return (
                        <button
                          key={theme.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setEditTheme(theme.id)}
                          className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                            active
                              ? 'border-slate-900 bg-slate-900 text-white'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {theme.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setIsEditing(false)}
                  className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-blue-800 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-900 disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save Channel'}
                </button>
              </div>
            </form>
          )}
        </div>

        {/* YouTube-style Channel Tabs */}
        <div
          role="tablist"
          aria-label="Creator channel sections"
          className="flex items-center gap-5 sm:gap-6 overflow-x-auto no-scrollbar border-t border-slate-200 px-5 sm:px-7"
        >
          {(
            [
              {
                id: 'papers',
                label: `Past Papers (${stats.totalPapers})`,
              },
              {
                id: 'annotated',
                label: `Annotated Scripts (${stats.annotatedPapers})`,
              },
              {
                id: 'about',
                label: 'About',
              },
            ] as const
          ).map((tab) => {
            const active = channelTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setChannelTab(tab.id)}
                className={`border-b-2 py-3 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-slate-900 text-slate-900'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab Body */}
      {channelTab === 'about' ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Channel Overview
            </h2>
            <p className="text-sm text-slate-700 leading-relaxed">
              {profile?.bio ||
                (isSelf
                  ? 'Add a short bio using Customize Channel above so fellow students and teachers know which syllabi and past paper series you focus on.'
                  : `${fallbackName} shares exam board past papers and examiner-checked scripts on MarkMate.`)}
            </p>
            <div className="border-t border-slate-100 pt-4 text-xs text-slate-600 space-y-2">
              <div>
                <span className="font-medium text-slate-800">Handle: </span>
                <span className="font-mono">@{fallbackHandle}</span>
              </div>
              <div>
                <span className="font-medium text-slate-800">
                  Specialty boards:{' '}
                </span>
                <span>
                  {profile?.specialtyBoards.length
                    ? profile.specialtyBoards.join(', ')
                    : 'Not specified yet'}
                </span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-6 space-y-3">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Channel Stats
            </h2>
            <dl className="divide-y divide-slate-100 text-sm">
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-slate-600">Published papers</dt>
                <dd className="font-mono font-semibold tabular-nums text-slate-900">
                  {stats.sharedPapers}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-slate-600">Annotated scripts</dt>
                <dd className="font-mono font-semibold tabular-nums text-slate-900">
                  {stats.annotatedPapers}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-slate-600">Total likes received</dt>
                <dd className="font-mono font-semibold tabular-nums text-slate-900">
                  {stats.totalLikes}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-slate-600">Total comments</dt>
                <dd className="font-mono font-semibold tabular-nums text-slate-900">
                  {stats.totalComments}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-slate-600">AI examiner checks</dt>
                <dd className="font-mono font-semibold tabular-nums text-slate-900">
                  {stats.totalChecks}
                </dd>
              </div>
            </dl>
          </div>
        </div>
      ) : visiblePapers.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center">
          <p className="font-display text-base font-semibold text-slate-900">
            {channelTab === 'annotated'
              ? 'No annotated scripts yet'
              : 'No past papers uploaded on this channel yet'}
          </p>
          <p className="mt-1.5 text-sm text-slate-600 max-w-md mx-auto">
            {isSelf
              ? 'Upload a PDF past paper or run an AI Examiner Check in Paper Studio to showcase your worked scripts here.'
              : 'This creator has not shared any public papers in this tab yet.'}
          </p>
          {isSelf && (
            <button
              type="button"
              onClick={onGoToUpload}
              className="mt-5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
            >
              Upload Past Paper PDF
            </button>
          )}
        </div>
      ) : (
        <div
          data-testid="profile-papers-grid"
          className="grid grid-cols-1 gap-5 md:grid-cols-2"
        >
          {visiblePapers.map((paper) => {
            const firstPage = paper.pages[0];
            const likeCount = paper.likeCount ?? 0;
            const commentCount = paper.commentCount ?? 0;

            return (
              <article
                key={paper.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-slate-300"
              >
                <div className="flex items-start gap-4">
                  <div className="h-28 w-20 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
                    {firstPage ? (
                      <img
                        src={
                          firstPage.thumbnailDataUrl ||
                          firstPage.annotatedImageUrl ||
                          firstPage.originalImageUrl
                        }
                        alt={`${paper.title} preview`}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover object-top"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-xs text-slate-400">
                        PDF
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                      <span className="font-medium text-slate-700">
                        {paper.board}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums text-slate-700">
                        {paper.paperCode}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{paper.session}</span>
                    </div>

                    <h2 className="mt-1.5 font-display text-base font-semibold text-slate-900 truncate">
                      {paper.title}
                    </h2>

                    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                      <span>{paper.subject}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {paper.pages.length}{' '}
                        {paper.pages.length === 1 ? 'page' : 'pages'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {paper.totalMarks} marks
                      </span>
                    </div>

                    <div className="mt-3 flex items-center gap-4 text-xs text-slate-600">
                      <button
                        type="button"
                        disabled={likingPaperId === paper.id}
                        onClick={() => void handleLikeClick(paper)}
                        aria-pressed={Boolean(paper.likedByMe)}
                        aria-label={`Like ${paper.title}`}
                        className={`inline-flex items-center gap-1.5 font-medium transition-colors ${
                          paper.likedByMe
                            ? 'text-red-600'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <Heart
                          className={`h-3.5 w-3.5 ${
                            paper.likedByMe ? 'fill-red-600 text-red-600' : ''
                          }`}
                          aria-hidden="true"
                        />
                        <span className="font-mono tabular-nums">
                          {likeCount}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onOpenPaper(paper.id)}
                        aria-label={`View comments for ${paper.title}`}
                        className="inline-flex items-center gap-1.5 font-medium text-slate-600 hover:text-slate-900 transition-colors"
                      >
                        <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                        <span className="font-mono tabular-nums">
                          {commentCount}
                        </span>
                      </button>

                      {onReportPaper && !(isSelf && currentUser && paper.ownerId === currentUser.uid) && (
                        <button
                          type="button"
                          onClick={() => onReportPaper(paper)}
                          aria-label={`Report or request takedown for ${paper.title}`}
                          title="Report / Takedown"
                          className="inline-flex items-center gap-1 font-medium text-slate-500 hover:text-red-700 transition-colors"
                        >
                          <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Report</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3.5">
                  {isSelf && currentUser && paper.ownerId === currentUser.uid ? (
                    <button
                      type="button"
                      onClick={() =>
                        void onToggleShare(paper.id, !paper.isCommunityShared)
                      }
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
                    >
                      {paper.isCommunityShared ? (
                        <>
                          <Globe
                            className="h-3.5 w-3.5 text-emerald-700"
                            aria-hidden="true"
                          />
                          <span>Community Shared</span>
                        </>
                      ) : (
                        <>
                          <Lock
                            className="h-3.5 w-3.5 text-slate-400"
                            aria-hidden="true"
                          />
                          <span>Private Draft</span>
                        </>
                      )}
                    </button>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
                      <Globe
                        className="h-3.5 w-3.5 text-emerald-700"
                        aria-hidden="true"
                      />
                      <span>Community Shared</span>
                    </span>
                  )}

                  <button
                    type="button"
                    onClick={() => onOpenPaper(paper.id)}
                    className="inline-flex w-full sm:w-auto min-h-[40px] sm:min-h-0 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 sm:py-1.5 text-xs font-semibold text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>Open in Studio</span>
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
