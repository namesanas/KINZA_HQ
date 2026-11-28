import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Download } from "lucide-react";
import { cx, EmptyState, ErrorState, LoadingRows, Button } from "./ui";
import { downloadCsv } from "@/lib/csv";

export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  /** value used for CSV export (defaults to the cell when it's a string/number) */
  csv?: (row: T) => string | number | null | undefined;
  align?: "left" | "right";
  /** shown as the bold first line on phone cards */
  primary?: boolean;
  /** hidden on phone cards */
  hideOnMobile?: boolean;
  className?: string;
}

/**
 * Responsive list: a table on desktop, compact cards on phones. Rows link to a
 * detail page when `href` is given. Handles loading, error and empty states.
 */
export function DataList<T>({ rows, columns, href, isLoading, error, retry, empty, rowKey, exportName }: {
  rows: T[] | undefined;
  columns: Column<T>[];
  href?: (row: T) => string;
  isLoading?: boolean;
  error?: unknown;
  retry?: () => void;
  empty?: ReactNode;
  rowKey: (row: T) => string;
  exportName?: string;
}) {
  const nav = useNavigate();
  if (isLoading) return <LoadingRows />;
  if (error) return <ErrorState error={error} retry={retry} />;
  if (!rows?.length) return <>{empty ?? <EmptyState title="Nothing here yet" />}</>;

  const primary = columns.find((c) => c.primary) ?? columns[0];
  const rest = columns.filter((c) => c !== primary && !c.hideOnMobile);

  return (
    <div>
      {exportName && (
        <div className="flex justify-end border-b border-line px-4 py-2">
          <Button
            size="sm"
            variant="ghost"
            icon={<Download className="size-4" aria-hidden />}
            onClick={() =>
              downloadCsv(
                exportName,
                columns.map((c) => c.header),
                rows.map((r) => columns.map((c) => (c.csv ? c.csv(r) : (plain(c.cell(r)) as string)))),
              )
            }
          >
            Export CSV
          </Button>
        </div>
      )}
      {/* desktop table */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-line text-[13px] text-muted">
              {columns.map((c) => (
                <th key={c.key} scope="col" className={cx("px-4 py-2.5 font-medium", c.align === "right" && "text-right", c.className)}>
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={rowKey(r)}
                className={cx("border-b border-line last:border-0", href && "cursor-pointer hover:bg-ivory/60")}
                onClick={href ? () => nav(href(r)) : undefined}
              >
                {columns.map((c, i) => (
                  <td key={c.key} className={cx("px-4 py-3 align-middle", c.align === "right" && "text-right tabular", c.className)}>
                    {i === 0 && href ? (
                      <a href={href(r)} onClick={(e) => { e.preventDefault(); nav(href(r)); }} className="font-medium hover:underline">
                        {c.cell(r)}
                      </a>
                    ) : (
                      c.cell(r)
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {/* phone cards */}
      <ul className="divide-y divide-line md:hidden">
        {rows.map((r) => {
          const inner = (
            <>
              <div className="font-medium">{primary.cell(r)}</div>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted">
                {rest.map((c) => (
                  <span key={c.key} className={c.align === "right" ? "tabular" : undefined}>
                    {c.cell(r)}
                  </span>
                ))}
              </div>
            </>
          );
          return (
            <li key={rowKey(r)}>
              {href ? (
                <a href={href(r)} onClick={(e) => { e.preventDefault(); nav(href(r)); }} className="block px-4 py-3 active:bg-ivory">
                  {inner}
                </a>
              ) : (
                <div className="px-4 py-3">{inner}</div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function plain(n: ReactNode): string {
  if (n === null || n === undefined || typeof n === "boolean") return "";
  if (typeof n === "string" || typeof n === "number") return String(n);
  return "";
}
