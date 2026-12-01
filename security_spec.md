# VagaPilot Firestore Security Specification

## 1. Security Invariants
1. **Default-Deny Baseline:** Every path not explicitly matched is denied (`allow read, write: if false`).
2. **Strict PII Isolation (LGPD):** Resumes (full name, email, phone, work history), tracked jobs, settings, and interview transcripts are stored exclusively under `/users/{userId}/...`. Only the verified owner (`request.auth.uid == userId && request.auth.token.email_verified == true`) can `get`, `list`, `create`, `update`, or `delete`. No public reads exist anywhere.
3. **Immutable Ownership & Document ID Binding:** `ownerUid` must equal `userId` on create and cannot be changed on update. Document `id` field must match the path wildcard `{resumeId}`, `{jobId}`, or `{reportId}` and pass `isValidId()`.
4. **Strict Schema & Allowlist Enforcement:** Every write validates `keys().hasOnly(...)` and `keys().hasAll(...)` on create, and `diff(resource.data).affectedKeys().hasOnly(...)` on update.
5. **Bounded Sizes & Enums:** Every string and array enforces explicit `.size()` ceilings; enums (`theme`, `copilotSide`, `contractType`, `template`, `atsType`, `language`, `stage`, `closedSubStatus`, `interviewType`) are strictly allowlisted.
6. **Server-Authoritative Timestamps:** Every write must set `serverUpdatedAt == request.time`.

## 2. Adversarial "Dirty Dozen" Payloads (Must All Be Denied)
1. Unauthenticated read/write to `/users/{uid}/resumes/{id}`.
2. Cross-tenant read/list/write (`auth.uid = "userA"` targeting `/users/userB/resumes/{id}`).
3. Unverified email token (`email_verified: false`) attempting read or write.
4. Extra unpermitted field injection (e.g., `role: "admin"`, `isPro: true`) on `settings` or `resumes`.
5. Oversized string DoS (`summary.size() > 6000` or `description.size() > 35000`).
6. Oversized array DoS (`skills.size() > 120` or `experiences.size() > 40`).
7. Invalid enum value (e.g., `stage: "HiredByHacker"` or `template: "evil"`).
8. Path/ID spoofing (`data.id != resumeId` or invalid characters like `../other`).
9. Ownership reassignment on update (`ownerUid` mutated from `userA` to `userB`).
10. Backdated or client-forged `serverUpdatedAt` (`!= request.time`).
11. Out-of-range numeric score (`matchScore: 999` or `overallScore: -5` or `redactedCount: -1`).
12. Access to any unknown collection (e.g., `/test/connection`, `/admin/config`).
