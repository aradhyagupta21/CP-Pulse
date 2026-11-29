import express from 'express';
import axios from 'axios';
import { dbHelper } from '../config/dbHelper.js';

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

// GET /api/potd/user-stats/:userId
// Automatically fetches LeetCode POTD streak and total POTD solved count
router.get('/user-stats/:userId', async (req, res) => {
  try {
    const user = await dbHelper.getUserById(req.params.userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    let lcStats = { streak: 0, totalSolved: 0, todaySolved: false };

    // Fetch LeetCode POTD Streak & Total POTD Solved automatically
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

    res.json({
      leetcode: lcStats
    });
  } catch (err) {
    console.error('Failed to fetch user potd stats:', err.message);
    res.status(500).json({ error: err.message });
  }
});

export default router;
