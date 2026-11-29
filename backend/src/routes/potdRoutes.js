import express from 'express';
import axios from 'axios';
import { dbHelper } from '../config/dbHelper.js';
import { fetchGfgProfileMetrics } from '../utils/gfgParser.js';

const router = express.Router();

// GET /api/potd
// Fetches the live Problem of the Day from LeetCode GraphQL
router.get('/', async (req, res) => {
  try {
    const query = `
      query questionOfToday {
        activeDailyCodingChallengeQuestion {
          date
          link
          question {
            difficulty
            title
            titleSlug
          }
        }
      }
    `;

    const response = await axios.post('https://leetcode.com/graphql', {
      query
    }, {
      headers: {
        'Content-Type': 'application/json',
      }
    });

    if (response.data && response.data.data && response.data.data.activeDailyCodingChallengeQuestion) {
      const potdData = response.data.data.activeDailyCodingChallengeQuestion;
      res.json({
        date: potdData.date,
        link: `https://leetcode.com${potdData.link}`,
        id: potdData.question.titleSlug,
        title: potdData.question.title,
        difficulty: potdData.question.difficulty
      });
    } else {
      res.status(500).json({ error: 'Unexpected response format from LeetCode' });
    }
  } catch (error) {
    console.error('Error fetching POTD:', error.message);
    res.status(500).json({ error: 'Failed to fetch POTD from LeetCode' });
  }
});

// GET /api/potd/gfg
// Fetches the live Problem of the Day from GeeksforGeeks
router.get('/gfg', async (req, res) => {
  try {
    const response = await axios.get('https://practiceapi.geeksforgeeks.org/api/vr/problems-of-day/problem/today/');
    if (response.data && response.data.problem_name) {
      res.json({
        date: response.data.date.split(' ')[0],
        link: response.data.problem_url,
        id: response.data.problem_id.toString(),
        title: response.data.problem_name,
        difficulty: response.data.difficulty
      });
    } else {
      res.status(500).json({ error: 'Unexpected response format from GFG' });
    }
  } catch (error) {
    console.error('Error fetching GFG POTD:', error.message);
    res.status(500).json({ error: 'Failed to fetch POTD from GeeksforGeeks' });
  }
});

export const resolveGfgHandle = (user) => {
  if (!user) return '';
  let gfgHandle = user.gfgHandle;
  if (!gfgHandle && Array.isArray(user.credentials)) {
    const gfgCred = user.credentials.find(c => c.platform === 'GeeksforGeeks' || c.platform === 'GFG');
    if (gfgCred?.handle) gfgHandle = gfgCred.handle;
  }
  return gfgHandle || user.leetcodeHandle || user.username || '';
};

export const syncGfgUserStats = async (user, {
  httpGet = axios.get,
  db = dbHelper,
  hasLocalToday = false
} = {}) => {
  const savedStreak = typeof user?.gfgStreak === 'number' ? user.gfgStreak : null;
  const savedMaxStreak = typeof user?.gfgMaxStreak === 'number' ? user.gfgMaxStreak : null;
  const savedTotalSolved = typeof user?.gfgTotalSolved === 'number' ? user.gfgTotalSolved : null;

  const gfgHandle = resolveGfgHandle(user);
  if (!gfgHandle) {
    return {
      streak: savedStreak,
      maxStreak: savedMaxStreak,
      totalSolved: savedTotalSolved,
      todaySolved: hasLocalToday,
      success: false
    };
  }

  const fetchResult = await fetchGfgProfileMetrics(gfgHandle, httpGet);
  if (!fetchResult.success || !fetchResult.metrics) {
    return {
      streak: savedStreak,
      maxStreak: savedMaxStreak,
      totalSolved: savedTotalSolved,
      todaySolved: hasLocalToday,
      success: false
    };
  }

  const m = fetchResult.metrics;
  const currentVal = m.currentStreak ?? savedStreak;
  const totalVal = m.podCorrectSubmissions ?? m.totalSolved ?? savedTotalSolved;
  const maxCandidates = [m.longestStreak, currentVal, savedMaxStreak].filter(
    (v) => typeof v === 'number'
  );
  const maxVal = maxCandidates.length > 0 ? Math.max(...maxCandidates) : null;

  const updates = {};
  if (currentVal !== null && user.gfgStreak !== currentVal) {
    updates.gfgStreak = currentVal;
  }
  if (maxVal !== null && user.gfgMaxStreak !== maxVal) {
    updates.gfgMaxStreak = maxVal;
  }
  if (totalVal !== null && user.gfgTotalSolved !== totalVal) {
    updates.gfgTotalSolved = totalVal;
  }

  if (Object.keys(updates).length > 0 && db?.updateUser) {
    updates.gfgLastSyncedAt = new Date();
    await db.updateUser(user._id, updates);
  }

  return {
    streak: currentVal,
    maxStreak: maxVal,
    totalSolved: totalVal,
    todaySolved: (typeof m.currentStreak === 'number' && m.currentStreak > 0) || hasLocalToday,
    success: true
  };
};

