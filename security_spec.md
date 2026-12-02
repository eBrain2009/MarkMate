# MarkMate Firestore Security Specification

## 1. Data Invariants
1. A `UserProfile` document under `/users/{userId}` can only be read or created by the matching verified user (`request.auth.uid == userId`), and starts on `starter_free` (`checksLimit == 3`, `checksUsed == 0`, `priceUsdMonthly == 0`).
2. `checksUsed` can only increment by `+1` per update and must never exceed `checksLimit`.
3. Every `CheckLedgerEntry` under `/users/{userId}/ledger/{entryId}` requires an existing parent `/users/{userId}` document and `userId == request.auth.uid`, and is immutable once created.
4. Every `PastPaperDoc` under `/papers/{paperId}` must have `ownerId == request.auth.uid` on creation, server timestamps (`createdAt == request.time`, `updatedAt == request.time`), and `board` in the approved exam board allowlist.
5. Non-owners can read `/papers/{paperId}` and `/papers/{paperId}/pages/{pageId}` only when `isCommunityShared == true`.
6. Every `PaperPageDoc` under `/papers/{paperId}/pages/{pageId}` validates parent `/papers/{paperId}` ownership via `get()` on write and enforces bounded string/array sizes under the 1MB Firestore document limit.
7. Every `PublicProfile` under `/publicProfiles/{userId}` stores zero private PII (`email` or billing fields), is individually readable via `get` (collection `list` is disabled to prevent scraping), and can only be created or edited by the verified owner (`request.auth.uid == userId`).
8. Every `PaperLike` under `/papers/{paperId}/likes/{likeUserId}` keys on `likeUserId == request.auth.uid` so a user cannot double-like a paper, validates parent `/papers/{paperId}` visibility via `get()`, and can only be deleted by the liker or paper owner.
9. Every `PaperComment` under `/papers/{paperId}/comments/{commentId}` enforces `authorId == request.auth.uid`, bounded text (`1..1000` chars), server `createdAt == request.time`, and deletion restricted to comment author or paper owner.
10. Every `SpeakingSession` under `/users/{userId}/speakingSessions/{sessionId}` is strictly owner-only (`userId == request.auth.uid`), validates bounded marks (`overallAwarded <= overallMax`), requires server `createdAt == request.time`, and allows owner deletion only.

## 2. Adversarial Payloads ("Dirty Dozen" + Social Hardening)
1. Read another user's `/users/{otherUid}` profile (PII leak test) -> `PERMISSION_DENIED`.
2. List `/users` collection -> `PERMISSION_DENIED`.
3. Create `/users/{uid}` with forged `planId: "pro_20"` and `checksLimit: 50` -> `PERMISSION_DENIED`.
4. Update `/users/{uid}` with `checksUsed: -10` or `checksUsed: 51` -> `PERMISSION_DENIED`.
5. Update `/users/{uid}` injecting an unallowed shadow field `isAdmin: true` -> `PERMISSION_DENIED`.
6. Create `/users/{uid}` with `email_verified == false` -> `PERMISSION_DENIED`.
7. Create `/users/{uid}/ledger/{entryId}` when parent user doc does not exist or `userId != auth.uid` -> `PERMISSION_DENIED`.
8. Update or delete an existing ledger entry -> `PERMISSION_DENIED`.
9. Create `/papers/{paperId}` with spoofed `ownerId` belonging to another user -> `PERMISSION_DENIED`.
10. List `/papers` with an unauthenticated request when `isCommunityShared == false` -> `PERMISSION_DENIED`.
11. Update `/papers/{paperId}` with client-forged `createdAt` or mutated `ownerId` -> `PERMISSION_DENIED`.
12. Create `/papers/{paperId}/pages/1` with a 1KB+ document ID or missing parent paper -> `PERMISSION_DENIED`.
13. List `/publicProfiles` to scrape user directory, or inject `email` into `/publicProfiles/{uid}` -> `PERMISSION_DENIED`.
14. Create `/papers/{paperId}/likes/{otherUid}` impersonating another user -> `PERMISSION_DENIED`.
15. Create `/papers/{paperId}/comments/{commentId}` on a private paper not owned by caller or with forged `authorId` -> `PERMISSION_DENIED`.
16. Delete another user's comment when caller is neither the comment author nor the paper owner -> `PERMISSION_DENIED`.
17. Read or write another user's `/users/{otherUid}/speakingSessions/{sessionId}` -> `PERMISSION_DENIED`.


