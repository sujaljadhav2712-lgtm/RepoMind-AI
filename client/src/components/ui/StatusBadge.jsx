const VARIANT_CLASSES = {
  connected: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  ok: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  degraded: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  unconfigured: 'bg-slate-700/40 text-slate-300 border-slate-600/50',
  disconnected: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  error: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  loading: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
};

export function StatusBadge({ status = 'unconfigured', label }) {
  const style = VARIANT_CLASSES[status] || VARIANT_CLASSES.unconfigured;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${style}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {label || status}
    </span>
  );
}
