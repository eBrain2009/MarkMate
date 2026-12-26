import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SEO_CONTACT_EMAIL,
  SEO_DEFAULT_DESCRIPTION,
  SEO_DEFAULT_TITLE,
  buildRouteSeoMeta,
} from './seo.ts';

test('default landing SEO metadata hits optimal title and description lengths', () => {
  const meta = buildRouteSeoMeta({
    inWorkspace: false,
    legalPage: null,
    unauthView: 'landing',
    authMode: 'signin',
    activeTab: 'library',
    selectedPaper: null,
  });
  assert.equal(meta.title, SEO_DEFAULT_TITLE);
  assert.equal(meta.description, SEO_DEFAULT_DESCRIPTION);
  assert.ok(meta.title.length >= 30 && meta.title.length <= 60);
  assert.ok(meta.description.length >= 120 && meta.description.length <= 160);
  assert.equal(meta.canonicalUrl, 'https://markmate.dev/');
  assert.match(meta.robots, /index, follow/);
  assert.equal(SEO_CONTACT_EMAIL, 'markmate@markmate.dev');
});

test('public library, billing, and legal routes are indexable with canonical URLs', () => {
  const library = buildRouteSeoMeta({
    inWorkspace: true,
    legalPage: null,
    unauthView: 'landing',
    authMode: 'signin',
    activeTab: 'library',
    selectedPaper: null,
  });
  assert.equal(library.canonicalUrl, 'https://markmate.dev/library');
  assert.match(library.robots, /index, follow/);

  const dmca = buildRouteSeoMeta({
    inWorkspace: false,
    legalPage: 'dmca',
    unauthView: 'landing',
    authMode: 'signin',
    activeTab: 'library',
    selectedPaper: null,
  });
  assert.equal(dmca.canonicalUrl, 'https://markmate.dev/dmca');
  assert.match(dmca.description, /markmate@markmate\.dev/);
  assert.equal(dmca.robots, 'index, follow');
});

test('auth, history, and private studio papers emit noindex to protect private content', () => {
  const auth = buildRouteSeoMeta({
    inWorkspace: false,
    legalPage: null,
    unauthView: 'auth',
    authMode: 'signup',
    activeTab: 'library',
    selectedPaper: null,
  });
  assert.match(auth.robots, /noindex/);
  assert.equal(auth.canonicalUrl, 'https://markmate.dev/signup');

  const history = buildRouteSeoMeta({
    inWorkspace: true,
    legalPage: null,
    unauthView: 'landing',
    authMode: 'signin',
    activeTab: 'history',
    selectedPaper: null,
  });
  assert.match(history.robots, /noindex/);

  const privatePaper = buildRouteSeoMeta({
    inWorkspace: true,
    legalPage: null,
    unauthView: 'landing',
    authMode: 'signin',
    activeTab: 'studio',
    selectedPaper: {
      id: 'priv-1',
      title: 'Private Attempt',
      board: 'Edexcel',
      subject: 'Physics',
      paperCode: 'WPH11/01',
      session: 'May/June 2024',
      isCommunityShared: false,
    },
  });
  assert.match(privatePaper.robots, /noindex/);
  assert.equal(privatePaper.canonicalUrl, 'https://markmate.dev/studio/priv-1');
});

test('community-shared studio papers generate concise, indexable metadata', () => {
  const shared = buildRouteSeoMeta({
    inWorkspace: true,
    legalPage: null,
    unauthView: 'landing',
    authMode: 'signin',
    activeTab: 'studio',
    selectedPaper: {
      id: 'caie-9709-12',
      title: 'Pure Mathematics 1 Worked Script with Extra Long Descriptive Title',
      board: 'Cambridge CAIE',
      subject: 'Mathematics',
      paperCode: '9709/12',
      session: 'May/June 2024',
      isCommunityShared: true,
    },
  });
  assert.ok(shared.title.length <= 60);
  assert.ok(shared.description.length <= 160);
  assert.match(shared.title, /9709\/12/);
  assert.match(shared.robots, /index, follow/);
  assert.equal(shared.canonicalUrl, 'https://markmate.dev/studio/caie-9709-12');
});
