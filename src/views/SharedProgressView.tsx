import React, { useState, useEffect, useMemo } from 'react';
import {
  Film,
  CheckCircle2,
  Clock,
  ExternalLink,
  ShieldCheck,
  AlertCircle,
  Loader2,
  ChevronDown,
  Banknote,
} from 'lucide-react';
import {
  formatSecondsDigital,
  calculateEditingCycles,
} from '../lib/calculations';
import { YouTubeThumbnail } from '../components/YouTubeThumbnail';
import { useYouTubeMetadata } from '../lib/youtube';
import { Contract, Video, PaymentRecord, ShareLink, EditingCycle, CycleVideoContribution } from '../types';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { DEFAULT_CONTRACT } from '../lib/sampleData';

function formatOrdinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

function formatReadableDate(dateStr?: string | null): string {
  if (!dateStr) return '';
  try {
    const normalized = dateStr.includes('T') ? dateStr : `${dateStr}T00:00:00`;
    const d = new Date(normalized);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return dateStr;
  }
}

interface VideoContributionRowProps {
  contribution: CycleVideoContribution;
  cycleNumber: number;
  targetMinutes: number;
}

const VideoContributionRow: React.FC<VideoContributionRowProps> = ({
  contribution: c,
  cycleNumber,
  targetMinutes,
}) => {
  const { metadata } = useYouTubeMetadata(c.youtubeUrl);
  const displayTitle = c.youtubeUrl && metadata?.title ? metadata.title : c.videoTitle;

  const prevLabel = `${formatOrdinal(Math.max(1, cycleNumber - 1))} ${targetMinutes} min`;
  const nextLabel = `${formatOrdinal(cycleNumber + 1)} ${targetMinutes} min`;
  const formattedDate = formatReadableDate(c.completionDate);

  return (
    <article className="py-3.5 px-4 sm:px-5 flex flex-col gap-2.5 border-t border-[#262B36] first:border-t-0">
      <div className="flex items-start gap-3 sm:gap-4">
        <YouTubeThumbnail
          youtubeUrl={c.youtubeUrl}
          title={displayTitle}
          className="w-24 sm:w-28 rounded-lg shrink-0"
        />

        <div className="flex-1 min-w-0 space-y-1">
          {c.youtubeUrl ? (
            <a
              href={c.youtubeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="group inline-flex items-start gap-1.5 text-sm sm:text-[15px] font-semibold text-slate-100 hover:text-emerald-400 transition-colors leading-snug"
              title={`Watch "${displayTitle}" on YouTube`}
            >
              <span className="line-clamp-2">{displayTitle}</span>
              <ExternalLink className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[#64748B] group-hover:text-emerald-400 transition-colors" />
            </a>
          ) : (
            <h3 className="text-sm sm:text-[15px] font-semibold text-slate-100 leading-snug line-clamp-2">
              {displayTitle}
            </h3>
          )}

          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#94A3B8]">
            {formattedDate && <span>{formattedDate}</span>}
            {formattedDate && <span aria-hidden="true">·</span>}
            <span className="font-mono tabular-nums">
              Duration {c.originalDurationFormatted}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums font-semibold text-emerald-400">
              Counted +{c.contributionFormatted}
            </span>
          </div>

          {(c.isFromPreviousCycle || c.carryoverToNextCycleSeconds > 0) && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] leading-relaxed">
              {c.isFromPreviousCycle && (
                <span className="text-amber-300/90">
                  Continued from {prevLabel}
                  {c.countedInPreviousCyclesSeconds > 0
                    ? ` (${c.countedInPreviousCyclesFormatted} counted earlier)`
                    : ''}
                </span>
              )}
              {c.isFromPreviousCycle && c.carryoverToNextCycleSeconds > 0 && (
                <span className="text-[#64748B]" aria-hidden="true">
                  ·
                </span>
              )}
              {c.carryoverToNextCycleSeconds > 0 && (
                <span className="text-sky-300/90">
                  +{c.carryoverToNextCycleFormatted} carries to {nextLabel}
                </span>
              )}
            </div>
          )}

          {c.notes && (
            <p className="text-xs text-[#94A3B8] leading-relaxed pt-0.5 break-words">
              {c.notes}
            </p>
          )}
        </div>
      </div>
    </article>
  );
};

