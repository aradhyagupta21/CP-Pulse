import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseGfgProfileHtml, fetchGfgProfileMetrics } from '../src/utils/gfgParser.js';
import { syncGfgUserStats } from '../src/routes/potdRoutes.js';
import { apiService } from '../src/services/apiService.js';
import { dbHelper, normalizeSheetStatus } from '../src/config/dbHelper.js';
import SheetProgress from '../src/models/SheetProgress.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SHEET_JSON_PATH = path.resolve(__dirname, '../data/sheet.json');
const USERS_JSON_PATH = path.resolve(__dirname, '../data/users.json');

const makeMockDb = (initialUser) => {
  let user = { ...initialUser };
  let updateCalls = 0;
  return {
    getUser: () => user,
    getUpdateCalls: () => updateCalls,
    async updateUser(id, updates) {
      updateCalls += 1;
      user = { ...user, ...updates };
      return user;
    },
  };
};

test('1. Successful GFG profile retrieval parses metrics and updates DB', async () => {
  const html = `
    <html><script>
      "total_problems_solved": 130,
      "score": 505,
      "pod_solved_current_streak": 4,
      "pod_solved_longest_streak": 37,
      "pod_correct_submissions_count": 115
    </script></html>
  `;

  const parsed = parseGfgProfileHtml(html);
  assert.equal(parsed.valid, true);
  assert.deepEqual(parsed.metrics, {
    totalSolved: 130,
    score: 505,
    currentStreak: 4,
    longestStreak: 37,
    podCorrectSubmissions: 115,
  });

  const db = makeMockDb({
    _id: 'u_test_1',
    gfgHandle: 'testuser',
    gfgStreak: 2,
    gfgMaxStreak: 30,
    gfgTotalSolved: 110,
  });

  const httpGet = async () => ({ status: 200, data: html });
  const result = await syncGfgUserStats(db.getUser(), { httpGet, db, hasLocalToday: false });

  assert.equal(result.success, true);
  assert.equal(result.streak, 4);
  assert.equal(result.maxStreak, 37);
  assert.equal(result.totalSolved, 115);
  assert.equal(result.todaySolved, true);
  assert.equal(db.getUpdateCalls(), 1);
  assert.equal(db.getUser().gfgStreak, 4);
  assert.equal(db.getUser().gfgMaxStreak, 37);
  assert.equal(db.getUser().gfgTotalSolved, 115);

  const statsRes = await apiService.fetchGeeksforGeeks('testuser', httpGet);
  assert.equal(statsRes.solvedCount, 130);
  assert.equal(statsRes.currentRating, 505);
});

test('2. GFG returning 403 preserves existing saved statistics without DB overwrite', async () => {
  const db = makeMockDb({
    _id: 'u_test_403',
    gfgHandle: 'testuser',
    gfgStreak: 3,
    gfgMaxStreak: 37,
    gfgTotalSolved: 114,
  });

  const http403 = async () => {
    const err = new Error('Request failed with status code 403');
    err.response = { status: 403 };
    throw err;
  };

  const result = await syncGfgUserStats(db.getUser(), { httpGet: http403, db, hasLocalToday: false });
  assert.equal(result.success, false);
  assert.equal(result.streak, 3);
  assert.equal(result.maxStreak, 37);
  assert.equal(result.totalSolved, 114);
  assert.equal(db.getUpdateCalls(), 0);
  assert.deepEqual(
    {
      gfgStreak: db.getUser().gfgStreak,
      gfgMaxStreak: db.getUser().gfgMaxStreak,
      gfgTotalSolved: db.getUser().gfgTotalSolved,
    },
    { gfgStreak: 3, gfgMaxStreak: 37, gfgTotalSolved: 114 }
  );

  const statsRes = await apiService.fetchGeeksforGeeks('testuser', http403);
  assert.equal(statsRes, null);
});

