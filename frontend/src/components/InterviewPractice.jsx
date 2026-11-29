import { useState, useEffect, useMemo } from 'react';
import {
  Briefcase,
  CheckSquare,
  Square,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  PlayCircle,
  FileText,
  Search,
  Clock,
  Check,
  Minus,
} from 'lucide-react';
import axios from 'axios';
import {
  APNA_COLLEGE_SHEET_URL,
  interviewSheetMeta,
  interviewTopics,
} from '../data/interviewQuestions';

const BACKEND_URL = import.meta.env.VITE_BACKEND_URL || 'http://localhost:5000/api';

const PLATFORM_STYLES = {
  LC: {
    label: 'LC',
    title: 'Open on LeetCode',
    className: 'text-amber-600 dark:text-amber-400 bg-amber-500/10 hover:bg-amber-500/20 border-amber-500/20',
  },
  GFG: {
    label: 'GFG',
    title: 'Open on GeeksforGeeks',
    className: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/20 border-emerald-500/20',
  },
  HR: {
    label: 'HR',
    title: 'Open on HackerRank',
    className: 'text-green-600 dark:text-green-400 bg-green-500/10 hover:bg-green-500/20 border-green-500/20',
  },
  SPOJ: {
    label: 'SPOJ',
    title: 'Open on SPOJ',
    className: 'text-sky-600 dark:text-sky-400 bg-sky-500/10 hover:bg-sky-500/20 border-sky-500/20',
  },
  HE: {
    label: 'HE',
    title: 'Open on HackerEarth',
    className: 'text-blue-600 dark:text-blue-400 bg-blue-500/10 hover:bg-blue-500/20 border-blue-500/20',
  },
  LINK: {
    label: 'LINK',
    title: 'Open Problem',
    className: 'text-brand-indigo bg-brand-indigo/10 hover:bg-brand-indigo/20 border-brand-indigo/20',
  },
};

