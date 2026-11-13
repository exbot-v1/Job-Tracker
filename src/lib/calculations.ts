import {
  Contract,
  Video,
  ContractProgress,
  MilestoneInfo,
  MonthlyStat,
  AnalyticsData,
  PaymentRecord,
  CycleVideoContribution,
  EditingCycle,
  EditingCyclesSummary,
} from '../types';

/**
 * Format currency amount with Bangladeshi Taka sign ৳
 */
export function formatCurrency(amount: number): string {
  return `৳${Math.round(amount).toLocaleString('en-US')}`;
}

/**
 * Parse string duration ("00:24:32", "24:32", "1:30:00") into exact integer seconds
 */
export function parseDurationToSeconds(input: string): { seconds: number; error?: string } {
  const trimmed = input.trim();
  if (!trimmed) {
    return { seconds: 0, error: 'Duration is required' };
  }

  // Support direct seconds number if provided
  if (/^\d+$/.test(trimmed)) {
    const s = parseInt(trimmed, 10);
    if (s <= 0) return { seconds: 0, error: 'Duration must be greater than 0' };
    return { seconds: s };
  }

  // Regex matching HH:MM:SS or MM:SS
  const parts = trimmed.split(':');
  if (parts.length === 2) {
    // MM:SS
    const m = parseInt(parts[0], 10);
    const s = parseInt(parts[1], 10);
    if (isNaN(m) || isNaN(s) || m < 0 || s < 0 || s >= 60) {
      return { seconds: 0, error: 'Invalid format. Use MM:SS (e.g. 24:30) or HH:MM:SS' };
    }
    const total = m * 60 + s;
    if (total <= 0) return { seconds: 0, error: 'Duration must be greater than 0' };
    return { seconds: total };
  } else if (parts.length === 3) {
    // HH:MM:SS
    const h = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10);
    const s = parseInt(parts[2], 10);
    if (isNaN(h) || isNaN(m) || isNaN(s) || h < 0 || m < 0 || m >= 60 || s < 0 || s >= 60) {
      return { seconds: 0, error: 'Invalid format. Use HH:MM:SS (e.g. 00:24:30)' };
    }
    const total = h * 3600 + m * 60 + s;
    if (total <= 0) return { seconds: 0, error: 'Duration must be greater than 0' };
    return { seconds: total };
  }

  return { seconds: 0, error: 'Invalid format. Please enter as HH:MM:SS or MM:SS (e.g. 00:24:30)' };
}

/**
 * Format total seconds into standard digital display MM:SS (e.g. "27:04", "62:56", "90:00", "540:00")
 * Strictly adheres to rule: All user-facing runtime values must use MM:SS format.
 */