// GET /api/potd/user-stats/:userId
// Automatically fetches LC and GFG POTD streak and total POTD solved count
router.get('/user-stats/:userId', async (req, res) => {
  try {
    const user = await dbHelper.getUserById(req.params.userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    let lcStats = { streak: 0, totalSolved: 0, todaySolved: false };
    let gfgStats = {
      streak: typeof user.gfgStreak === 'number' ? user.gfgStreak : null,
      maxStreak: typeof user.gfgMaxStreak === 'number' ? user.gfgMaxStreak : null,
      totalSolved: typeof user.gfgTotalSolved === 'number' ? user.gfgTotalSolved : null,
      todaySolved: false,
      success: false
    };

    // 1. Fetch LeetCode POTD Streak & Total POTD Solved automatically
    if (user.leetcodeHandle) {
      try {
        const now = new Date();
        const year = now.getFullYear();
        const month = now.getMonth() + 1;
        const todayStr = now.toISOString().split('T')[0];

        const query = `
          query userPotdStats($username: String!, $year: Int!, $month: Int!) {
            matchedUser(username: $username) {
              userCalendar(year: $year) {
                streak
                totalActiveDays
                submissionCalendar
              }
            }
            activeDailyCodingChallengeQuestion {
              date
              userStatus
              link
              question {
                titleSlug
                title
                difficulty
              }
            }
            dailyCodingChallengeV2(year: $year, month: $month) {
              challenges {
                date
                userStatus
                question {
                  titleSlug
                  title
                }
              }
            }
            recentAcSubmissionList(username: $username, limit: 30) {
              title
              titleSlug
              timestamp
            }
          }
        `;

        const lcRes = await axios.post('https://leetcode.com/graphql', {
          query,
          variables: { username: user.leetcodeHandle, year, month }
        }, {
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
          },
          timeout: 8000
        });

        const data = lcRes.data?.data;
        const activePotd = data?.activeDailyCodingChallengeQuestion;
        const todaySlug = activePotd?.question?.titleSlug;
        const activeUserStatus = activePotd?.userStatus;
        const recentSubmissions = data?.recentAcSubmissionList || [];

        // Check local SheetProgress for POTD
        const sheetProgress = await dbHelper.getSheetProgress(req.params.userId);
        const lcProgress = sheetProgress.filter(p => p.patternId === 'potd' && p.status === 'solved');
        const hasLocalToday = lcProgress.some(p => {
          const dateStr = p.updatedAt ? new Date(p.updatedAt).toISOString().split('T')[0] : '';
          return dateStr === todayStr;
        });

        // Check if today's POTD is solved
        const hasRecentAc = recentSubmissions.some(sub => {
          if (sub.titleSlug !== todaySlug) return false;
          const subDate = new Date(Number(sub.timestamp) * 1000).toISOString().split('T')[0];
          return subDate === todayStr;
        });

        const isTodaySolved = activeUserStatus === 'Finish' || activeUserStatus === 'SOLVED' || hasRecentAc || hasLocalToday;

        // Calculate POTD-specific solved count & streak
        const challenges = data?.dailyCodingChallengeV2?.challenges || [];
        let potdTotalSolved = 0;
        let potdStreak = 0;

        challenges.forEach(c => {
          if (c.userStatus === 'Finish' || c.userStatus === 'SOLVED') {
            potdTotalSolved++;
          }
        });

        potdTotalSolved = Math.max(potdTotalSolved, lcProgress.length);

        const sortedChallenges = [...challenges].sort((a, b) => b.date.localeCompare(a.date));
        const todayIndex = sortedChallenges.findIndex(c => c.date === todayStr);
        const checkStart = isTodaySolved ? (todayIndex >= 0 ? todayIndex : 0) : (todayIndex >= 0 ? todayIndex + 1 : 0);

        if (checkStart >= 0 && checkStart < sortedChallenges.length) {
          for (let i = checkStart; i < sortedChallenges.length; i++) {
            if (sortedChallenges[i].userStatus === 'Finish' || sortedChallenges[i].userStatus === 'SOLVED') {
              potdStreak++;
            } else {
              break;
            }
          }
        }

        lcStats = {
          streak: potdStreak,
          totalSolved: potdTotalSolved,
          todaySolved: isTodaySolved
        };
      } catch (lcErr) {
        console.warn('LeetCode automatic streak fetch error:', lcErr.message);
        const sheetProgress = await dbHelper.getSheetProgress(req.params.userId);
        const lcProgress = sheetProgress.filter(p => p.patternId === 'potd' && p.status === 'solved');
        const todayStr = new Date().toISOString().split('T')[0];
        const hasLocalToday = lcProgress.some(p => {
          const dateStr = p.updatedAt ? new Date(p.updatedAt).toISOString().split('T')[0] : '';
          return dateStr === todayStr;
        });

        lcStats = {
          streak: lcProgress.length || 0,
          totalSolved: lcProgress.length || 0,
          todaySolved: hasLocalToday
        };
      }
    }

    // 2. Fetch GeeksforGeeks Streak & Total Solved automatically
    try {
      const sheetProgress = await dbHelper.getSheetProgress(req.params.userId);
      const gfgProgress = sheetProgress.filter(p => p.patternId === 'gfg_potd' && p.status === 'solved');
      const todayStr = new Date().toISOString().split('T')[0];
      const hasLocalToday = gfgProgress.some(p => {
        const dateStr = p.updatedAt ? new Date(p.updatedAt).toISOString().split('T')[0] : '';
        return dateStr === todayStr;
      });

      gfgStats = await syncGfgUserStats(user, {
        httpGet: axios.get,
        db: dbHelper,
        hasLocalToday
      });
    } catch (gfgErr) {
      console.warn('GFG automatic streak fetch error:', gfgErr.message);
    }

    res.json({
      leetcode: lcStats,
      geeksforgeeks: gfgStats
    });
  } catch (err) {
    console.error('Failed to fetch user potd stats:', err.message);
    res.status(500).json({ error: err.message });
  }
});

export default router;
