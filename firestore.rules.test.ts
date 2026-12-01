import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');

test('firestore.rules enforces default-deny, email verification, owner isolation, and server timestamps', () => {
  const content = fs.readFileSync(rulesPath, 'utf8');

  assert.match(content, /rules_version\s*=\s*'2'/);
  assert.match(content, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
  assert.match(content, /request\.auth\.token\.email_verified == true/);
  assert.match(content, /request\.auth\.uid == userId/);
  assert.match(content, /data\.serverUpdatedAt == request\.time/);
  assert.match(content, /isValidId\(/);
  assert.match(content, /diff\(resource\.data\)\.affectedKeys\(\)\.hasOnly\(/);
  assert.doesNotMatch(content, /allow\s+(read|write|get|list):\s*if\s*true/);
});
