# SpeakUp AI Security Specification

## 1. Data Invariants
1. Every document under `/users/{userId}` and its subcollections (`sessions`, `vocabulary`, `dailyLogs`) is strictly private and accessible only when `request.auth != null`, `request.auth.token.email_verified == true`, and `request.auth.uid == userId`.
2. Subcollection writes (`sessions`, `vocabulary`, `dailyLogs`) verify that the parent `/users/{userId}` profile document exists (Master Gate) and that `incoming().userId == request.auth.uid`.
3. All document IDs are hardened via `isValidId()` (`^[a-zA-Z0-9_\-]+$`, max 128 chars).
4. All strings enforce explicit `.size()` bounds matching `firebase-blueprint.json`, and all enum fields (`level`, `mode`) strictly validate against allowed sets.
5. `createdAt` and `userId` are immutable after creation; `createdAt` and `updatedAt` strictly equal `request.time` on writes.
6. Updates are partitioned into explicit action allowlists using `affectedKeys().hasOnly(...)` wrapped inside `isValid[Entity](incoming())`.
7. All `allow list` rules explicitly enforce `resource.data.userId == request.auth.uid`.

## 2. The Dirty Dozen Adversarial Payloads
1. **Unauthenticated Profile Read**: Read `/users/user_a` with `auth == null` -> DENIED.
2. **Cross-User PII/Profile Read**: User B reads `/users/user_a` -> DENIED.
3. **Unverified Email Write**: User A with `email_verified: false` creates `/users/user_a` -> DENIED.
4. **Shadow Field Injection**: User A creates `/users/user_a` with extra `isAdmin: true` -> DENIED.
5. **Identity Spoofing on Subcollection**: User A creates `/users/user_a/sessions/s1` with `userId: "user_b"` -> DENIED.
6. **Orphaned Subcollection Write**: User A writes `/users/user_a/vocabulary/w1` when `/users/user_a` does not exist -> DENIED.
7. **ID Poisoning**: User A writes `/users/user_a/sessions/invalid..id$$` -> DENIED.
8. **Denial-of-Wallet String Overflow**: User A writes `/users/user_a/sessions/s1` with a 10KB `summary` -> DENIED.
9. **Client Timestamp Forgery**: User A creates `/users/user_a/vocabulary/w1` with backdated `createdAt` != `request.time` -> DENIED.
10. **Immutable Field Mutation**: User A updates `/users/user_a` trying to alter `createdAt` or `userId` -> DENIED.
11. **Value Poisoning on Allowed Update Field**: User A updates `/users/user_a` setting `level: "godmode"` -> DENIED.
12. **Cross-User List Scraping**: User B queries `list` on `/users/user_a/sessions` -> DENIED.