test('3. GFG returning challenge HTML with 200 status is rejected and preserves saved stats', async () => {
  const challengeHtml = `
    <!DOCTYPE html>
    <html>
      <head><title>Just a moment...</title></head>
      <body><div>Checking your browser before accessing geeksforgeeks.org</div></body>
    </html>
  `;

  const parsed = parseGfgProfileHtml(challengeHtml);
  assert.equal(parsed.valid, false);
  assert.equal(parsed.metrics, null);

  const db = makeMockDb({
    _id: 'u_test_challenge',
    gfgHandle: 'testuser',
    gfgStreak: 0,
    gfgMaxStreak: 37,
    gfgTotalSolved: 114,
  });

  const httpChallenge = async () => ({ status: 200, data: challengeHtml });
  const result = await syncGfgUserStats(db.getUser(), { httpGet: httpChallenge, db, hasLocalToday: false });

  assert.equal(result.success, false);
  assert.equal(result.streak, 0);
  assert.equal(result.maxStreak, 37);
  assert.equal(result.totalSolved, 114);
  assert.equal(db.getUpdateCalls(), 0);

  const statsRes = await apiService.fetchGeeksforGeeks('testuser', httpChallenge);
  assert.equal(statsRes, null);
});

test('4. GFG returning missing or invalid metrics does not overwrite or use POTD count', async () => {
  const invalidHtml = `<html><script>"total_problems_solved": "N/A", "score": 999</script></html>`;
  const parsed = parseGfgProfileHtml(invalidHtml);
  assert.equal(parsed.valid, false);

  const db = makeMockDb({
    _id: 'u_test_invalid',
    gfgHandle: 'testuser',
    gfgStreak: null,
    gfgMaxStreak: null,
    gfgTotalSolved: null,
  });

  const httpInvalid = async () => ({ status: 200, data: invalidHtml });
  const result = await syncGfgUserStats(db.getUser(), { httpGet: httpInvalid, db, hasLocalToday: true });

  assert.equal(result.success, false);
  assert.equal(result.streak, null);
  assert.equal(result.maxStreak, null);
  assert.equal(result.totalSolved, null);
  assert.equal(db.getUpdateCalls(), 0);

  const statsRes = await apiService.fetchGeeksforGeeks('testuser', httpInvalid);
  assert.equal(statsRes, null);
});

test('5. Legitimate current streak of zero (0) is preserved as 0, not replaced by max streak', async () => {
  const htmlWithZeroStreak = `
    <html><script>
      "total_problems_solved": 130,
      "score": 505,
      "pod_solved_current_streak": 0,
      "pod_solved_longest_streak": 37,
      "pod_correct_submissions_count": 114
    </script></html>
  `;

  const db = makeMockDb({
    _id: 'u_test_zero',
    gfgHandle: 'testuser',
    gfgStreak: 5,
    gfgMaxStreak: 37,
    gfgTotalSolved: 114,
  });

  const httpZero = async () => ({ status: 200, data: htmlWithZeroStreak });
  const result = await syncGfgUserStats(db.getUser(), { httpGet: httpZero, db, hasLocalToday: false });

  assert.equal(result.success, true);
  assert.equal(result.streak, 0);
  assert.equal(result.maxStreak, 37);
  assert.equal(result.totalSolved, 114);
  assert.equal(result.todaySolved, false);
  assert.equal(db.getUser().gfgStreak, 0);
  assert.equal(db.getUser().gfgMaxStreak, 37);

  // Subsequent failed fetch must preserve the saved 0 streak instead of turning it into null or POTD count
  const httpFail = async () => {
    throw new Error('ECONNRESET');
  };
  const failResult = await syncGfgUserStats(db.getUser(), { httpGet: httpFail, db, hasLocalToday: false });
  assert.equal(failResult.success, false);
  assert.equal(failResult.streak, 0);
  assert.equal(failResult.maxStreak, 37);
  assert.equal(failResult.totalSolved, 114);
});

test('6. Legitimate zero totalSolved (0) on GFG profile is accepted rather than dropped', async () => {
  const htmlZeroSolved = `<html><script>"total_problems_solved": 0, "score": 0</script></html>`;
  const httpGet = async () => ({ status: 200, data: htmlZeroSolved });
  const statsRes = await apiService.fetchGeeksforGeeks('brandnewuser', httpGet);

  assert.notEqual(statsRes, null);
  assert.equal(statsRes.solvedCount, 0);
  assert.equal(statsRes.currentRating, 0);
});

test('7. CodeChef scraping rejects challenge HTML and avoids hardcoded 50 fallback', async () => {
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

test('8. MongoDB SheetProgress enum validation and local JSON fallback behave consistently', async () => {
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

test('9. Profile update without phone, graduationYear, or cgpa preserves historical values', async () => {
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