export function formatSecondsDigital(totalSeconds: number, _forceHours = false): string {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(safeSeconds / 60);
  const seconds = safeSeconds % 60;

  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${pad(minutes)}:${pad(seconds)}`;
}

/**
 * Format total seconds into human-readable duration (e.g. "18m 42s" or "90m 00s")
 */
export function formatSecondsHuman(totalSeconds: number, _preferMinutes = true): string {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds));
  const totalMins = Math.floor(safeSeconds / 60);
  const seconds = safeSeconds % 60;
  return `${totalMins}m ${seconds}s`;
}

/**
 * Format minutes into display with 1 decimal or integer (e.g. 74.4 min or 90 min)
 */
export function formatMinutesDisplay(minutes: number): string {
  const rounded = Math.round(minutes * 10) / 10;
  return rounded % 1 === 0 ? `${rounded} min` : `${rounded.toFixed(1)} min`;
}

/**
 * Core Contract Progress calculation
 */
export function calculateContractProgress(
  videos: Video[],
  contract: Contract,
  payments: PaymentRecord[] = []
): ContractProgress {
  const totalCompletedSeconds = videos.reduce((sum, v) => sum + (v.duration_seconds || 0), 0);
  const totalCompletedMinutes = totalCompletedSeconds / 60;

  const milestoneMinutes = contract.milestone_minutes || contract.milestone_runtime_minutes || 90;
  const milestoneSeconds = milestoneMinutes * 60;
  const milestonePayment = (contract.milestone_payment === 25000 || !contract.milestone_payment) ? 12500 : (contract.milestone_payment || 12500);

  const totalContractVal = (contract.total_contract_value === 75000 || !contract.total_contract_value)
    ? 150000
    : (contract.total_contract_value || 150000);

  const derivedCycles = Math.max(1, Math.round(totalContractVal / milestonePayment));
  const rawReqMin = contract.total_required_minutes || contract.total_runtime_minutes;
  const totalRequiredMinutes = (rawReqMin === 540 || !rawReqMin)
    ? derivedCycles * milestoneMinutes
    : rawReqMin;
  const totalRequiredSeconds = totalRequiredMinutes * 60;
  const totalMilestonesCount = Math.max(1, Math.round(totalRequiredMinutes / milestoneMinutes));

  const completedMilestonesCount = Math.floor(totalCompletedSeconds / milestoneSeconds);

  let earnedAmount = 0;
  for (let m = 1; m <= completedMilestonesCount; m++) {
    const p = payments.find((rec) => rec.milestone_number === m);
    earnedAmount += Number(p?.amount ?? p?.earned_amount) || contract.milestone_payment;
  }

  let totalContractValue = 0;
  for (let m = 1; m <= totalMilestonesCount; m++) {
    const p = payments.find((rec) => rec.milestone_number === m);
    totalContractValue += Number(p?.amount ?? p?.earned_amount) || contract.milestone_payment;
  }

  const isContractCompleted = totalCompletedSeconds >= totalRequiredSeconds;
  const contractProgressPercentage = Math.min(100, (totalCompletedSeconds / totalRequiredSeconds) * 100);

  const secondsRemaining = Math.max(0, totalRequiredSeconds - totalCompletedSeconds);
  const minutesRemaining = secondsRemaining / 60;
  const moneyRemaining = Math.max(0, totalContractValue - earnedAmount);

  // Current milestone calculations
  let currentMilestoneNumber = completedMilestonesCount + 1;
  let secondsIntoCurrentMilestone = 0;
  let secondsUntilNextMilestone = milestoneSeconds;

  if (isContractCompleted) {
    currentMilestoneNumber = totalMilestonesCount;
    secondsIntoCurrentMilestone = milestoneSeconds;
    secondsUntilNextMilestone = 0;
  } else {
    secondsIntoCurrentMilestone = totalCompletedSeconds % milestoneSeconds;
    secondsUntilNextMilestone = milestoneSeconds - secondsIntoCurrentMilestone;
  }

  const minutesIntoCurrentMilestone = secondsIntoCurrentMilestone / 60;
  const minutesUntilNextMilestone = secondsUntilNextMilestone / 60;
  const currentMilestoneProgressPercentage = isContractCompleted
    ? 100
    : (secondsIntoCurrentMilestone / milestoneSeconds) * 100;

  // Post contract work
  const postContractSeconds = Math.max(0, totalCompletedSeconds - totalRequiredSeconds);
  const postContractMinutes = postContractSeconds / 60;

  return {
    totalCompletedSeconds,
    totalCompletedMinutes,
    totalCompletedFormatted: formatSecondsDigital(totalCompletedSeconds, true),
    completedMilestonesCount,
    totalMilestonesCount,
    earnedAmount,
    contractProgressPercentage,
    isContractCompleted,
    secondsRemaining,
    minutesRemaining,
    moneyRemaining,
    currentMilestoneNumber,
    secondsIntoCurrentMilestone,
    minutesIntoCurrentMilestone,
    secondsUntilNextMilestone,
    minutesUntilNextMilestone,
    currentMilestoneProgressPercentage,
    postContractSeconds,
    postContractMinutes,
  };
}

/**
 * Calculate milestones 1 to N with their exact status and attached payment records
 */
export function calculateMilestones(
  videos: Video[],
  contract: Contract,
  payments: PaymentRecord[] = []
): MilestoneInfo[] {
  const totalCompletedSeconds = videos.reduce((sum, v) => sum + (v.duration_seconds || 0), 0);
  const milestoneMinutes = contract.milestone_minutes || 90;
  const milestoneSeconds = milestoneMinutes * 60;
  const milestonePayment = (contract.milestone_payment === 25000 || !contract.milestone_payment) ? 12500 : (contract.milestone_payment || 12500);

  const totalContractVal = (contract.total_contract_value === 75000 || !contract.total_contract_value)
    ? 150000
    : (contract.total_contract_value || 150000);

  const derivedCycles = Math.max(1, Math.round(totalContractVal / milestonePayment));
  const rawReqMin = contract.total_required_minutes || contract.total_runtime_minutes;
  const totalRequiredMinutes = (rawReqMin === 540 || !rawReqMin)
    ? derivedCycles * milestoneMinutes
    : rawReqMin;
  const totalMilestonesCount = Math.max(1, Math.round(totalRequiredMinutes / milestoneMinutes));

  const completedMilestonesCount = Math.floor(totalCompletedSeconds / milestoneSeconds);

  const milestones: MilestoneInfo[] = [];

  for (let i = 1; i <= totalMilestonesCount; i++) {
    const thresholdMinutes = i * milestoneMinutes;
    const thresholdSeconds = thresholdMinutes * 60;
    const paymentRecord = payments.find((p) => p.milestone_number === i);
    const cyclePayment = milestonePayment;
    const cumulativePayment = i * cyclePayment;
    const isEarned = totalCompletedSeconds >= thresholdSeconds;

    let status: 'completed' | 'current' | 'upcoming' = 'upcoming';
    if (isEarned) {
      status = 'completed';
    } else if (i === completedMilestonesCount + 1) {
      status = 'current';
    }

    // How many seconds of this specific 90-minute block have been completed
    const startOfMilestoneSeconds = (i - 1) * milestoneSeconds;
    const completedSecondsInMilestone = Math.max(
      0,
      Math.min(milestoneSeconds, totalCompletedSeconds - startOfMilestoneSeconds)
    );

    const progressPercentage = Math.min(100, (completedSecondsInMilestone / milestoneSeconds) * 100);
    const remainingSeconds = Math.max(0, thresholdSeconds - totalCompletedSeconds);

    milestones.push({
      milestoneNumber: i,
      thresholdMinutes,
      thresholdSeconds,
      milestonePayment: cyclePayment,
      cumulativePayment,
      status,
      progressPercentage,
      completedSeconds: completedSecondsInMilestone,
      remainingSeconds,
      completedMinutes: completedSecondsInMilestone / 60,
      remainingMinutes: remainingSeconds / 60,
      isEarned,
      paymentRecord,
    });
  }

  return milestones;
}

/**
 * Calculate monthly statistics and carry-forward breakdown
 */
export function calculateMonthlyStats(videos: Video[], contract: Contract): MonthlyStat[] {
  if (videos.length === 0) return [];

  // Sort videos by completion_date ascending
  const sortedVideos = [...videos].sort((a, b) => a.completion_date.localeCompare(b.completion_date));

  // Map to hold months in chronological order
  const monthMap = new Map<
    string,
    {
      year: number;
      monthIndex: number;
      videos: Video[];
    }
  >();

  sortedVideos.forEach((v) => {
    const date = new Date(v.completion_date);
    const year = date.getFullYear();
    const monthIndex = date.getMonth();
    const key = `${year}-${String(monthIndex + 1).padStart(2, '0')}`;

    if (!monthMap.has(key)) {
      monthMap.set(key, { year, monthIndex, videos: [] });
    }
    monthMap.get(key)!.videos.push(v);
  });

  const milestoneSeconds = contract.milestone_minutes * 60;
  let cumulativeSeconds = 0;
  let previousMilestonesCount = 0;

  const result: MonthlyStat[] = [];
  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  monthMap.forEach((data, monthKey) => {
    const monthSeconds = data.videos.reduce((sum, v) => sum + (v.duration_seconds || 0), 0);
    const monthMinutes = monthSeconds / 60;

    const previousCumulativeSeconds = cumulativeSeconds;
    cumulativeSeconds += monthSeconds;

    const currentMilestonesCount = Math.floor(cumulativeSeconds / milestoneSeconds);
    const milestonesCompletedInMonth: number[] = [];

    for (let m = previousMilestonesCount + 1; m <= currentMilestonesCount; m++) {
      milestonesCompletedInMonth.push(m);
    }
    previousMilestonesCount = currentMilestonesCount;

    const carryOverSeconds = cumulativeSeconds % milestoneSeconds;
    const carryOverMinutesToNextMonth = carryOverSeconds / 60;

    const percentageOfReference = (monthMinutes / contract.monthly_reference_minutes) * 100;
    const averageVideoDurationSeconds = data.videos.length > 0 ? monthSeconds / data.videos.length : 0;

    result.push({
      monthKey,
      monthLabel: `${monthNames[data.monthIndex]} ${data.year}`,
      year: data.year,
      monthIndex: data.monthIndex,
      videoCount: data.videos.length,
      totalSeconds: monthSeconds,
      totalMinutes: monthMinutes,
      percentageOfReference,
      averageVideoDurationSeconds,
      milestonesCompletedInMonth,
      carryOverMinutesToNextMonth,
      cumulativeContractMinutesAtMonthEnd: cumulativeSeconds / 60,
    });
  });

  return result;
}

/**
 * Calculate comprehensive analytics
 */
export function calculateAnalytics(videos: Video[], contract: Contract): AnalyticsData {
  const totalVideos = videos.length;
  const totalCompletedSeconds = videos.reduce((sum, v) => sum + (v.duration_seconds || 0), 0);
  const totalMinutes = totalCompletedSeconds / 60;

  const monthlyStats = calculateMonthlyStats(videos, contract);
  const activeMonthsCount = monthlyStats.length;

  const averageMonthlyMinutes = activeMonthsCount > 0 ? totalMinutes / activeMonthsCount : 0;
  const averageVideoDurationSeconds = totalVideos > 0 ? totalCompletedSeconds / totalVideos : 0;

  let longestVideo: Video | null = null;
  let shortestVideo: Video | null = null;

  if (videos.length > 0) {
    longestVideo = videos.reduce((prev, curr) =>
      curr.duration_seconds > prev.duration_seconds ? curr : prev
    );
    shortestVideo = videos.reduce((prev, curr) =>
      curr.duration_seconds < prev.duration_seconds ? curr : prev
    );
  }

  let highestProductionMonth: MonthlyStat | null = null;
  if (monthlyStats.length > 0) {
    highestProductionMonth = monthlyStats.reduce((prev, curr) =>
      curr.totalMinutes > prev.totalMinutes ? curr : prev
    );
  }

  // Estimated months remaining based on average production pace
  const totalReqMin = (contract.total_required_minutes === 540 || !contract.total_required_minutes)
    ? 1080
    : contract.total_required_minutes;
  const minutesRemaining = Math.max(0, totalReqMin - totalMinutes);
  let estimatedMonthsRemaining: number | null = null;
  let estimatedMonthsRemainingFormatted = 'Not enough data';

  if (minutesRemaining === 0) {
    estimatedMonthsRemainingFormatted = '0 (Contract Completed)';
  } else if (activeMonthsCount >= 1 && averageMonthlyMinutes > 5) {
    estimatedMonthsRemaining = minutesRemaining / averageMonthlyMinutes;
    estimatedMonthsRemainingFormatted = `~${estimatedMonthsRemaining.toFixed(1)} months`;
  }

  const hours = Math.floor(totalCompletedSeconds / 3600);
  const mins = Math.floor((totalCompletedSeconds % 3600) / 60);
  const totalHoursFormatted = `${hours}h ${mins}m`;

  return {
    totalVideos,
    totalMinutes,
    totalHoursFormatted,
    averageMonthlyMinutes,
    averageVideoDurationSeconds,
    averageVideoDurationFormatted: formatSecondsHuman(averageVideoDurationSeconds),
    longestVideo,
    shortestVideo,
    highestProductionMonth,
    activeMonthsCount,
    estimatedMonthsRemaining,
    estimatedMonthsRemainingFormatted,
    monthlyStats,
  };
}

/**
 * Smart Productivity Pace Indicator for the current month
 */
export function calculateMonthlyPace(
  currentMonthMinutes: number,
  referenceTargetMinutes: number,
  currentDate = new Date()
): {
  status: 'ahead' | 'on_track' | 'behind';
  badgeColor: string;
  message: string;
  percentageOfTarget: number;
} {
  const percentageOfTarget = (currentMonthMinutes / referenceTargetMinutes) * 100;

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();
  const dayOfMonth = currentDate.getDate();
  const totalDaysInMonth = new Date(year, month + 1, 0).getDate();

  const expectedProgressFraction = dayOfMonth / totalDaysInMonth;
  const expectedMinutesByToday = expectedProgressFraction * referenceTargetMinutes;

  if (currentMonthMinutes >= referenceTargetMinutes) {
    return {
      status: 'ahead',
      badgeColor: 'emerald',
      message: `Completed 100%+ of monthly reference target (${formatMinutesDisplay(currentMonthMinutes)} / ${referenceTargetMinutes}m)`,
      percentageOfTarget,
    };
  }

  const diff = currentMonthMinutes - expectedMinutesByToday;

  if (diff >= 5) {
    return {
      status: 'ahead',
      badgeColor: 'emerald',
      message: `Ahead of monthly reference pace (+${Math.round(diff)} min)`,
      percentageOfTarget,
    };
  } else if (diff >= -10) {
    return {
      status: 'on_track',
      badgeColor: 'sky',
      message: `On track for your ${referenceTargetMinutes}-minute monthly reference target`,
      percentageOfTarget,
    };
  } else {
    return {
      status: 'behind',
      badgeColor: 'amber',
      message: `Behind reference pace (${Math.round(Math.abs(diff))} min below expected date pace)`,
      percentageOfTarget,
    };
  }
}

/**
 * Pure 90-Minute Video Editing Cycle Calculation Engine
 * 
 * Invariants strictly enforced:
 * 1. Videos are processed chronologically (completed_at -> created_at -> id).
 * 2. Videos crossing milestone boundaries are logically split into contributions without modifying the original video record.
 * 3. Sum of all cycle contribution seconds equals the total completed seconds (capped at 1080 min contract limit).
 * 4. Never lose seconds, never double count seconds.
 * 5. Exactly 12 payable contract cycles (1080 min / ৳150,000 total).
 */
export function calculateEditingCycles(
  videos: Video[],
  contract: Contract,
  payments: PaymentRecord[] = []
): EditingCyclesSummary {
  const milestoneMinutes = contract.milestone_minutes || contract.milestone_runtime_minutes || 90;
  const milestoneSeconds = milestoneMinutes * 60;
  const milestonePayment = (contract.milestone_payment === 25000 || !contract.milestone_payment) ? 12500 : (contract.milestone_payment || contract.milestone_amount || 12500);

  const totalContractValue = (contract.total_contract_value === 75000 || !contract.total_contract_value)
    ? 150000
    : (contract.total_contract_value || contract.total_contract_amount || 150000);

  const derivedCycles = Math.max(1, Math.round(totalContractValue / milestonePayment));
  const rawReqMinutes = contract.total_required_minutes || contract.total_runtime_minutes;
  const totalRequiredMinutes = (rawReqMinutes === 540 || !rawReqMinutes)
    ? derivedCycles * milestoneMinutes
    : rawReqMinutes;
  const totalRequiredSeconds = totalRequiredMinutes * 60;
  const totalCyclesCount = Math.max(1, Math.round(totalRequiredMinutes / milestoneMinutes));

  // Sort completed videos strictly chronologically
  const sortedVideos = [...videos].sort((a, b) => {
    const dateA = a.completion_date || a.completed_at || '';
    const dateB = b.completion_date || b.completed_at || '';
    const dateCmp = dateA.localeCompare(dateB);
    if (dateCmp !== 0) return dateCmp;

    const createdA = a.created_at || '';
    const createdB = b.created_at || '';
    const createdCmp = createdA.localeCompare(createdB);
    if (createdCmp !== 0) return createdCmp;

    return a.id.localeCompare(b.id);
  });

  // Pre-populate all contract cycles (1 to totalCyclesCount, e.g. 1 to 6)
  const cycles: EditingCycle[] = [];
  for (let i = 1; i <= totalCyclesCount; i++) {
    const paymentRecord = payments.find((p) => p.milestone_number === i);
    const isPaid = paymentRecord?.payment_status === 'paid' || paymentRecord?.paid === true;
    const cyclePaymentAmount = milestonePayment;

    cycles.push({
      cycleNumber: i,
      targetMinutes: milestoneMinutes,
      targetSeconds: milestoneSeconds,
      startingCarryoverSeconds: 0,
      startingCarryoverFormatted: '00:00',
      newVideoRuntimeSeconds: 0,
      newVideoRuntimeFormatted: '00:00',
      carryoverToNextCycleSeconds: 0,
      carryoverToNextCycleFormatted: '00:00',
      completedSeconds: 0,
      completedMinutes: 0,
      completedFormatted: '00:00',
      remainingSeconds: milestoneSeconds,
      remainingMinutes: milestoneMinutes,
      remainingFormatted: formatSecondsDigital(milestoneSeconds, true),
      progressPercentage: 0,
      status: 'upcoming',
      isEarned: false,
      isPaid,
      paymentAmount: cyclePaymentAmount,
      actualAmountReceived: paymentRecord?.actual_amount_received
        ? (paymentRecord.actual_amount_received === 25000 ? 12500 : paymentRecord.actual_amount_received)
        : (isPaid ? cyclePaymentAmount : null),
      paymentDate: paymentRecord?.payment_date ?? null,
      paymentRecord,
      contributions: [],
      completedAtDate: null,
      startDate: null,
      startDateFormatted: 'Not started',
      completedAtDateFormatted: 'Locked',
      durationDays: null,
      durationLabel: 'Locked',
    });
  }

  let currentCycleIdx = 0;

  for (const video of sortedVideos) {
    let videoRemainingSeconds = Math.max(0, video.duration_seconds || 0);
    if (videoRemainingSeconds <= 0) continue;

    const originalDurationSeconds = video.duration_seconds;
    const completionDate = video.completion_date || video.completed_at || '';
    let countedInPreviousCyclesSeconds = 0;
    let isFirstAllocationForVideo = true;

    while (videoRemainingSeconds > 0 && currentCycleIdx < totalCyclesCount) {
      const cycle = cycles[currentCycleIdx];
      const cycleNeededSeconds = milestoneSeconds - cycle.completedSeconds;

      if (cycleNeededSeconds <= 0) {
        currentCycleIdx++;
        continue;
      }

      const isFromPreviousCycle = !isFirstAllocationForVideo;

      if (videoRemainingSeconds <= cycleNeededSeconds) {
        // The remaining duration fits entirely within this cycle
        const allocatedSeconds = videoRemainingSeconds;

        if (!isFromPreviousCycle) {
          cycle.newVideoRuntimeSeconds += originalDurationSeconds;
        }

        const isPartial = allocatedSeconds < originalDurationSeconds;
        const partialPercentage = originalDurationSeconds > 0
          ? Math.round((allocatedSeconds / originalDurationSeconds) * 1000) / 10
          : 100;

        cycle.contributions.push({
          videoId: video.id,
          videoTitle: video.title,
          originalDurationSeconds,
          originalDurationFormatted: formatSecondsDigital(originalDurationSeconds, true),
          contributionSeconds: allocatedSeconds,
          contributionMinutes: allocatedSeconds / 60,
          contributionFormatted: formatSecondsDigital(allocatedSeconds, true),
          completionDate,
          completedAt: video.completed_at || video.completion_date,
          youtubeUrl: video.youtube_url,
          notes: video.notes,
          isPartialContribution: isPartial,
          partialPercentage,
          isFromPreviousCycle,
          countedInPreviousCyclesSeconds,
          countedInPreviousCyclesFormatted: formatSecondsDigital(countedInPreviousCyclesSeconds, true),
          carryoverToNextCycleSeconds: 0,
          carryoverToNextCycleFormatted: '00:00',
          extraSecondsToNextPeriod: 0,
          extraFormattedToNextPeriod: '00:00',
        });

        cycle.completedSeconds += allocatedSeconds;
        videoRemainingSeconds = 0;

        if (cycle.completedSeconds >= milestoneSeconds) {
          cycle.completedAtDate = completionDate;
          currentCycleIdx++;
        }
      } else {
        // Video exceeds the remaining capacity of this cycle and crosses boundary
        const allocatedSeconds = cycleNeededSeconds;
        const carryoverToNext = videoRemainingSeconds - allocatedSeconds;

        if (!isFromPreviousCycle) {
          cycle.newVideoRuntimeSeconds += originalDurationSeconds;
        }

        cycle.carryoverToNextCycleSeconds += carryoverToNext;

        const isPartial = true;
        const partialPercentage = originalDurationSeconds > 0
          ? Math.round((allocatedSeconds / originalDurationSeconds) * 1000) / 10
          : 100;

        cycle.contributions.push({
          videoId: video.id,
          videoTitle: video.title,
          originalDurationSeconds,
          originalDurationFormatted: formatSecondsDigital(originalDurationSeconds, true),
          contributionSeconds: allocatedSeconds,
          contributionMinutes: allocatedSeconds / 60,
          contributionFormatted: formatSecondsDigital(allocatedSeconds, true),
          completionDate,
          completedAt: video.completed_at || video.completion_date,
          youtubeUrl: video.youtube_url,
          notes: video.notes,
          isPartialContribution: isPartial,
          partialPercentage,
          isFromPreviousCycle,
          countedInPreviousCyclesSeconds,
          countedInPreviousCyclesFormatted: formatSecondsDigital(countedInPreviousCyclesSeconds, true),
          carryoverToNextCycleSeconds: carryoverToNext,
          carryoverToNextCycleFormatted: formatSecondsDigital(carryoverToNext, true),
          extraSecondsToNextPeriod: carryoverToNext,
          extraFormattedToNextPeriod: formatSecondsDigital(carryoverToNext, true),
        });

        cycle.completedSeconds += allocatedSeconds;
        cycle.completedAtDate = completionDate;

        countedInPreviousCyclesSeconds += allocatedSeconds;
        videoRemainingSeconds -= allocatedSeconds;
        isFirstAllocationForVideo = false;
        currentCycleIdx++;
      }
    }
  }

  // Update calculated metrics per cycle, linking startingCarryover and formatting
  let completedCyclesCount = 0;
  let totalCompletedSecondsAcrossContract = 0;

  for (let i = 0; i < cycles.length; i++) {
    const cycle = cycles[i];

    // Starting carryover is the exact overflow from the immediately preceding cycle
    if (i > 0) {
      cycle.startingCarryoverSeconds = cycles[i - 1].carryoverToNextCycleSeconds;
    } else {
      cycle.startingCarryoverSeconds = 0;
    }
    cycle.startingCarryoverFormatted = formatSecondsDigital(cycle.startingCarryoverSeconds, true);
    cycle.newVideoRuntimeFormatted = formatSecondsDigital(cycle.newVideoRuntimeSeconds, true);
    cycle.carryoverToNextCycleFormatted = formatSecondsDigital(cycle.carryoverToNextCycleSeconds, true);

    totalCompletedSecondsAcrossContract += cycle.completedSeconds;
    cycle.completedMinutes = cycle.completedSeconds / 60;
    cycle.completedFormatted = formatSecondsDigital(cycle.completedSeconds, true);
    cycle.remainingSeconds = Math.max(0, cycle.targetSeconds - cycle.completedSeconds);
    cycle.remainingMinutes = cycle.remainingSeconds / 60;
    cycle.remainingFormatted = formatSecondsDigital(cycle.remainingSeconds, true);
    cycle.progressPercentage = Math.min(100, (cycle.completedSeconds / cycle.targetSeconds) * 100);

    // Start date for this cycle: first video that contributed
    let startDate: string | null = null;
    let startDateFormatted = 'Not started';
    if (cycle.contributions.length > 0) {
      startDate = cycle.contributions[0].completionDate || cycle.contributions[0].completedAt || null;
      if (startDate) {
        try {
          const d = new Date(startDate);
          if (!isNaN(d.getTime())) {
            startDateFormatted = d.toLocaleDateString('en-US', {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            });
          } else {
            startDateFormatted = startDate;
          }
        } catch {
          startDateFormatted = startDate;
        }
      }
    }

    let completedAtDateFormatted = 'In Progress';
    let durationDays: number | null = null;
    let durationLabel = '';

    if (cycle.completedSeconds >= cycle.targetSeconds) {
      cycle.status = 'completed';
      // 90-minute cycle completed = IMMEDIATELY CONSIDERED PAID!
      cycle.isEarned = true;
      cycle.isPaid = true;
      cycle.actualAmountReceived = cycle.paymentAmount;
      completedCyclesCount++;

      const compDate = cycle.completedAtDate || (cycle.contributions.length > 0 ? cycle.contributions[cycle.contributions.length - 1].completionDate : null);
      cycle.completedAtDate = compDate;
      if (compDate) {
        try {
          const d = new Date(compDate);
          if (!isNaN(d.getTime())) {
            completedAtDateFormatted = d.toLocaleDateString('en-US', {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            });
          } else {
            completedAtDateFormatted = compDate;
          }
        } catch {
          completedAtDateFormatted = compDate;
        }
      }

      if (startDate && compDate) {
        const startMs = new Date(startDate.includes('T') ? startDate : `${startDate}T00:00:00Z`).getTime();
        const endMs = new Date(compDate.includes('T') ? compDate : `${compDate}T00:00:00Z`).getTime();
        const diffDays = Math.round((endMs - startMs) / (1000 * 60 * 60 * 24));
        durationDays = Math.max(1, Math.abs(diffDays) === 0 ? 1 : Math.abs(diffDays));
        durationLabel = `${durationDays} day${durationDays === 1 ? '' : 's'}`;
      } else {
        durationDays = 1;
        durationLabel = '1 day';
      }
    } else if (cycle.completedSeconds > 0) {
      cycle.status = 'in_progress';
      cycle.isEarned = false;
      cycle.isPaid = false;
      completedAtDateFormatted = 'In Progress';

      if (startDate) {
        const startMs = new Date(startDate.includes('T') ? startDate : `${startDate}T00:00:00Z`).getTime();
        const nowMs = new Date().getTime();
        const diffDays = Math.max(1, Math.round((nowMs - startMs) / (1000 * 60 * 60 * 24)));
        durationDays = diffDays;
        durationLabel = `In Progress — ${diffDays} day${diffDays === 1 ? '' : 's'} elapsed`;
      } else {
        durationLabel = 'In Progress';
      }
    } else {
      cycle.status = 'upcoming';
      cycle.isEarned = false;
      cycle.isPaid = false;
      completedAtDateFormatted = 'Locked';
      durationLabel = 'Locked';
    }

    cycle.startDate = startDate;
    cycle.startDateFormatted = startDateFormatted;
    cycle.completedAtDateFormatted = completedAtDateFormatted;
    cycle.durationDays = durationDays;
    cycle.durationLabel = durationLabel;
  }

  const allCompletedCycles = cycles.filter((c) => c.status === 'completed');
  const latestCompletedCycle = allCompletedCycles.length > 0
    ? allCompletedCycles[allCompletedCycles.length - 1]
    : null;

  // Active in-progress cycle (or the next upcoming cycle to be started, if not all 6 are completed)
  let currentInProgressCycle: EditingCycle | null = null;
  if (completedCyclesCount < totalCyclesCount) {
    currentInProgressCycle = cycles[completedCyclesCount];
  }

  const upcomingCycles = cycles.filter((c) => c.status === 'upcoming');

  // Total Contract Value = sum of all cycles' individual payment amounts
  const dynamicTotalContractValue = cycles.reduce((sum, c) => sum + (c.paymentAmount || milestonePayment), 0);

  // Total Paid Amount = sum of completed cycles' payment amounts
  const totalPaidAmount = cycles
    .filter((c) => c.status === 'completed')
    .reduce((sum, c) => sum + (c.paymentAmount || milestonePayment), 0);

  const totalEarnedAmount = totalPaidAmount;

  const contractProgressPercentage = Math.min(
    100,
    (totalCompletedSecondsAcrossContract / totalRequiredSeconds) * 100
  );

  const isContractCompleted = completedCyclesCount >= totalCyclesCount;
  const remainingRuntimeMinutes = Math.max(0, (totalRequiredSeconds - totalCompletedSecondsAcrossContract) / 60);
  const remainingContractValue = Math.max(0, dynamicTotalContractValue - totalPaidAmount);

  return {
    cycles,
    completedCyclesCount,
    totalCyclesCount,
    latestCompletedCycle,
    currentInProgressCycle,
    upcomingCycles,
    allCompletedCycles,
    totalContractSeconds: totalRequiredSeconds,
    totalCompletedSeconds: totalCompletedSecondsAcrossContract,
    totalCompletedMinutes: totalCompletedSecondsAcrossContract / 60,
    totalEarnedAmount,
    totalPaidAmount,
    contractProgressPercentage,
    isContractCompleted,
    remainingRuntimeMinutes,
    remainingContractValue,
  };
}

export interface CurrentEditingPeriodDetails {
  cycleNumber: number;
  status: 'in_progress' | 'completed' | 'upcoming';
  targetMinutes: number;
  targetSeconds: number;
  startingCarryoverSeconds: number;
  startingCarryoverFormatted: string;
  newVideoRuntimeSeconds: number;
  newVideoRuntimeFormatted: string;
  carryoverToNextCycleSeconds: number;
  carryoverToNextCycleFormatted: string;
  completedSeconds: number;
  completedMinutes: number;
  completedFormatted: string;
  remainingSeconds: number;
  remainingMinutes: number;
  remainingFormatted: string;
  progressPercentage: number;
  startDate: string | null;
  startDateFormatted: string;
  completedAtDate?: string | null;
  completedAtDateFormatted?: string;
  totalVideosCount: number;
  totalOriginalRuntimeSeconds: number;
  totalExtraCarryoverSeconds: number;
  contributions: Array<CycleVideoContribution & {
    extraSecondsToNextPeriod: number;
    extraFormattedToNextPeriod: string;
  }>;
}

function buildPeriodDetailsFromCycle(
  targetCycle: EditingCycle | undefined,
  milestoneMinutes: number
): CurrentEditingPeriodDetails {
  const milestoneSeconds = milestoneMinutes * 60;
  const cycleNumber = targetCycle ? targetCycle.cycleNumber : 1;
  const rawContributions = targetCycle ? targetCycle.contributions : [];

  // Determine period start date: date of the FIRST video contribution in this period
  let startDate: string | null = null;
  if (rawContributions.length > 0) {
    startDate = rawContributions[0].completionDate || rawContributions[0].completedAt || null;
  }

  // Format date nicely
  let startDateFormatted = 'Not started yet';
  if (startDate) {
    try {
      const d = new Date(startDate);
      if (!isNaN(d.getTime())) {
        startDateFormatted = d.toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        });
      } else {
        startDateFormatted = startDate;
      }
    } catch {
      startDateFormatted = startDate;
    }
  }

  let totalOriginalRuntimeSeconds = 0;
  for (const contrib of rawContributions) {
    totalOriginalRuntimeSeconds += contrib.originalDurationSeconds;
  }

  const startingCarryoverSeconds = targetCycle ? targetCycle.startingCarryoverSeconds : 0;
  const startingCarryoverFormatted = targetCycle ? targetCycle.startingCarryoverFormatted : '00:00';
  const newVideoRuntimeSeconds = targetCycle ? targetCycle.newVideoRuntimeSeconds : 0;
  const newVideoRuntimeFormatted = targetCycle ? targetCycle.newVideoRuntimeFormatted : '00:00';
  const carryoverToNextCycleSeconds = targetCycle ? targetCycle.carryoverToNextCycleSeconds : 0;
  const carryoverToNextCycleFormatted = targetCycle ? targetCycle.carryoverToNextCycleFormatted : '00:00';

  const completedSeconds = targetCycle ? targetCycle.completedSeconds : 0;
  const remainingSeconds = targetCycle ? targetCycle.remainingSeconds : milestoneSeconds;

  const enrichedContributions = rawContributions.map((contrib) => ({
    ...contrib,
    extraSecondsToNextPeriod: contrib.carryoverToNextCycleSeconds,
    extraFormattedToNextPeriod: contrib.carryoverToNextCycleFormatted,
  }));

  return {
    cycleNumber,
    status: targetCycle ? targetCycle.status : 'upcoming',
    targetMinutes: milestoneMinutes,
    targetSeconds: milestoneSeconds,
    startingCarryoverSeconds,
    startingCarryoverFormatted,
    newVideoRuntimeSeconds,
    newVideoRuntimeFormatted,
    carryoverToNextCycleSeconds,
    carryoverToNextCycleFormatted,
    completedSeconds,
    completedMinutes: completedSeconds / 60,
    completedFormatted: formatSecondsDigital(completedSeconds, true),
    remainingSeconds,
    remainingMinutes: remainingSeconds / 60,
    remainingFormatted: formatSecondsDigital(remainingSeconds, true),
    progressPercentage: targetCycle ? targetCycle.progressPercentage : 0,
    startDate,
    startDateFormatted,
    completedAtDate: targetCycle?.completedAtDate ?? null,
    completedAtDateFormatted: targetCycle?.completedAtDateFormatted,
    totalVideosCount: enrichedContributions.length,
    totalOriginalRuntimeSeconds,
    totalExtraCarryoverSeconds: carryoverToNextCycleSeconds,
    contributions: enrichedContributions,
  };
}

/**
 * Get rich details of the current 90-minute editing period,
 * including exact start date (from first video contribution) and explicit carryover breakdown.
 */
export function getCurrentEditingPeriodDetails(
  videos: Video[],
  contract: Contract,
  payments: PaymentRecord[] = []
): CurrentEditingPeriodDetails {
  const summary = calculateEditingCycles(videos, contract, payments);
  const milestoneMinutes = contract.milestone_minutes || contract.milestone_runtime_minutes || 90;
  const targetCycle = summary.currentInProgressCycle || summary.latestCompletedCycle || summary.cycles[0];

  return buildPeriodDetailsFromCycle(targetCycle, milestoneMinutes);
}

/**
 * Get rich details for a specific milestone/cycle number (e.g. a completed milestone).
 */
export function getEditingPeriodDetailsByCycle(
  videos: Video[],
  contract: Contract,
  payments: PaymentRecord[] = [],
  cycleNumber: number
): CurrentEditingPeriodDetails {
  const summary = calculateEditingCycles(videos, contract, payments);
  const milestoneMinutes = contract.milestone_minutes || contract.milestone_runtime_minutes || 90;
  const targetCycle =
    summary.cycles.find((c) => c.cycleNumber === cycleNumber) ||
    summary.latestCompletedCycle ||
    summary.cycles[0];

  return buildPeriodDetailsFromCycle(targetCycle, milestoneMinutes);
}