interface RangeAccordionProps {
  cycle: EditingCycle;
  isExpanded: boolean;
  onToggle: (cycleNumber: number) => void;
}

const RangeAccordion: React.FC<RangeAccordionProps> = ({
  cycle,
  isExpanded,
  onToggle,
}) => {
  const sectionLabel = `${formatOrdinal(cycle.cycleNumber)} ${cycle.targetMinutes} min`;
  const targetDigital = formatSecondsDigital(cycle.targetSeconds, true);
  const videoCount = cycle.contributions.length;

  const isCompleted = cycle.status === 'completed';
  const isInProgress = cycle.status === 'in_progress';

  // Read actual salary settlement state from Milestones paymentRecord (never auto-completed cycle.isPaid)
  const isSalaryPaid = Boolean(
    cycle.paymentRecord?.payment_status === 'paid' || cycle.paymentRecord?.paid === true
  );

  const dateSpanLabel = useMemo(() => {
    if (isCompleted) {
      if (cycle.startDateFormatted && cycle.completedAtDateFormatted) {
        if (cycle.startDateFormatted === cycle.completedAtDateFormatted) {
          return cycle.completedAtDateFormatted;
        }
        return `${cycle.startDateFormatted} – ${cycle.completedAtDateFormatted}`;
      }
      return cycle.completedAtDateFormatted || cycle.startDateFormatted || null;
    }
    if (isInProgress && cycle.startDateFormatted && cycle.startDateFormatted !== 'Not started') {
      return `Started ${cycle.startDateFormatted}`;
    }
    return null;
  }, [isCompleted, isInProgress, cycle.startDateFormatted, cycle.completedAtDateFormatted]);

  return (
    <section
      aria-labelledby={`range-heading-${cycle.cycleNumber}`}
      className={`rounded-2xl border overflow-hidden transition-colors ${
        isInProgress
          ? 'bg-[#161920] border-sky-500/35'
          : 'bg-[#161920] border-[#262B36]'
      }`}
    >
      <button
        type="button"
        id={`range-heading-${cycle.cycleNumber}`}
        aria-expanded={isExpanded}
        aria-controls={`range-panel-${cycle.cycleNumber}`}
        onClick={() => onToggle(cycle.cycleNumber)}
        className="w-full text-left flex flex-col justify-center gap-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-emerald-400 min-h-[56px] px-4 sm:px-5 py-3.5 hover:bg-[#1A1D26]/70"
      >
        <div className="flex items-center justify-between gap-3 w-full">
          <div className="flex items-center gap-2.5 min-w-0">
            {isCompleted ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
            ) : (
              <Clock className="w-4 h-4 text-sky-400 shrink-0" aria-hidden="true" />
            )}

            <div className="flex items-baseline gap-2 min-w-0 flex-wrap">
              <span className="font-mono tabular-nums text-sm sm:text-[15px] font-semibold text-slate-100 whitespace-nowrap">
                {sectionLabel}
              </span>
              <span className="text-xs text-[#64748B]" aria-hidden="true">
                ·
              </span>
              <span
                className={`text-xs font-medium whitespace-nowrap ${
                  isCompleted ? 'text-emerald-400' : 'text-sky-400'
                }`}
              >
                {isCompleted ? 'Completed' : 'In Progress'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <span
              className={`font-mono tabular-nums text-xs sm:text-sm font-semibold whitespace-nowrap ${
                isCompleted ? 'text-emerald-400' : 'text-slate-100'
              }`}
            >
              {cycle.completedFormatted}
              <span className="text-[#64748B] font-normal"> / {targetDigital}</span>
            </span>
            <ChevronDown
              className={`w-4 h-4 text-[#94A3B8] transition-transform duration-200 ${
                isExpanded ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 text-xs text-[#94A3B8] w-full pl-6">
          <div className="flex items-center gap-1.5 flex-wrap min-w-0">
            <span className="tabular-nums">
              {videoCount} {videoCount === 1 ? 'video' : 'videos'}
            </span>
            {dateSpanLabel && (
              <>
                <span aria-hidden="true">·</span>
                <span className="truncate">{dateSpanLabel}</span>
              </>
            )}
          </div>

          {isCompleted ? (
            <span
              className={`inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap shrink-0 ${
                isSalaryPaid ? 'text-emerald-400' : 'text-amber-400'
              }`}
            >
              <Banknote className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Salary: {isSalaryPaid ? 'Paid' : 'Pending'}</span>
            </span>
          ) : (
            <span className="font-mono tabular-nums text-[11px] text-sky-300/90 whitespace-nowrap shrink-0">
              {cycle.remainingFormatted} left
            </span>
          )}
        </div>

        <div className="pl-6 w-full">
          <div className="h-1 w-full rounded-full bg-[#222631] overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                isCompleted ? 'bg-emerald-500' : 'bg-sky-400'
              }`}
              style={{ width: `${Math.min(100, Math.max(0, cycle.progressPercentage))}%` }}
            />
          </div>
        </div>
      </button>

      {isExpanded && (
        <div
          id={`range-panel-${cycle.cycleNumber}`}
          className="border-t border-[#262B36] bg-[#13161C]/60"
        >
          {videoCount === 0 ? (
            <div className="px-4 py-5 text-center text-xs text-[#64748B]">
              No completed videos in this 90-minute section yet.
            </div>
          ) : (
            <div>
              {cycle.contributions.map((contribution, idx) => (
                <VideoContributionRow
                  key={`${cycle.cycleNumber}-${contribution.videoId}-${idx}`}
                  contribution={contribution}
                  cycleNumber={cycle.cycleNumber}
                  targetMinutes={cycle.targetMinutes}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
};

interface SharedProgressViewProps {
  token: string;
  overrideContract?: Contract;
  overrideVideos?: Video[];
  overridePayments?: PaymentRecord[];
}

export const SharedProgressView: React.FC<SharedProgressViewProps> = ({
  token,
  overrideContract,
  overrideVideos,
  overridePayments,
}) => {
  const isEmbeddedPreview = Boolean(overrideContract);
  const [isLoading, setIsLoading] = useState<boolean>(!overrideContract);
  const [isValidToken, setIsValidToken] = useState<boolean | null>(overrideContract ? true : null);
  const [reportContract, setReportContract] = useState<Contract>(overrideContract || DEFAULT_CONTRACT);
  const [reportVideos, setReportVideos] = useState<Video[]>(overrideVideos || []);
  const [reportPayments, setReportPayments] = useState<PaymentRecord[]>(overridePayments || []);
  const [manualToggles, setManualToggles] = useState<Record<number, boolean>>({});

  useEffect(() => {
    if (overrideContract) {
      setReportContract(overrideContract);
      setReportVideos(overrideVideos || []);
      setReportPayments(overridePayments || []);
      setIsValidToken(true);
      setIsLoading(false);
      return;
    }

    let isMounted = true;

    async function fetchReport() {
      setIsLoading(true);

      if (!token) {
        if (isMounted) {
          setIsValidToken(false);
          setIsLoading(false);
        }
        return;
      }

      if (isSupabaseConfigured && supabase) {
        try {
          // 1. Try secure RPC
          const { data: rpcData, error: rpcError } = await supabase.rpc('get_shared_progress_report', {
            p_token: token,
          });

          if (!rpcError && rpcData && rpcData.contract) {
            if (isMounted) {
              const rawMilestone = Number(rpcData.contract.milestone_amount);
              const rawTotal = Number(rpcData.contract.total_contract_amount);
              const contractObj: Contract = {
                id: rpcData.contract.id,
                user_id: '',
                name: rpcData.contract.title || 'Editing Progress Report',
                monthly_reference_minutes: rpcData.contract.monthly_reference_minutes || 90,
                milestone_minutes: rpcData.contract.milestone_runtime_minutes || 90,
                milestone_payment: rawMilestone === 25000 || !rawMilestone ? 12500 : rawMilestone,
                total_contract_value: rawTotal === 75000 || !rawTotal ? 150000 : rawTotal,
                total_required_minutes: rpcData.contract.total_runtime_minutes === 540 || !rpcData.contract.total_runtime_minutes ? 1080 : rpcData.contract.total_runtime_minutes,
                start_date: rpcData.contract.start_date || new Date().toISOString().split('T')[0],
                status: rpcData.contract.status || 'active',
                created_at: rpcData.contract.created_at,
                updated_at: rpcData.contract.updated_at,
              };

              const videosList: Video[] = Array.isArray(rpcData.videos)
                ? rpcData.videos.map((v: any) => ({
                    id: v.id,
                    user_id: '',
                    contract_id: v.contract_id || contractObj.id,
                    title: v.title,
                    duration_seconds: Number(v.duration_seconds),
                    completion_date: v.completed_at || v.created_at?.split('T')[0] || new Date().toISOString().split('T')[0],
                    completed_at: v.completed_at,
                    youtube_url: v.youtube_url,
                    notes: v.notes,
                    created_at: v.created_at || '',
                    updated_at: v.updated_at || '',
                  }))
                : [];

              const paymentsList: PaymentRecord[] = Array.isArray(rpcData.payments)
                ? rpcData.payments.map((p: any) => {
                    const isRecordPaid = Boolean(p.paid === true || p.payment_status === 'paid');
                    return {
                      id: p.id,
                      user_id: '',
                      contract_id: p.contract_id || contractObj.id,
                      milestone_number: p.milestone_number,
                      milestone_minutes: p.runtime_threshold_minutes || p.milestone_number * 90,
                      earned_amount: Number(p.amount) === 25000 ? 12500 : (Number(p.amount) || 12500),
                      payment_status: isRecordPaid ? 'paid' : 'pending',
                      earned: p.earned,
                      paid: isRecordPaid,
                      payment_date: p.payment_date,
                      actual_amount_received: p.actual_amount_received ? (Number(p.actual_amount_received) === 25000 ? 12500 : Number(p.actual_amount_received)) : null,
                      notes: p.notes,
                      created_at: p.created_at || '',
                      updated_at: p.updated_at || '',
                    };
                  })
                : [];

              setReportContract(contractObj);
              setReportVideos(videosList);
              setReportPayments(paymentsList);
              setIsValidToken(true);
              setIsLoading(false);
              return;
            }
          }

          // 2. Direct fallback query if RPC is not deployed yet
          const { data: linkRow, error: linkErr } = await supabase
            .from('share_links')
            .select('*')
            .eq('token', token)
            .eq('is_active', true)
            .maybeSingle();

          if (linkErr || !linkRow) {
            if (isMounted) {
              setIsValidToken(false);
              setIsLoading(false);
            }
            return;
          }

          const { data: contractRow } = await supabase
            .from('contracts')
            .select('*')
            .eq('id', linkRow.contract_id)
            .maybeSingle();

          const { data: videosRows } = await supabase
            .from('videos')
            .select('*')
            .eq('contract_id', linkRow.contract_id)
            .order('completed_at', { ascending: false });

          const { data: paymentsRows } = await supabase
            .from('payments')
            .select('*')
            .eq('contract_id', linkRow.contract_id)
            .order('milestone_number', { ascending: true });

          if (isMounted) {
            if (contractRow) {
              const rawMilestone = Number(contractRow.milestone_amount);
              const rawTotal = Number(contractRow.total_contract_amount);
              setReportContract({
                id: contractRow.id,
                user_id: contractRow.user_id,
                name: contractRow.title || 'Editing Progress Report',
                monthly_reference_minutes: contractRow.monthly_reference_minutes || 90,
                milestone_minutes: contractRow.milestone_runtime_minutes || 90,
                milestone_payment: rawMilestone === 25000 || !rawMilestone ? 12500 : rawMilestone,
                total_contract_value: rawTotal === 75000 || !rawTotal ? 150000 : rawTotal,
                total_required_minutes: contractRow.total_runtime_minutes === 540 || !contractRow.total_runtime_minutes ? 1080 : contractRow.total_runtime_minutes,
                start_date: contractRow.start_date || new Date().toISOString().split('T')[0],
                status: contractRow.status || 'active',
                created_at: contractRow.created_at,
                updated_at: contractRow.updated_at,
              });
            }

            if (videosRows) {
              setReportVideos(
                videosRows.map((v) => ({
                  id: v.id,
                  user_id: v.user_id,
                  contract_id: v.contract_id,
                  title: v.title,
                  duration_seconds: Number(v.duration_seconds),
                  completion_date: v.completed_at || v.created_at.split('T')[0],
                  completed_at: v.completed_at,
                  youtube_url: v.youtube_url,
                  notes: v.notes,
                  created_at: v.created_at,
                  updated_at: v.updated_at,
                }))
              );
            }

            if (paymentsRows) {
              setReportPayments(
                paymentsRows.map((p) => {
                  const isRecordPaid = Boolean(p.paid === true || p.payment_status === 'paid');
                  return {
                    id: p.id,
                    user_id: p.user_id,
                    contract_id: p.contract_id,
                    milestone_number: p.milestone_number,
                    milestone_minutes: p.runtime_threshold_minutes || p.milestone_number * 90,
                    earned_amount: Number(p.amount) === 25000 ? 12500 : (Number(p.amount) || 12500),
                    payment_status: isRecordPaid ? 'paid' : 'pending',
                    earned: p.earned,
                    paid: isRecordPaid,
                    payment_date: p.payment_date,
                    actual_amount_received: p.actual_amount_received ? (Number(p.actual_amount_received) === 25000 ? 12500 : Number(p.actual_amount_received)) : null,
                    notes: p.notes,
                    created_at: p.created_at,
                    updated_at: p.updated_at,
                  };
                })
              );
            }

            setIsValidToken(true);
            setIsLoading(false);
            return;
          }
        } catch (err) {
          console.error('Error querying share report from Supabase:', err);
        }
      }

      if (!isSupabaseConfigured || !supabase) {
        try {
          const rawShare = localStorage.getItem('vtrack_local_share_link_v1');
          const parsedShare: ShareLink | null = rawShare ? JSON.parse(rawShare) : null;
          if (parsedShare && parsedShare.is_active && parsedShare.token === token) {
            const rawContract = localStorage.getItem('vtrack_local_contract_v1');
            const rawVideos = localStorage.getItem('vtrack_local_videos_v1');
            const rawPayments = localStorage.getItem('vtrack_local_payments_v1');

            if (isMounted) {
              setReportContract(rawContract ? JSON.parse(rawContract) : DEFAULT_CONTRACT);
              setReportVideos(rawVideos ? JSON.parse(rawVideos) : []);
              setReportPayments(rawPayments ? JSON.parse(rawPayments) : []);
              setIsValidToken(true);
              setIsLoading(false);
            }
            return;
          }
        } catch (err) {
          console.error('Error loading local share report:', err);
        }
      }

      if (isMounted) {
        setIsValidToken(false);
        setIsLoading(false);
      }
    }

    fetchReport();

    return () => {
      isMounted = false;
    };
  }, [token, overrideContract, overrideVideos, overridePayments]);

  const cyclesSummary = useMemo(
    () => calculateEditingCycles(reportVideos, reportContract, reportPayments),
    [reportVideos, reportContract, reportPayments]
  );

  const visibleCyclesNewestFirst = useMemo(
    () => cyclesSummary.cycles.filter((c) => c.status !== 'upcoming').reverse(),
    [cyclesSummary.cycles]
  );

  const defaultExpandedCycleNumber =
    cyclesSummary.currentInProgressCycle?.cycleNumber ??
    cyclesSummary.latestCompletedCycle?.cycleNumber ??
    visibleCyclesNewestFirst[0]?.cycleNumber ??
    1;

  const handleToggleCycle = (cycleNumber: number) => {
    setManualToggles((prev) => {
      const currentState =
        prev[cycleNumber] !== undefined
          ? prev[cycleNumber]
          : cycleNumber === defaultExpandedCycleNumber;
      return {
        ...prev,
        [cycleNumber]: !currentState,
      };
    });
  };

  if (isLoading) {
    return (
      <div
        className={`${
          isEmbeddedPreview ? 'py-16' : 'min-h-screen'
        } bg-[#0F1115] text-[#E2E8F0] flex items-center justify-center p-6 antialiased`}
      >
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="w-7 h-7 text-emerald-400 animate-spin" />
          <p className="text-xs text-[#94A3B8] font-medium">Loading editing progress report...</p>
        </div>
      </div>
    );
  }

  if (isValidToken === false) {
    return (
      <div className="min-h-screen bg-[#0F1115] text-[#E2E8F0] flex items-center justify-center p-6 antialiased selection:bg-emerald-500 selection:text-slate-950">
        <div className="max-w-md w-full p-7 rounded-2xl bg-[#161920] border border-[#262B36] text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center mx-auto text-amber-400">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h1 className="text-lg font-bold text-slate-100">Progress Link Not Available</h1>
          <p className="text-xs text-[#94A3B8] leading-relaxed">
            This public progress link is invalid or has been disabled. Please ask the video editor for an active link.
          </p>
          <div className="pt-1 text-[11px] text-[#64748B] flex items-center justify-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Read-Only Editing Progress Report</span>
          </div>
        </div>
      </div>
    );
  }

  const totalVideosCount = reportVideos.length;

  return (
    <div
      className={`${
        isEmbeddedPreview ? 'min-h-0' : 'min-h-screen'
      } bg-[#0F1115] text-[#E2E8F0] antialiased selection:bg-emerald-500 selection:text-slate-950`}
    >
      {/* Compact Sticky Header: Always "Editing Progress Report" + Total Completed Videos Count */}
      <header className="sticky top-0 z-30 border-b border-[#262B36] bg-[#13161C]/95 backdrop-blur-md">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-500/25 flex items-center justify-center text-emerald-400 shrink-0">
              <Film className="w-4 h-4" aria-hidden="true" />
            </div>
            <h1 className="text-sm sm:text-base font-semibold text-slate-100 truncate">
              Editing Progress Report
            </h1>
          </div>

          <div className="font-mono tabular-nums text-xs sm:text-sm font-semibold text-emerald-400 whitespace-nowrap shrink-0">
            {totalVideosCount} {totalVideosCount === 1 ? 'Video' : 'Videos'}
          </div>
        </div>
      </header>

      {/* Main Content: Active & Completed 90-Minute Sections (Newest First) */}
      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-4 sm:py-6 space-y-2.5">
        {visibleCyclesNewestFirst.length === 0 ? (
          <div className="rounded-2xl border border-[#262B36] bg-[#161920] px-5 py-10 text-center space-y-2">
            <Film className="w-8 h-8 text-[#64748B] mx-auto" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-slate-100">No Completed Videos Yet</h2>
            <p className="text-xs text-[#94A3B8]">
              Completed videos will appear here grouped in {reportContract.milestone_minutes || 90}-minute sections.
            </p>
          </div>
        ) : (
          visibleCyclesNewestFirst.map((cycle) => {
            const isExpanded =
              manualToggles[cycle.cycleNumber] !== undefined
                ? manualToggles[cycle.cycleNumber]
                : cycle.cycleNumber === defaultExpandedCycleNumber;

            return (
              <RangeAccordion
                key={cycle.cycleNumber}
                cycle={cycle}
                isExpanded={isExpanded}
                onToggle={handleToggleCycle}
              />
            );
          })
        )}

        <footer className="pt-4 pb-6 text-center text-[11px] text-[#64748B]">
          Read-only editing progress report · Grouped in {reportContract.milestone_minutes || 90}-minute sections
        </footer>
      </main>
    </div>
  );
};
