function format(value: number) {
  return value.toLocaleString();
}

function width(value: number, max: number) {
  if (value <= 0 || max <= 0) return "0%";
  return `${Math.max(2, Math.round((value / max) * 100))}%`;
}

export function HBars({
  title,
  caption,
  rows,
  barClass = "bg-zinc-200",
}: {
  title: string;
  caption?: string;
  rows: { label: string; value: number }[];
  barClass?: string;
}) {
  const max = Math.max(1, ...rows.map((row) => row.value));
  return (
    <section className="rounded-xl border border-zinc-800 bg-zinc-900 p-4">
      <h2 className="text-lg font-semibold text-white">{title}</h2>
      {caption ? <p className="mt-1 text-xs text-zinc-500">{caption}</p> : null}
      {rows.length === 0 ? (
        <p className="mt-4 text-sm text-zinc-500">No data in this range.</p>
      ) : (
        <ul className="mt-4 space-y-3">
          {rows.map((row) => (
            <li key={row.label}>
              <div className="mb-1 flex items-baseline justify-between gap-3 text-xs">
                <span className="truncate text-zinc-300">{row.label}</span>
                <span className="shrink-0 text-zinc-400">{format(row.value)}</span>
              </div>
              <div className="h-2 rounded-full bg-zinc-800">
                <div className={`h-2 rounded-full ${barClass}`} style={{ width: width(row.value, max) }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function CompareBars({
  title,
  caption,
  aLabel,
  bLabel,
  rows,
}: {
  title: string;
  caption?: string;
  aLabel: string;
  bLabel: string;
  rows: { label: string; a: number; b: number }[];
}) {
  const max = Math.max(1, ...rows.flatMap((row) => [row.a, row.b]));
  return (
    <section className="rounded-xl border border-zinc-800 bg-zinc-900 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-white">{title}</h2>
          {caption ? <p className="mt-1 text-xs text-zinc-500">{caption}</p> : null}
        </div>
        <div className="flex gap-3 text-xs text-zinc-400">
          <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-zinc-200" /> {aLabel}</span>
          <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-sky-400" /> {bLabel}</span>
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="mt-4 text-sm text-zinc-500">No data in this range.</p>
      ) : (
        <ul className="mt-4 space-y-3">
          {rows.map((row) => (
            <li key={row.label}>
              <div className="mb-1 truncate text-xs text-zinc-300">{row.label}</div>
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <div className="h-1.5 flex-1 rounded-full bg-zinc-800">
                    <div className="h-1.5 rounded-full bg-zinc-200" style={{ width: width(row.a, max) }} />
                  </div>
                  <span className="w-12 text-right text-xs text-zinc-400">{format(row.a)}</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="h-1.5 flex-1 rounded-full bg-zinc-800">
                    <div className="h-1.5 rounded-full bg-sky-400" style={{ width: width(row.b, max) }} />
                  </div>
                  <span className="w-12 text-right text-xs text-zinc-400">{format(row.b)}</span>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function Funnel({ steps }: { steps: { label: string; users: number }[] }) {
  const first = steps[0]?.users || 0;
  const max = Math.max(1, ...steps.map((step) => step.users));
  return (
    <section className="rounded-xl border border-zinc-800 bg-zinc-900 p-4">
      <h2 className="text-lg font-semibold text-white">Flow</h2>
      <p className="mt-1 text-xs text-zinc-500">People who fired each event. Each step is its own count, not a strict subset of the one above.</p>
      <ol className="mt-4 space-y-3">
        {steps.map((step, index) => {
          const share = first > 0 ? Math.round((step.users / first) * 100) : 0;
          return (
            <li key={step.label}>
              <div className="mb-1 flex items-baseline justify-between gap-3 text-xs">
                <span className="text-zinc-300">{index + 1}. {step.label}</span>
                <span className="text-zinc-400">{format(step.users)} · {share}% of landed</span>
              </div>
              <div className="h-3 rounded-full bg-zinc-800">
                <div className="h-3 rounded-full bg-emerald-400" style={{ width: width(step.users, max) }} />
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export function Donut({
  title,
  caption,
  parts,
}: {
  title: string;
  caption?: string;
  parts: { label: string; value: number; color: string }[];
}) {
  const total = parts.reduce((sum, part) => sum + part.value, 0);
  const radius = 42;
  const circ = 2 * Math.PI * radius;
  let offset = 0;
  return (
    <section className="rounded-xl border border-zinc-800 bg-zinc-900 p-4">
      <h2 className="text-lg font-semibold text-white">{title}</h2>
      {caption ? <p className="mt-1 text-xs text-zinc-500">{caption}</p> : null}
      {total === 0 ? (
        <p className="mt-4 text-sm text-zinc-500">No data in this range.</p>
      ) : (
        <div className="mt-4 flex flex-wrap items-center gap-6">
          <svg viewBox="0 0 120 120" className="h-36 w-36" role="img" aria-label={title}>
            <circle cx="60" cy="60" r={radius} fill="none" stroke="#27272a" strokeWidth="14" />
            {parts.map((part) => {
              const len = (part.value / total) * circ;
              const node = (
                <circle
                  key={part.label}
                  cx="60"
                  cy="60"
                  r={radius}
                  fill="none"
                  stroke={part.color}
                  strokeWidth="14"
                  strokeDasharray={`${len} ${circ - len}`}
                  strokeDashoffset={-offset}
                  transform="rotate(-90 60 60)"
                />
              );
              offset += len;
              return node;
            })}
          </svg>
          <ul className="space-y-2 text-sm">
            {parts.map((part) => (
              <li key={part.label} className="flex items-center gap-2 text-zinc-300">
                <i className="h-2.5 w-2.5 rounded-full" style={{ background: part.color }} />
                <span>{part.label}</span>
                <span className="text-zinc-500">{format(part.value)} · {Math.round((part.value / total) * 100)}%</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

export function Meter({
  title,
  caption,
  value,
  total,
  label,
}: {
  title: string;
  caption?: string;
  value: number;
  total: number;
  label: string;
}) {
  const share = total > 0 ? Math.round((value / total) * 100) : 0;
  return (
    <section className="rounded-xl border border-zinc-800 bg-zinc-900 p-4">
      <h2 className="text-lg font-semibold text-white">{title}</h2>
      {caption ? <p className="mt-1 text-xs text-zinc-500">{caption}</p> : null}
      <div className="mt-4 text-3xl font-bold text-white">{share}%</div>
      <div className="mt-2 text-xs text-zinc-400">{format(value)} of {format(total)} {label}</div>
      <div className="mt-3 h-3 rounded-full bg-zinc-800">
        <div className="h-3 rounded-full bg-sky-400" style={{ width: `${share}%` }} />
      </div>
    </section>
  );
}
