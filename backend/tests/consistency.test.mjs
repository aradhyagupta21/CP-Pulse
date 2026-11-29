import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { apiService } from '../src/services/apiService.js';
import { dbHelper, normalizeSheetStatus } from '../src/config/dbHelper.js';
import SheetProgress from '../src/models/SheetProgress.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SHEET_JSON_PATH = path.resolve(__dirname, '../data/sheet.json');
const USERS_JSON_PATH = path.resolve(__dirname, '../data/users.json');

test('1. CodeChef scraping rejects challenge HTML and avoids hardcoded 50 fallback', async () => {
  const challengeHttp = async (url) => {
    if (url.includes('codechef.com')) {
      return { status: 200, data: '<html><title>Just a moment</title></html>' };
    }
    return { status: 200, data: { success: true, currentRating: 1400 } }; // missing solved count
  };

  await assert.rejects(() => apiService.fetchCodeChef('testuser', challengeHttp));

  // Legitimate 0 rating and 0 solved problems on CodeChef DOM should succeed without throwing
  const zeroCcHtml = `
    <html>
      <div class="user-details-container"></div>
      <div class="rating-number">0</div>
      <div class="problems-solved"><h3>Total Problems Solved: 0</h3></div>
    </html>
  `;
  const zeroHttp = async () => ({ status: 200, data: zeroCcHtml });
  const ccStats = await apiService.fetchCodeChef('newccuser', zeroHttp);
  assert.equal(ccStats.currentRating, 0);
  assert.equal(ccStats.solvedCount, 0);
});

test('2. MongoDB SheetProgress enum validation and local JSON fallback behave consistently', async () => {
  // Mongoose schema validation check (runs offline via validateSync)
  const validDoc = new SheetProgress({
    userId: 'u_enum_test',
    problemId: 'q_1',
    patternId: 'striver-a2z',
    status: 'solved',
  });
  assert.equal(validDoc.validateSync(), undefined);

  const invalidDoc = new SheetProgress({
    userId: 'u_enum_test',
    problemId: 'q_1',
    patternId: 'striver-a2z',
    status: 'Solved',
  });
  const validationErr = invalidDoc.validateSync();
  assert.ok(validationErr?.errors?.status);

  // normalizeSheetStatus accepts case-insensitive valid values and rejects invalid ones
  assert.equal(normalizeSheetStatus('Solved'), 'solved');
  assert.equal(normalizeSheetStatus('REVISIT'), 'revisit');
  assert.equal(normalizeSheetStatus('unsolved'), 'unsolved');
  assert.throws(() => normalizeSheetStatus('completed'));

  // Local JSON fallback consistency test (preserving existing sheet.json untouched)
  const originalContent = fs.readFileSync(SHEET_JSON_PATH, 'utf8');
  try {
    const testUserId = 'u_consistency_test_tmp';
    const upserted = await dbHelper.upsertSheetProgress(testUserId, 'tmp_prob_1', 'striver-a2z', 'Solved');
    assert.equal(upserted.status, 'solved');

    const fetched = await dbHelper.getSheetProgress(testUserId);
    assert.equal(fetched.length, 1);
    assert.equal(fetched[0].status, 'solved');

    await assert.rejects(() =>
      dbHelper.upsertSheetProgress(testUserId, 'tmp_prob_1', 'striver-a2z', 'invalid_status')
    );
  } finally {
    fs.writeFileSync(SHEET_JSON_PATH, originalContent, 'utf8');
  }
});

test('3. Profile update without phone, graduationYear, or cgpa preserves historical values', async () => {
  const originalUsers = fs.readFileSync(USERS_JSON_PATH, 'utf8');
  try {
    const created = await dbHelper.createUser({
      username: 'tmp_profile_preserve_user',
      password: 'hashed_password',
      fullName: 'Initial Name',
      location: 'Delhi',
      college: 'IET',
      branch: 'CSE',
      phone: '+91 9999999999',
      graduationYear: '2027',
      cgpa: '9.10',
    });

    const updated = await dbHelper.updateUser(created._id, {
      fullName: 'Updated Name',
      location: 'Lucknow',
      college: 'IET Lucknow',
      branch: 'Computer Science Engineering',
    });

    assert.equal(updated.fullName, 'Updated Name');
    assert.equal(updated.location, 'Lucknow');
    assert.equal(updated.phone, '+91 9999999999');
    assert.equal(updated.graduationYear, '2027');
    assert.equal(updated.cgpa, '9.10');
  } finally {
    fs.writeFileSync(USERS_JSON_PATH, originalUsers, 'utf8');
  }
});
