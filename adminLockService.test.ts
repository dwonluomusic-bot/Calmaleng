import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, beforeEach, afterEach } from 'node:test';

const originalCwd = process.cwd();
const originalEnvPassword = process.env.ADMIN_DASHBOARD_PASSWORD;
const originalVercel = process.env.VERCEL;
let tempDir: string;

beforeEach(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'admin-lock-test-'));
  process.chdir(tempDir);
  delete process.env.VERCEL;
  delete process.env.ADMIN_DASHBOARD_PASSWORD;
});

afterEach(() => {
  process.chdir(originalCwd);
  if (originalEnvPassword === undefined) {
    delete process.env.ADMIN_DASHBOARD_PASSWORD;
  } else {
    process.env.ADMIN_DASHBOARD_PASSWORD = originalEnvPassword;
  }
  if (originalVercel === undefined) {
    delete process.env.VERCEL;
  } else {
    process.env.VERCEL = originalVercel;
  }
  fs.rmSync(tempDir, { recursive: true, force: true });
});

async function loadFreshService() {
  const mod = await import(`./adminLockService.ts?t=${Date.now()}-${Math.random()}`);
  mod.resetAdminLockAttemptsForTest();
  return mod as typeof import('./adminLockService.ts');
}

test('setup_required when env secret and vault file are absent, and setup locks after first claim', async () => {
  const svc = await loadFreshService();
  assert.deepEqual(svc.getAdminLockConfigStatus(), {
    mode: 'setup_required',
    source: 'none',
  });

  const claim = await svc.claimInitialAdminLockPassword('test-pass-1');
  assert.deepEqual(claim, { ok: true, source: 'claimed' });
  assert.deepEqual(svc.getAdminLockConfigStatus(), {
    mode: 'configured',
    source: 'claimed',
  });

  const secondClaim = await svc.claimInitialAdminLockPassword('another-pass');
  assert.equal(secondClaim.ok, false);
  if (!secondClaim.ok) assert.equal(secondClaim.status, 409);

  assert.equal(svc.verifyAdminLockPassword('test-pass-1').matched, true);
  assert.equal(svc.verifyAdminLockPassword('wrong-pass').matched, false);

  const vaultContent = fs.readFileSync(
    path.join(tempDir, '.data', 'admin-lock.hash.json'),
    'utf8'
  );
  assert.equal(vaultContent.includes('test-pass-1'), false);
});

test('ADMIN_DASHBOARD_PASSWORD overrides any claimed hash', async () => {
  const svc = await loadFreshService();
  await svc.claimInitialAdminLockPassword('claimed-pass');
  process.env.ADMIN_DASHBOARD_PASSWORD = 'env-override-pass';

  assert.deepEqual(svc.getAdminLockConfigStatus(), {
    mode: 'configured',
    source: 'env',
  });
  assert.equal(svc.verifyAdminLockPassword('claimed-pass').matched, false);
  assert.equal(svc.verifyAdminLockPassword('env-override-pass').matched, true);
});

test('enforces 5-attempt 5-minute lockout and clears on expiry or success', async () => {
  const svc = await loadFreshService();
  const baseNow = 1_700_000_000_000;

  for (let i = 1; i <= 4; i += 1) {
    const state = svc.recordAdminLockFailure('admin-1', '1.2.3.4', baseNow + i * 100);
    assert.equal(state.failedAttempts, i);
    assert.equal(state.remainingAttempts, 5 - i);
    assert.equal(state.lockedUntilMs, null);
  }

  const fifth = svc.recordAdminLockFailure('admin-1', '1.2.3.4', baseNow + 500);
  assert.equal(fifth.failedAttempts, 5);
  assert.equal(fifth.remainingAttempts, 0);
  assert.equal(fifth.lockedUntilMs, baseNow + 500 + svc.ADMIN_LOCK_DURATION_MS);
  assert.ok(fifth.retryAfterSeconds > 290);

  // Rotating IP does not bypass lockout for the same admin UID
  const otherIpState = svc.getAdminLockoutState('admin-1', '9.9.9.9', baseNow + 1000);
  assert.equal(otherIpState.remainingAttempts, 0);
  assert.ok(otherIpState.lockedUntilMs !== null);

  // Another admin on the same IP is unaffected
  const otherAdminState = svc.getAdminLockoutState('admin-2', '1.2.3.4', baseNow + 1000);
  assert.equal(otherAdminState.failedAttempts, 0);
  assert.equal(otherAdminState.remainingAttempts, 5);

  // Expires after 5 minutes
  const expiredState = svc.getAdminLockoutState(
    'admin-1',
    '1.2.3.4',
    baseNow + 500 + svc.ADMIN_LOCK_DURATION_MS + 1
  );
  assert.equal(expiredState.failedAttempts, 0);
  assert.equal(expiredState.lockedUntilMs, null);
});

test('unlock token binds strictly to UID and expiration', async () => {
  const svc = await loadFreshService();
  const baseNow = 1_700_000_000_000;
  const { unlockToken, expiresAtMs } = svc.issueAdminUnlockToken('admin-uid-abc', baseNow);

  assert.equal(svc.verifyAdminUnlockToken(unlockToken, 'admin-uid-abc', baseNow + 1000), true);
  assert.equal(svc.verifyAdminUnlockToken(unlockToken, 'other-uid', baseNow + 1000), false);
  assert.equal(svc.verifyAdminUnlockToken(`${unlockToken}x`, 'admin-uid-abc', baseNow + 1000), false);
  assert.equal(svc.verifyAdminUnlockToken(unlockToken, 'admin-uid-abc', expiresAtMs + 1), false);
});
