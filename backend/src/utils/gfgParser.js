import axios from 'axios';

const DEFAULT_GFG_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
};

const extractNonNegativeInt = (html, regex) => {
  const match = html.match(regex);
  if (!match) return null;
  const parsed = Number.parseInt(match[1], 10);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return parsed;
};

/**
 * Parses GeeksforGeeks profile HTML and validates that real profile metrics exist.
 * Distinguishes valid zero values (0) from missing/invalid metrics (null).
 */
export const parseGfgProfileHtml = (rawHtml) => {
  if (typeof rawHtml !== 'string' || rawHtml.trim().length === 0) {
    return { valid: false, metrics: null };
  }

  const html = rawHtml.replace(/\\"/g, '"').replace(/\\\\/g, '\\');

  const totalSolved = extractNonNegativeInt(html, /"total_problems_solved"\s*:\s*(\d+)/);
  const score = extractNonNegativeInt(html, /"score"\s*:\s*(\d+)/);
  const currentStreak = extractNonNegativeInt(html, /"pod_solved_current_streak"\s*:\s*(\d+)/);
  const longestStreak = extractNonNegativeInt(html, /"pod_solved_longest_streak"\s*:\s*(\d+)/);
  const podCorrectSubmissions = extractNonNegativeInt(
    html,
    /"pod_correct_submissions_count"\s*:\s*(\d+)/
  );

  // Require at least one profile-specific metric so challenge/login/error HTML is rejected.
  const hasProfileMetrics =
    totalSolved !== null ||
    currentStreak !== null ||
    longestStreak !== null ||
    podCorrectSubmissions !== null;

  if (!hasProfileMetrics) {
    return { valid: false, metrics: null };
  }

  return {
    valid: true,
    metrics: {
      totalSolved,
      score,
      currentStreak,
      longestStreak,
      podCorrectSubmissions,
    },
  };
};

/**
 * Fetches and validates GeeksforGeeks profile metrics across GFG profile URLs.
 * Never throws or fabricates fallback counts on HTTP 403 / challenge HTML / network failures.
 */
export const fetchGfgProfileMetrics = async (handle, httpGet = axios.get) => {
  if (!handle || typeof handle !== 'string' || !handle.trim()) {
    return { success: false, metrics: null, reason: 'missing_handle' };
  }

  const cleanHandle = encodeURIComponent(handle.trim());
  const urlsToTry = [
    `https://www.geeksforgeeks.org/user/${cleanHandle}/`,
    `https://www.geeksforgeeks.org/profile/${cleanHandle}`,
  ];

  let lastReason = 'fetch_failed';

  for (const url of urlsToTry) {
    try {
      const res = await httpGet(url, {
        headers: DEFAULT_GFG_HEADERS,
        timeout: 8000,
      });

      if (!res || (res.status !== undefined && res.status !== 200)) {
        lastReason = `http_${res?.status ?? 'error'}`;
        continue;
      }

      const parsed = parseGfgProfileHtml(res.data);
      if (parsed.valid) {
        return { success: true, metrics: parsed.metrics, reason: null };
      }

      lastReason = 'missing_profile_metrics';
    } catch (err) {
      const status = err?.response?.status;
      lastReason = status ? `http_${status}` : 'network_error';
    }
  }

  return { success: false, metrics: null, reason: lastReason };
};
