import * as React from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Info,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  buildListItem,
  isFieldVisible,
  type NodeFieldDefinition,
} from '@workflow-builder/shared';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

const isEmpty = (v: unknown): boolean =>
  v === undefined ||
  v === null ||
  (typeof v === 'string' && v.trim() === '') ||
  (Array.isArray(v) && v.length === 0);

export interface DynamicFormProps {
  fields: NodeFieldDefinition[];
  value: Obj;
  onChange: (value: Obj) => void;
  /** Root config used to resolve "/"-prefixed showWhen paths. Defaults to `value`. */
  root?: Obj;
  idPrefix?: string;
}

/** Schema-driven, fully controlled form. Supports nested groups and lists. */
export function DynamicForm({
  fields,
  value,
  onChange,
  root,
  idPrefix = 'f',
}: DynamicFormProps): React.JSX.Element {
  const rootValue = root ?? value;

  if (fields.length === 0) {
    return (
      <div className="py-6 text-center text-xs text-muted-foreground">
        This node has no parameters to configure.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {fields.map((field) => {
        if (!isFieldVisible(field, value, rootValue)) return null;
        return (
          <FieldRenderer
            key={field.name}
            field={field}
            value={value[field.name]}
            onChange={(v) => {
              const next = { ...value };
              if (v === undefined) delete next[field.name];
              else next[field.name] = v;
              onChange(next);
            }}
            root={rootValue}
            id={`${idPrefix}-${field.name}`}
          />
        );
      })}
    </div>
  );
}

interface FieldProps {
  field: NodeFieldDefinition;
  value: unknown;
  onChange: (value: unknown) => void;
  root: Obj;
  id: string;
}

function FieldLabel({ field, htmlFor }: { field: NodeFieldDefinition; htmlFor?: string }): React.JSX.Element {
  return (
    <Label htmlFor={htmlFor} className="text-xs font-semibold">
      {field.label}
      {field.required && <span className="text-destructive"> *</span>}
    </Label>
  );
}

function FieldHelp({ field, error }: { field: NodeFieldDefinition; error?: string | null }): React.JSX.Element {
  return (
    <>
      {field.description && <p className="text-[11px] text-muted-foreground">{field.description}</p>}
      {error && <p className="text-[11px] text-destructive">{error}</p>}
    </>
  );
}

function requiredError(field: NodeFieldDefinition, value: unknown): string | null {
  return field.required && isEmpty(value) ? `${field.label} is required` : null;
}

function FieldRenderer({ field, value, onChange, root, id }: FieldProps): React.JSX.Element | null {
  switch (field.type) {
    case 'notice':
      return (
        <div className="flex gap-2 rounded-md border border-sky-500/30 bg-sky-500/10 p-2.5 text-[11px] text-sky-700 dark:text-sky-300">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{field.label}</span>
        </div>
      );

    case 'group':
      return <GroupField field={field} value={value} onChange={onChange} root={root} id={id} />;

    case 'list':
      return <ListField field={field} value={value} onChange={onChange} root={root} id={id} />;

    case 'switch':
      return (
        <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
          <div className="space-y-0.5">
            <FieldLabel field={field} htmlFor={id} />
            {field.description && <p className="text-[11px] text-muted-foreground">{field.description}</p>}
          </div>
          <Switch id={id} checked={Boolean(value)} onCheckedChange={(checked) => onChange(checked)} />
        </div>
      );

    case 'select': {
      const current = value === undefined || value === null ? '' : String(value);
      return (
        <div className="space-y-1.5">
          <FieldLabel field={field} htmlFor={id} />
          <Select value={current || undefined} onValueChange={(v) => onChange(v)}>
            <SelectTrigger id={id} className="h-9 text-xs">
              <SelectValue placeholder={field.placeholder ?? 'Select an option'} />
            </SelectTrigger>
            <SelectContent>
              {field.options?.map((opt) => (
                <SelectItem key={opt.value} value={opt.value} className="text-xs">
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FieldHelp field={field} error={requiredError(field, current)} />
        </div>
      );
    }

    case 'multiselect': {
      const selected = Array.isArray(value) ? (value as string[]) : [];
      const toggle = (v: string): void =>
        onChange(selected.includes(v) ? selected.filter((s) => s !== v) : [...selected, v]);
      return (
        <div className="space-y-1.5">
          <FieldLabel field={field} />
          <div className="flex flex-wrap gap-1.5">
            {field.options?.map((opt) => {
              const active = selected.includes(opt.value);
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => toggle(opt.value)}
                  aria-pressed={active}
                  className={cn(
                    'rounded-md border px-2 py-1 text-[11px] font-medium transition-colors',
                    active
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-background text-muted-foreground hover:border-primary/50',
                  )}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          <FieldHelp field={field} error={requiredError(field, selected)} />
        </div>
      );
    }

    case 'tags':
      return <TagsField field={field} value={value} onChange={onChange} root={root} id={id} />;

    case 'keyvalue':
      return <KeyValueField field={field} value={value} onChange={onChange} root={root} id={id} />;

    case 'textarea':
    case 'json':
    case 'code': {
      const str = typeof value === 'string' ? value : value === undefined || value === null ? '' : JSON.stringify(value, null, 2);
      let jsonError: string | null = null;
      if (field.type === 'json' && str.trim() && !/\{\{.*\}\}/.test(str)) {
        try {
          JSON.parse(str);
        } catch (e) {
          jsonError = `Invalid JSON: ${(e as Error).message}`;
        }
      }
      return (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <FieldLabel field={field} htmlFor={id} />
            {field.type !== 'textarea' && (
              <span className="font-mono text-[10px] uppercase text-muted-foreground">
                {field.type === 'json' ? 'json' : field.language ?? 'code'}
              </span>
            )}
          </div>
          <Textarea
            id={id}
            value={str}
            placeholder={field.placeholder}
            rows={field.rows ?? (field.type === 'textarea' ? 3 : 6)}
            spellCheck={field.type === 'textarea'}
            className={cn('text-xs', field.type !== 'textarea' && 'font-mono leading-relaxed')}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              // Insert two spaces on Tab in code/json editors
              if (field.type !== 'textarea' && e.key === 'Tab') {
                e.preventDefault();
                const el = e.currentTarget;
                const start = el.selectionStart;
                const end = el.selectionEnd;
                const next = `${str.slice(0, start)}  ${str.slice(end)}`;
                onChange(next);
                requestAnimationFrame(() => el.setSelectionRange(start + 2, start + 2));
              }
            }}
          />
          <FieldHelp field={field} error={requiredError(field, str) ?? jsonError} />
        </div>
      );
    }

    case 'number': {
      const n = typeof value === 'number' ? value : value === undefined || value === null || value === '' ? '' : Number(value);
      const v = field.validation;
      let rangeError: string | null = null;
      if (typeof n === 'number' && !Number.isNaN(n)) {
        if (v?.min !== undefined && n < v.min) rangeError = `Must be at least ${v.min}`;
        if (v?.max !== undefined && n > v.max) rangeError = `Cannot exceed ${v.max}`;
      }
      return (
        <div className="space-y-1.5">
          <FieldLabel field={field} htmlFor={id} />
          <Input
            id={id}
            type="number"
            value={Number.isNaN(n) ? '' : n}
            min={v?.min}
            max={v?.max}
            step="any"
            placeholder={field.placeholder}
            className="h-9 text-xs"
            onChange={(e) => onChange(e.target.value === '' ? undefined : Number(e.target.value))}
          />
          <FieldHelp field={field} error={requiredError(field, n === '' ? undefined : n) ?? rangeError} />
        </div>
      );
    }

    case 'time':
    case 'date':
    case 'datetime':
    case 'cron':
    case 'text':
    default: {
      const str = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
      const htmlType =
        field.type === 'time'
          ? 'time'
          : field.type === 'date'
            ? 'date'
            : field.type === 'datetime'
              ? 'datetime-local'
              : field.inputType === 'password'
                ? 'password'
                : field.inputType === 'email'
                  ? 'email'
                  : field.inputType === 'tel'
                    ? 'tel'
                    : 'text';
      let patternError: string | null = null;
      if (str && field.validation?.pattern && !new RegExp(field.validation.pattern).test(str)) {
        patternError = field.validation.message ?? 'Invalid format';
      }
      if (str && field.inputType === 'url' && !/\{\{.*\}\}/.test(str)) {
        try {
          const u = new URL(str);
          if (u.protocol !== 'http:' && u.protocol !== 'https:') patternError = 'Please enter a valid http(s) URL';
        } catch {
          patternError = 'Please enter a valid URL';
        }
      }
      return (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <FieldLabel field={field} htmlFor={id} />
            {field.type === 'cron' && (
              <span className="font-mono text-[10px] text-muted-foreground">min hr dom mon dow</span>
            )}
          </div>
          <Input
            id={id}
            type={htmlType}
            value={str}
            placeholder={field.placeholder ?? (field.type === 'cron' ? '*/5 * * * *' : undefined)}
            autoComplete={field.inputType === 'password' ? 'new-password' : 'off'}
            className={cn('h-9 text-xs', field.type === 'cron' && 'font-mono')}
            onChange={(e) => onChange(e.target.value)}
          />
          <FieldHelp field={field} error={requiredError(field, str) ?? patternError} />
        </div>
      );
    }
  }
}

function GroupField({ field, value, onChange, root, id }: FieldProps): React.JSX.Element {
  const [open, setOpen] = React.useState(!field.collapsed);
  const obj = isObj(value) ? value : {};
  return (
    <div className="rounded-lg border bg-muted/20">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-1.5 px-3 py-2 text-left text-xs font-semibold"
        aria-expanded={open}
      >
        {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
        {field.label}
      </button>
      {open && (
        <div className="space-y-3 border-t px-3 pb-3 pt-3">
          {field.description && <p className="text-[11px] text-muted-foreground">{field.description}</p>}
          <DynamicForm fields={field.fields ?? []} value={obj} onChange={onChange} root={root} idPrefix={id} />
        </div>
      )}
    </div>
  );
}

function ListField({ field, value, onChange, root, id }: FieldProps): React.JSX.Element {
  const items = Array.isArray(value) ? (value as Obj[]) : [];
  const itemLabel = field.itemLabel ?? 'Item';
  const canAdd = field.maxItems === undefined || items.length < field.maxItems;
  const tooFew = field.minItems !== undefined && items.length < field.minItems;

  const update = (index: number, next: Obj): void => {
    const copy = [...items];
    copy[index] = next;
    onChange(copy);
  };
  const remove = (index: number): void => onChange(items.filter((_, i) => i !== index));
  const move = (index: number, dir: -1 | 1): void => {
    const target = index + dir;
    if (target < 0 || target >= items.length) return;
    const copy = [...items];
    const [moved] = copy.splice(index, 1);
    if (moved) copy.splice(target, 0, moved);
    onChange(copy);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <FieldLabel field={field} />
        <span className="text-[10px] text-muted-foreground">
          {items.length}
          {field.maxItems !== undefined ? ` / ${field.maxItems}` : ''}
        </span>
      </div>
      {field.description && <p className="text-[11px] text-muted-foreground">{field.description}</p>}

      {items.map((item, index) => (
        <div key={(item.id as string) ?? index} className="rounded-lg border bg-background">
          <div className="flex items-center justify-between border-b px-2.5 py-1.5">
            <span className="text-[11px] font-semibold text-muted-foreground">
              {itemLabel} {index + 1}
            </span>
            <div className="flex items-center">
              <Button type="button" variant="ghost" size="icon" className="h-6 w-6" disabled={index === 0} onClick={() => move(index, -1)} title="Move up">
                <ArrowUp className="h-3 w-3" />
              </Button>
              <Button type="button" variant="ghost" size="icon" className="h-6 w-6" disabled={index === items.length - 1} onClick={() => move(index, 1)} title="Move down">
                <ArrowDown className="h-3 w-3" />
              </Button>
              <Button type="button" variant="ghost" size="icon" className="h-6 w-6 text-destructive" onClick={() => remove(index)} title={`Remove ${itemLabel.toLowerCase()}`}>
                <Trash2 className="h-3 w-3" />
              </Button>
            </div>
          </div>
          <div className="p-2.5">
            <DynamicForm
              fields={field.fields ?? []}
              value={isObj(item) ? item : {}}
              onChange={(next) => update(index, next)}
              root={root}
              idPrefix={`${id}-${index}`}
            />
          </div>
        </div>
      ))}

      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-8 w-full gap-1.5 text-xs"
        disabled={!canAdd}
        onClick={() => onChange([...items, buildListItem(field)])}
      >
        <Plus className="h-3.5 w-3.5" /> Add {itemLabel}
      </Button>
      {tooFew && (
        <p className="text-[11px] text-destructive">
          At least {field.minItems} {itemLabel.toLowerCase()}
          {(field.minItems ?? 0) > 1 ? 's' : ''} required
        </p>
      )}
    </div>
  );
}

function TagsField({ field, value, onChange, id }: FieldProps): React.JSX.Element {
  const tags = Array.isArray(value) ? (value as unknown[]).map(String) : typeof value === 'string' && value ? [value] : [];
  const [draft, setDraft] = React.useState('');

  const commit = (): void => {
    const parts = draft
      .split(',')
      .map((p) => p.trim())
      .filter((p) => p && !tags.includes(p));
    if (parts.length) onChange([...tags, ...parts]);
    setDraft('');
  };

  return (
    <div className="space-y-1.5">
      <FieldLabel field={field} htmlFor={id} />
      <div className="flex min-h-9 flex-wrap items-center gap-1 rounded-md border bg-background px-2 py-1 focus-within:ring-1 focus-within:ring-ring">
        {tags.map((t) => (
          <span key={t} className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 font-mono text-[11px]">
            {t}
            <button type="button" onClick={() => onChange(tags.filter((x) => x !== t))} aria-label={`Remove ${t}`}>
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        <input
          id={id}
          value={draft}
          placeholder={tags.length ? '' : (field.placeholder ?? 'Type and press Enter')}
          className="min-w-[80px] flex-1 bg-transparent py-1 text-xs outline-none"
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault();
              commit();
            } else if (e.key === 'Backspace' && !draft && tags.length) {
              onChange(tags.slice(0, -1));
            }
          }}
        />
      </div>
      <FieldHelp field={field} error={requiredError(field, tags)} />
    </div>
  );
}

type Row = { id: number; key: string; value: string };

function toRows(value: unknown): Row[] {
  let obj: unknown = value;
  if (typeof value === 'string') {
    try {
      obj = JSON.parse(value);
    } catch {
      obj = {};
    }
  }
  if (Array.isArray(obj)) {
    return obj
      .filter(isObj)
      .map((r, i) => ({ id: i, key: String(r.key ?? r.name ?? ''), value: String(r.value ?? '') }));
  }
  if (!isObj(obj)) return [];
  return Object.entries(obj).map(([k, v], i) => ({
    id: i,
    key: k,
    value: typeof v === 'string' ? v : JSON.stringify(v),
  }));
}

function KeyValueField({ field, value, onChange, id }: FieldProps): React.JSX.Element {
  // Local rows allow empty / duplicate keys while editing; the emitted value is a clean object.
  const [rows, setRows] = React.useState<Row[]>(() => toRows(value));
  const nextId = React.useRef(rows.length);

  const emit = (next: Row[]): void => {
    setRows(next);
    const obj: Record<string, string> = {};
    for (const r of next) if (r.key.trim()) obj[r.key.trim()] = r.value;
    onChange(obj);
  };

  const dupKeys = new Set(
    rows.map((r) => r.key.trim()).filter((k, i, all) => k && all.indexOf(k) !== i),
  );

  return (
    <div className="space-y-1.5">
      <FieldLabel field={field} />
      {field.description && <p className="text-[11px] text-muted-foreground">{field.description}</p>}
      {rows.map((row, i) => (
        <div key={row.id} className="flex items-center gap-1.5">
          <Input
            id={i === 0 ? id : undefined}
            value={row.key}
            placeholder="Key"
            className={cn('h-8 font-mono text-xs', dupKeys.has(row.key.trim()) && 'border-destructive')}
            onChange={(e) => emit(rows.map((r) => (r.id === row.id ? { ...r, key: e.target.value } : r)))}
          />
          <Input
            value={row.value}
            placeholder="Value"
            className="h-8 text-xs"
            onChange={(e) => emit(rows.map((r) => (r.id === row.id ? { ...r, value: e.target.value } : r)))}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0 text-destructive"
            onClick={() => emit(rows.filter((r) => r.id !== row.id))}
            title="Remove"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-8 w-full gap-1.5 text-xs"
        onClick={() => {
          nextId.current += 1;
          setRows([...rows, { id: nextId.current, key: '', value: '' }]);
        }}
      >
        <Plus className="h-3.5 w-3.5" /> Add Entry
      </Button>
      {dupKeys.size > 0 && <p className="text-[11px] text-destructive">Duplicate keys: only the last value is kept.</p>}
      {field.required && rows.every((r) => !r.key.trim()) && (
        <p className="text-[11px] text-destructive">{field.label} is required</p>
      )}
    </div>
  );
}
