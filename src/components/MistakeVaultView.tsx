import React, { useMemo, useState } from 'react';
import { BookMarked, CheckCircle2, Headphones, Languages, Trash2, Volume2 } from 'lucide-react';
import { MistakeVaultItem } from '../types';

interface MistakeVaultViewProps {
  items: MistakeVaultItem[];
  onDelete: (id: string) => Promise<void>;
  onMarkReviewed: (item: MistakeVaultItem) => Promise<void>;
}

const CEFR_BADGES: Record<MistakeVaultItem['level'], string> = {
  level0: 'A1',
  level1: 'A2',
  level2: 'B1',
  level3: 'B2',
  level4: 'C1',
  level5: 'C2',
};

export const MistakeVaultView: React.FC<MistakeVaultViewProps> = ({
  items,
  onDelete,
  onMarkReviewed,
}) => {
  const [filter, setFilter] = useState<'all' | 'to-review' | 'reviewed'>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);

  const filteredItems = useMemo(() => items.filter((item) => {
    if (filter === 'to-review') return item.reviewCount === 0;
    if (filter === 'reviewed') return item.reviewCount > 0;
    return true;
  }), [items, filter]);

  const speak = (item: MistakeVaultItem) => {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    setPlayingId(item.id);
    const utterance = new SpeechSynthesisUtterance(item.naturalAlternative || item.corrected);
    utterance.lang = 'en-IN';
    utterance.rate = 0.86;
    utterance.onend = () => setPlayingId(null);
    utterance.onerror = () => setPlayingId(null);
    window.speechSynthesis.speak(utterance);
  };

  const handleReview = async (item: MistakeVaultItem) => {
    setBusyId(item.id);
    try {
      await onMarkReviewed(item);
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (item: MistakeVaultItem) => {
    setBusyId(item.id);
    try {
      await onDelete(item.id);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-8">
      <header className="rounded-3xl border border-teal-200/80 dark:border-teal-900/70 bg-gradient-to-br from-teal-50 via-white to-cyan-50 dark:from-teal-950/50 dark:via-[#111822] dark:to-cyan-950/30 p-6 sm:p-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-5">
          <div className="max-w-2xl">
            <span className="inline-flex items-center gap-2 rounded-full bg-teal-100 dark:bg-teal-900/70 px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-teal-800 dark:text-teal-200">
              <BookMarked className="h-3.5 w-3.5" /> Personal learning memory
            </span>
            <h1 className="mt-3 text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 dark:text-white">Your Mistake Vault</h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              Every saved correction is based on something you actually said. Revisit it, listen to the natural version, and make the improvement part of your everyday speech.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:min-w-[190px]">
            <div className="rounded-2xl bg-white/90 dark:bg-slate-900/80 border border-white dark:border-slate-700 p-3">
              <p className="text-2xl font-bold text-slate-950 dark:text-white">{items.length}</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Saved corrections</p>
            </div>
            <div className="rounded-2xl bg-white/90 dark:bg-slate-900/80 border border-white dark:border-slate-700 p-3">
              <p className="text-2xl font-bold text-slate-950 dark:text-white">{items.filter((item) => item.reviewCount > 0).length}</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Reviewed</p>
            </div>
          </div>
        </div>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">Corrections from your conversations</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Private to your signed-in account.</p>
        </div>
        <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
          {([
            ['all', 'All'],
            ['to-review', 'To review'],
            ['reviewed', 'Reviewed'],
          ] as const).map(([value, label]) => (
            <button key={value} type="button" onClick={() => setFilter(value)} className={`min-h-[36px] rounded-lg px-3 text-xs font-semibold transition-colors ${filter === value ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm' : 'text-slate-500 dark:text-slate-400'}`}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {filteredItems.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111822] p-8 sm:p-12 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300"><BookMarked className="h-7 w-7" /></div>
          <h3 className="mt-4 text-lg font-bold text-slate-900 dark:text-white">{items.length === 0 ? 'Your learning memory starts here' : 'Nothing in this filter yet'}</h3>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-500 dark:text-slate-400">
            {items.length === 0 ? 'Have a natural conversation in the Speaking Room. When Linguora identifies a useful correction, it will be saved here automatically.' : 'Try another filter. You can keep practising and reviewing your saved improvements here.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredItems.map((item) => (
            <article key={item.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111822] p-4 sm:p-5 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1 text-[11px] font-semibold text-amber-800 dark:text-amber-300">{item.category}</span>
                  <span className="rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300">{CEFR_BADGES[item.level]}</span>
                  {item.reviewCount > 0 && <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300"><CheckCircle2 className="h-3.5 w-3.5" /> Reviewed {item.reviewCount}×</span>}
                </div>
                <button type="button" disabled={busyId === item.id} onClick={() => void handleDelete(item)} aria-label="Delete saved correction" className="min-h-[36px] min-w-[36px] rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 disabled:opacity-50"><Trash2 className="h-4 w-4 mx-auto" /></button>
              </div>

              <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="rounded-xl bg-rose-50/80 dark:bg-rose-950/20 border border-rose-100 dark:border-rose-900/40 p-3.5">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-rose-700 dark:text-rose-300">You said</p>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-800 dark:text-slate-100">“{item.original}”</p>
                </div>
                <div className="rounded-xl bg-emerald-50/80 dark:bg-emerald-950/20 border border-emerald-100 dark:border-emerald-900/40 p-3.5">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">More natural English</p>
                  <p className="mt-1.5 text-sm font-semibold leading-relaxed text-slate-900 dark:text-white">“{item.naturalAlternative || item.corrected}”</p>
                </div>
              </div>

              {item.explanation && <p className="mt-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">{item.explanation}</p>}
              {(item.assameseScript || item.assameseTip) && (
                <div className="mt-3 flex items-start gap-2 rounded-xl bg-slate-50 dark:bg-slate-900/70 p-3 text-xs text-slate-600 dark:text-slate-300">
                  <Languages className="h-4 w-4 shrink-0 text-teal-700 dark:text-teal-300 mt-0.5" />
                  <div className="space-y-1">{item.assameseScript && <p>{item.assameseScript}</p>}{item.assameseTip && <p className="text-slate-500 dark:text-slate-400">{item.assameseTip}</p>}</div>
                </div>
              )}

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-slate-400">{item.coachDimension} · {new Date(item.createdAtMs).toLocaleDateString()}</span>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => speak(item)} className="min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 px-3 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800">
                    {playingId === item.id ? <Headphones className="h-3.5 w-3.5 animate-pulse" /> : <Volume2 className="h-3.5 w-3.5" />} Listen
                  </button>
                  <button type="button" disabled={busyId === item.id} onClick={() => void handleReview(item)} className="min-h-[38px] rounded-xl bg-teal-700 hover:bg-teal-800 text-white px-3 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Mark reviewed
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