export default function InterviewPractice({ currentUser }) {
  const [progress, setProgress] = useState({});
  const [expandedTopics, setExpandedTopics] = useState(() =>
    interviewTopics.length > 0 ? { [interviewTopics[0].id]: true } : {}
  );
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [difficultyFilter, setDifficultyFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    if (!currentUser?._id) return;
    axios
      .get(`${BACKEND_URL}/sheet/${currentUser._id}`)
      .then((res) => {
        const solvedMap = {};
        (res.data || []).forEach((item) => {
          if (
            item.patternId === 'interview-practice' &&
            (item.status || '').toLowerCase() === 'solved'
          ) {
            solvedMap[item.problemId] = true;
          }
        });
        setProgress(solvedMap);
      })
      .catch(console.error);
  }, [currentUser]);

  const persistStatus = async (problemId, solved) => {
    if (!currentUser?._id) return;
    await axios.post(`${BACKEND_URL}/sheet/update`, {
      userId: currentUser._id,
      problemId,
      patternId: 'interview-practice',
      status: solved ? 'solved' : 'unsolved',
    });
  };

  const toggleQuestion = async (qId, e) => {
    if (e) e.stopPropagation();
    if (!currentUser?._id) return;

    const prevSolved = !!progress[qId];
    const nextSolved = !prevSolved;

    setProgress((prev) => ({ ...prev, [qId]: nextSolved }));

    try {
      await persistStatus(qId, nextSolved);
    } catch (err) {
      setProgress((prev) => ({ ...prev, [qId]: prevSolved }));
      console.error(err);
    }
  };

  const toggleTopicCompletion = async (topic, e) => {
    e.stopPropagation();
    if (!currentUser?._id || !topic.questions.length) return;

    const allSolved = topic.questions.every((q) => !!progress[q.id]);
    const targetSolved = !allSolved;

    const previousSnapshot = {};
    const nextUpdates = {};
    topic.questions.forEach((q) => {
      previousSnapshot[q.id] = !!progress[q.id];
      nextUpdates[q.id] = targetSolved;
    });

    setProgress((prev) => ({ ...prev, ...nextUpdates }));

    try {
      await Promise.all(
        topic.questions.map((q) => persistStatus(q.id, targetSolved))
      );
    } catch (err) {
      setProgress((prev) => ({ ...prev, ...previousSnapshot }));
      console.error(err);
    }
  };

  const toggleTopicAccordion = (topicId) => {
    setExpandedTopics((prev) => ({ ...prev, [topicId]: !prev[topicId] }));
  };

  const categories = useMemo(() => {
    const seen = [];
    interviewTopics.forEach((t) => {
      if (!seen.includes(t.category)) seen.push(t.category);
    });
    return ['All', ...seen];
  }, []);

  const statsSummary = useMemo(() => {
    let total = 0;
    let completed = 0;
    const byDifficulty = {
      Easy: { total: 0, completed: 0 },
      Medium: { total: 0, completed: 0 },
      Hard: { total: 0, completed: 0 },
    };

    interviewTopics.forEach((topic) => {
      topic.questions.forEach((q) => {
        total += 1;
        const isDone = !!progress[q.id];
        if (isDone) completed += 1;
        if (byDifficulty[q.difficulty]) {
          byDifficulty[q.difficulty].total += 1;
          if (isDone) byDifficulty[q.difficulty].completed += 1;
        }
      });
    });

    const percentage = total > 0 ? Math.round((completed / total) * 100) : 0;
    return { total, completed, percentage, byDifficulty };
  }, [progress]);

  const filteredTopics = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    return interviewTopics
      .filter((topic) => selectedCategory === 'All' || topic.category === selectedCategory)
      .map((topic) => {
        const topicMatchesQuery = query && topic.topicName.toLowerCase().includes(query);
        const filteredQuestions = topic.questions.filter((q) => {
          if (difficultyFilter !== 'All' && q.difficulty !== difficultyFilter) return false;
          const isDone = !!progress[q.id];
          if (statusFilter === 'Solved' && !isDone) return false;
          if (statusFilter === 'Unsolved' && isDone) return false;
          if (query && !topicMatchesQuery) {
            const titleMatch = q.title.toLowerCase().includes(query);
            const companyMatch = (q.companies || []).some((c) =>
              c.toLowerCase().includes(query)
            );
            if (!titleMatch && !companyMatch) return false;
          }
          return true;
        });

        return { ...topic, filteredQuestions };
      })
      .filter((topic) => topic.filteredQuestions.length > 0);
  }, [selectedCategory, difficultyFilter, statusFilter, searchQuery, progress]);

  const areAllFilteredExpanded =
    filteredTopics.length > 0 &&
    filteredTopics.every((t) => !!expandedTopics[t.id]);

  const handleToggleExpandAll = () => {
    const nextVal = !areAllFilteredExpanded;
    const updated = { ...expandedTopics };
    filteredTopics.forEach((t) => {
      updated[t.id] = nextVal;
    });
    setExpandedTopics(updated);
  };

  const getDifficultyColor = (difficulty) => {
    switch (difficulty) {
      case 'Easy':
        return 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30';
      case 'Medium':
        return 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30';
      case 'Hard':
        return 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30';
      default:
        return 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300';
    }
  };

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Header Section */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100 flex items-center gap-3">
            <Briefcase className="w-8 h-8 text-brand-indigo shrink-0" />
            Interview Practice
          </h1>
          <p className="text-slate-500 dark:text-slate-400 mt-2 max-w-2xl text-sm">
            {interviewSheetMeta.title} — {interviewSheetMeta.totalTopics} structured day-wise topics and{' '}
            {interviewSheetMeta.totalQuestions} curated problems from Apna College&apos;s updated DSA Sheet.
          </p>
        </div>

        <a
          href={APNA_COLLEGE_SHEET_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="shrink-0 inline-flex items-center justify-center gap-2 px-5 py-3 bg-brand-cyan text-slate-950 hover:bg-brand-cyan/90 rounded-xl font-bold text-sm transition shadow-lg shadow-brand-cyan/20"
        >
          Open Official Sheet
          <ExternalLink className="w-4 h-4" />
        </a>
      </div>

      {/* Overall Progress & Difficulty Breakdown */}
      <div className="bg-white dark:bg-[#110e1b] border border-slate-200 dark:border-slate-800/80 p-6 rounded-2xl shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <span className="text-slate-700 dark:text-slate-300 font-semibold text-sm">
              Overall Sheet Progress
            </span>
            <p className="text-xs text-slate-500 mt-0.5">
              Check off questions or entire topics as you complete them
            </p>
          </div>
          <span className="text-brand-indigo font-extrabold text-lg">
            {statsSummary.completed} / {statsSummary.total} ({statsSummary.percentage}%)
          </span>
        </div>

        <div className="w-full h-3 bg-slate-100 dark:bg-slate-800/60 rounded-full overflow-hidden">
          <div
            className="h-full bg-brand-indigo transition-all duration-500 ease-out rounded-full"
            style={{ width: `${statsSummary.percentage}%` }}
          />
        </div>

        <div className="grid grid-cols-3 gap-3 pt-1">
          {(['Easy', 'Medium', 'Hard']).map((diff) => {
            const d = statsSummary.byDifficulty[diff];
            const pct = d.total > 0 ? Math.round((d.completed / d.total) * 100) : 0;
            return (
              <div
                key={diff}
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between gap-2"
              >
                <span className={`text-xs font-bold px-2 py-0.5 rounded-md ${getDifficultyColor(diff)}`}>
                  {diff}
                </span>
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  {d.completed}/{d.total} <span className="text-slate-400 font-medium">({pct}%)</span>
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Filters & Search */}
      <div className="bg-white dark:bg-[#110e1b] border border-slate-200 dark:border-slate-800/80 p-4 rounded-2xl shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row gap-3">
          {/* Search Input */}
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search question, topic, or company (e.g. Google, Kadane, DP)..."
              className="w-full pl-10 pr-4 py-2.5 text-sm rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-brand-indigo"
            />
          </div>

          {/* Difficulty + Status + Expand All */}
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={difficultyFilter}
              onChange={(e) => setDifficultyFilter(e.target.value)}
              aria-label="Filter by difficulty"
              className="px-3 py-2.5 text-xs font-semibold rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 focus:outline-none focus:border-brand-indigo"
            >
              <option value="All">All Difficulties</option>
              <option value="Easy">Easy</option>
              <option value="Medium">Medium</option>
              <option value="Hard">Hard</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by status"
              className="px-3 py-2.5 text-xs font-semibold rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 focus:outline-none focus:border-brand-indigo"
            >
              <option value="All">All Status</option>
              <option value="Unsolved">Unsolved</option>
              <option value="Solved">Solved</option>
            </select>

            <button
              type="button"
              onClick={handleToggleExpandAll}
              className="px-3.5 py-2.5 text-xs font-bold rounded-xl bg-slate-100 dark:bg-slate-800/80 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition"
            >
              {areAllFilteredExpanded ? 'Collapse All' : 'Expand All'}
            </button>
          </div>
        </div>

        {/* Topic Category Pills */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {categories.map((cat) => {
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                  active
                    ? 'bg-brand-indigo text-slate-950 shadow-sm'
                    : 'bg-slate-100 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>
      </div>

      {/* Topics Accordion */}
      <div className="space-y-4">
        {filteredTopics.length === 0 ? (
          <div className="bg-white dark:bg-[#110e1b] border border-slate-200 dark:border-slate-800/80 rounded-2xl p-10 text-center text-sm text-slate-500">
            No questions match your current filters.
          </div>
        ) : (
          filteredTopics.map((topic) => {
            const isExpanded = !!expandedTopics[topic.id] || !!searchQuery.trim();
            const allQuestions = topic.questions;
            const visibleQuestions = topic.filteredQuestions;
            const topicCompletedCount = allQuestions.filter((q) => !!progress[q.id]).length;
            const topicPercentage =
              allQuestions.length > 0
                ? Math.round((topicCompletedCount / allQuestions.length) * 100)
                : 0;
            const isTopicFullySolved =
              allQuestions.length > 0 && topicCompletedCount === allQuestions.length;
            const isTopicPartiallySolved =
              topicCompletedCount > 0 && topicCompletedCount < allQuestions.length;

            return (
              <div
                key={topic.id}
                className="bg-white dark:bg-[#110e1b] border border-slate-200 dark:border-slate-800/80 rounded-2xl overflow-hidden shadow-sm transition-all hover:border-brand-indigo/30"
              >
                {/* Topic Header */}
                <div
                  className="flex items-center justify-between p-5 cursor-pointer gap-4"
                  onClick={() => toggleTopicAccordion(topic.id)}
                >
                  {/* Topic Checkbox */}
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={isTopicFullySolved ? true : isTopicPartiallySolved ? 'mixed' : false}
                    aria-label={`Mark all questions in ${topic.topicName} as ${
                      isTopicFullySolved ? 'unsolved' : 'solved'
                    }`}
                    onClick={(e) => toggleTopicCompletion(topic, e)}
                    title={
                      isTopicFullySolved
                        ? 'Mark topic unsolved'
                        : 'Mark all questions in topic solved'
                    }
                    className={`w-6 h-6 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                      isTopicFullySolved
                        ? 'bg-brand-indigo border-brand-indigo text-slate-950'
                        : isTopicPartiallySolved
                          ? 'bg-brand-indigo/20 border-brand-indigo text-brand-indigo'
                          : 'border-slate-300 dark:border-slate-600 text-transparent hover:border-brand-indigo/60'
                    }`}
                  >
                    {isTopicFullySolved ? (
                      <Check className="w-4 h-4 stroke-[3]" />
                    ) : isTopicPartiallySolved ? (
                      <Minus className="w-4 h-4 stroke-[3]" />
                    ) : null}
                  </button>

                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-bold text-base md:text-lg text-slate-900 dark:text-slate-100">
                        {topic.topicName}
                      </h3>
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400">
                        {topic.category}
                      </span>
                    </div>
                    <div className="mt-2 flex items-center gap-4">
                      <div className="w-full max-w-[220px] h-1.5 bg-slate-100 dark:bg-slate-800/60 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-brand-indigo transition-all duration-300"
                          style={{ width: `${topicPercentage}%` }}
                        />
                      </div>
                      <span className="text-xs font-semibold text-slate-500">
                        {topicCompletedCount}/{allQuestions.length} solved
                      </span>
                    </div>
                  </div>

                  <div className="shrink-0 p-2 bg-slate-100 dark:bg-slate-800/50 rounded-xl text-slate-400">
                    {isExpanded ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
                  </div>
                </div>

                {/* Questions List */}
                {isExpanded && (
                  <div className="border-t border-slate-200 dark:border-slate-800/80 divide-y divide-slate-100 dark:divide-slate-800/50 bg-slate-50/50 dark:bg-[#110e1b]/50">
                    {visibleQuestions.map((q, qIdx) => {
                      const isCompleted = !!progress[q.id];
                      const platformCfg = q.platform
                        ? PLATFORM_STYLES[q.platform] || PLATFORM_STYLES.LINK
                        : null;
                      const visibleCompanies = (q.companies || []).slice(0, 3);
                      const remainingCompanies = (q.companies || []).length - visibleCompanies.length;

                      return (
                        <div
                          key={q.id}
                          onClick={(e) => toggleQuestion(q.id, e)}
                          className={`flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4 p-4 hover:bg-slate-100/70 dark:hover:bg-slate-800/30 cursor-pointer transition-colors ${
                            isCompleted ? 'bg-brand-indigo/5 dark:bg-brand-indigo/5' : ''
                          }`}
                        >
                          <div className="flex items-start sm:items-center gap-3 flex-1 min-w-0">
                            <button
                              type="button"
                              role="checkbox"
                              aria-checked={isCompleted}
                              aria-label={`Mark ${q.title} as ${isCompleted ? 'unsolved' : 'solved'}`}
                              onClick={(e) => toggleQuestion(q.id, e)}
                              className="shrink-0 mt-0.5 sm:mt-0 focus:outline-none"
                            >
                              {isCompleted ? (
                                <CheckSquare className="w-6 h-6 text-brand-indigo" />
                              ) : (
                                <Square className="w-6 h-6 text-slate-300 dark:text-slate-600 hover:text-brand-indigo/70 transition-colors" />
                              )}
                            </button>

                            <div className="flex-1 min-w-0 space-y-1.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`text-sm font-semibold transition-colors ${
                                    isCompleted
                                      ? 'text-brand-indigo line-through opacity-75'
                                      : 'text-slate-800 dark:text-slate-100'
                                  }`}
                                >
                                  {qIdx + 1}. {q.title}
                                </span>

                                {q.avgTime && (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                    <Clock className="w-3 h-3" />
                                    {q.avgTime}
                                  </span>
                                )}
                              </div>

                              {visibleCompanies.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {visibleCompanies.map((company) => (
                                    <span
                                      key={company}
                                      className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300"
                                    >
                                      {company}
                                    </span>
                                  ))}
                                  {remainingCompanies > 0 && (
                                    <span
                                      title={q.companies.slice(3).join(', ')}
                                      className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-200/50 dark:bg-slate-800/50 text-slate-500 dark:text-slate-400"
                                    >
                                      +{remainingCompanies}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Resource Links & Difficulty */}
                          <div className="flex items-center justify-between sm:justify-end gap-2 pl-9 sm:pl-0 shrink-0">
                            <div className="flex items-center gap-1.5">
                              {q.problemLink && platformCfg && (
                                <a
                                  href={q.problemLink}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className={`border transition-colors inline-flex items-center gap-1 text-[11px] font-bold px-2 py-1 rounded-md ${platformCfg.className}`}
                                  title={platformCfg.title}
                                >
                                  {platformCfg.label}
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              )}

                              {q.solutionLink && (
                                <a
                                  href={q.solutionLink}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className="text-rose-600 dark:text-rose-400 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/20 transition-colors inline-flex items-center gap-1 text-[11px] font-bold px-2 py-1 rounded-md"
                                  title="Watch Video Solution"
                                >
                                  <PlayCircle className="w-3.5 h-3.5" />
                                  Video
                                </a>
                              )}

                              {q.articleLink && (
                                <a
                                  href={q.articleLink}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className="text-brand-indigo bg-brand-indigo/10 hover:bg-brand-indigo/20 border border-brand-indigo/20 transition-colors inline-flex items-center gap-1 text-[11px] font-bold px-2 py-1 rounded-md"
                                  title="Read Article / Notes"
                                >
                                  <FileText className="w-3.5 h-3.5" />
                                  Article
                                </a>
                              )}
                            </div>

                            <span
                              className={`px-2.5 py-1 text-[10px] font-bold rounded-md uppercase tracking-wider ${getDifficultyColor(
                                q.difficulty
                              )}`}
                            >
                              {q.difficulty}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
