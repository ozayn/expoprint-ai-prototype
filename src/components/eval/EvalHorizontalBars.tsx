import Link from "next/link";

type BarItem = {
  key: string;
  label: string;
  count: number;
  /** Bar width as percent of max count in the set (0–100). */
  barPercent: number;
  detail?: string;
  href?: string;
  isActive?: boolean;
};

type Props = {
  items: BarItem[];
  emptyMessage?: string;
};

export function EvalHorizontalBars({ items, emptyMessage }: Props) {
  if (items.length === 0) {
    return emptyMessage ? (
      <p className="text-sm text-zinc-500">{emptyMessage}</p>
    ) : null;
  }

  return (
    <ul className="space-y-2.5">
      {items.map((item) => {
        const content = (
          <>
            <div className="flex items-baseline justify-between gap-3 text-xs">
              <span
                className={
                  item.isActive ? "font-medium text-zinc-800" : "text-zinc-600"
                }
              >
                {item.label}
                {item.detail ? (
                  <span className="text-zinc-400"> {item.detail}</span>
                ) : null}
              </span>
              <span className="shrink-0 tabular-nums text-zinc-400">
                {item.count}
              </span>
            </div>
            <div className="mt-1 h-1.5 w-full rounded-full bg-zinc-100">
              <div
                className={`h-full rounded-full transition-[width] ${
                  item.isActive ? "bg-zinc-700" : "bg-zinc-400/70"
                }`}
                style={{ width: `${item.barPercent}%` }}
                role="presentation"
              />
            </div>
          </>
        );

        return (
          <li key={item.key}>
            {item.href ? (
              <Link
                href={item.href}
                className={`block rounded-md px-1 py-0.5 transition-colors hover:bg-zinc-50 ${
                  item.isActive ? "bg-zinc-50" : ""
                }`}
              >
                {content}
              </Link>
            ) : (
              content
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function barWidthsFromCounts(
  counts: number[],
): number[] {
  const max = Math.max(...counts, 1);
  return counts.map((count) =>
    count === 0 ? 0 : Math.round((count / max) * 100),
  );
}
