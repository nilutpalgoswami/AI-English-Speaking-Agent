/**
 * SpeakUp AI — Firestore Security Rules Specification Tests (Phase 0 TDD)
 * Documents and verifies all 12 adversarial payloads against the Eight Pillars.
 */
export interface AdversarialPayloadCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const dirtyDozenPayloads: AdversarialPayloadCase[] = [
  {
    id: 1,
    name: 'Unauthenticated profile read',
    operation: 'get',
    path: '/users/user_a',
    auth: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Cross-user profile read (PII isolation)',
    operation: 'get',
    path: '/users/user_a',
    auth: { uid: 'user_b', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Unverified email profile creation',
    operation: 'create',
    path: '/users/user_a',
    auth: { uid: 'user_a', email_verified: false },
    payload: { userId: 'user_a', displayName: 'Learner', level: 'beginner' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Shadow field injection on profile',
    operation: 'create',
    path: '/users/user_a',
    auth: { uid: 'user_a', email_verified: true },
    payload: { userId: 'user_a', isAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Identity spoofing on session creation',
    operation: 'create',
    path: '/users/user_a/sessions/sess_1',
    auth: { uid: 'user_a', email_verified: true },
    payload: { userId: 'user_b', mode: 'conversation', topic: 'Travel', level: 'beginner' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Orphaned vocabulary creation without parent profile',
    operation: 'create',
    path: '/users/ghost_user/vocabulary/word_1',
    auth: { uid: 'ghost_user', email_verified: true },
    payload: { userId: 'ghost_user', word: 'Eloquent' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Document ID poisoning with invalid characters',
    operation: 'create',
    path: '/users/user_a/sessions/bad..id$$',
    auth: { uid: 'user_a', email_verified: true },
    payload: { userId: 'user_a', mode: 'conversation' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Denial-of-Wallet oversized summary payload',
    operation: 'create',
    path: '/users/user_a/sessions/sess_2',
    auth: { uid: 'user_a', email_verified: true },
    payload: { userId: 'user_a', summary: 'x'.repeat(2000) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Backdated client timestamp forgery',
    operation: 'create',
    path: '/users/user_a/vocabulary/word_2',
    auth: { uid: 'user_a', email_verified: true },
    payload: { userId: 'user_a', createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Immutable createdAt mutation on profile update',
    operation: 'update',
    path: '/users/user_a',
    auth: { uid: 'user_a', email_verified: true },
    payload: { createdAt: '2025-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Value poisoning on allowed level field',
    operation: 'update',
    path: '/users/user_a',
    auth: { uid: 'user_a', email_verified: true },
    payload: { level: 'superuser' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Cross-user list scraping on sessions',
    operation: 'list',
    path: '/users/user_a/sessions',
    auth: { uid: 'user_b', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
];
