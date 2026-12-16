import * as React from 'react';
import type { ExecutionItem } from '@workflow-builder/shared';
import { cn } from '@/lib/utils';

export type ItemsViewMode = 'table' | 'json' | 'schema';

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function cell(v: unknown): string {
  if (v === undefined) return '';
  if (v === null) return 'null';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

function typeOf(v: unknown): string {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  return typeof v;
}

const TYPE_COLORS: Record<string, string> = {
  string: 'text-emerald-600',
  number: 'text-blue-600',
  boolean: 'text-purple-600',
  object: 'text-amber-600',
  array: 'text-amber-600',
  null: 'text-muted-foreground',
};

function SchemaTree({ value, path, depth }: { value: unknown; path: string; depth: number }): React.JSX.Element {
  const entries = isObj(value) ? Object.entries(value) : Array.isArray(value) ? value.slice(0, 1).map((v) => ['[0]', v] as const) : [];
  return (
    <ul className={cn('space-y-0.5', depth > 0 && 'ml-3 border-l pl-2')}>
      {entries.map(([k, v]) => {
        const t = typeOf(v);
        const full = path ? `${path}.${k}` : k;
        return (
          <li key={full} className="text-[11px]">
            <span
              className="cursor-pointer rounded px-1 font-mono hover:bg-muted"
              title={`Click to copy {{ $json.${full.replace(/\.\[0\]/g, '[0]')} }}`}
              onClick={() => navigator.clipboard?.writeText(`{{ $json.${full.replace(/\.\[0\]/g, '[0]')} }}`)}
            >
              {k}
            </span>
            <span className={cn('ml-1.5 text-[10px]', TYPE_COLORS[t])}>{t}</span>
            {t !== 'object' && t !== 'array' && (
              <span className="ml-1.5 truncate font-mono text-[10px] text-muted-foreground">{cell(v).slice(0, 60)}</span>
            )}
            {(t === 'object' || t === 'array') && depth < 4 && <SchemaTree value={v} path={full} depth={depth + 1} />}
          </li>
        );
      })}
    </ul>
  );
}

export function ItemsView({ items, mode }: { items: ExecutionItem[]; mode: ItemsViewMode }): React.JSX.Element {
  if (items.length === 0) {
    return <p className="py-4 text-center text-xs text-muted-foreground">No items</p>;
  }

  if (mode === 'json') {
    return (
      <pre className="max-h-[420px] overflow-auto rounded-md border bg-muted/40 p-2.5 font-mono text-[11px] leading-relaxed">
        {JSON.stringify(
          items.map((i) => (i.binary ? { ...i.json, $binary: Object.fromEntries(Object.entries(i.binary).map(([k, b]) => [k, { mimeType: b.mimeType, fileName: b.fileName, size: Math.round((b.data.length * 3) / 4) }])) } : i.json)),
          null,
          2,
        )}
      </pre>
    );
  }

  if (mode === 'schema') {
    return (
      <div className="max-h-[420px] overflow-auto rounded-md border p-2.5">
        <SchemaTree value={items[0]?.json ?? {}} path="" depth={0} />
        <p className="mt-2 text-[10px] text-muted-foreground">Click a field to copy its expression.</p>
      </div>
    );
  }

  const columns = Array.from(new Set(items.flatMap((i) => Object.keys(i.json)))).slice(0, 12);
  return (
    <div className="max-h-[420px] overflow-auto rounded-md border">
      <table className="w-full border-collapse text-[11px]">
        <thead className="sticky top-0 bg-muted">
          <tr>
            <th className="border-b px-2 py-1 text-left font-semibold text-muted-foreground">#</th>
            {columns.map((c) => (
              <th key={c} className="border-b px-2 py-1 text-left font-semibold">
                {c}
              </th>
            ))}
            {items.some((i) => i.binary) && <th className="border-b px-2 py-1 text-left font-semibold">binary</th>}
          </tr>
        </thead>
        <tbody>
          {items.map((it, i) => (
            <tr key={i} className="odd:bg-muted/20">
              <td className="border-b px-2 py-1 align-top text-muted-foreground">{i + 1}</td>
              {columns.map((c) => (
                <td key={c} className="max-w-[180px] truncate border-b px-2 py-1 align-top font-mono" title={cell(it.json[c])}>
                  {cell(it.json[c])}
                </td>
              ))}
              {items.some((x) => x.binary) && (
                <td className="border-b px-2 py-1 align-top">
                  {Object.entries(it.binary ?? {}).map(([k, b]) => (
                    <a
                      key={k}
                      className="mr-1 text-primary underline"
                      href={`data:${b.mimeType};base64,${b.data}`}
                      download={b.fileName ?? k}
                    >
                      {b.fileName ?? k}
                    </a>
                  ))}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ViewModeSwitch({ mode, onChange }: { mode: ItemsViewMode; onChange: (m: ItemsViewMode) => void }): React.JSX.Element {
  return (
    <div className="inline-flex rounded-md border p-0.5">
      {(['schema', 'table', 'json'] as const).map((m) => (
        <button
          key={m}
          type="button"
          onClick={() => onChange(m)}
          className={cn(
            'rounded px-2 py-0.5 text-[11px] font-medium capitalize',
            mode === m ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted',
          )}
        >
          {m}
        </button>
      ))}
    </div>
  );
}
