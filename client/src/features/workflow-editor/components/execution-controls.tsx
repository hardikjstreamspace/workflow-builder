import * as React from 'react';
import { Eraser, FlaskConical, History, Loader2, Play } from 'lucide-react';
import type { ExecutionSummary } from '@workflow-builder/shared';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/components/ui/toast';
import { cn } from '@/lib/utils';
import { executionsApi } from '@/api/executions';
import { useEditorStore } from '@/features/workflow-editor/store/editor-store';
import { useExecutionStore } from '@/features/workflow-editor/store/execution-store';

function timeAgo(iso: string): string {
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return new Date(iso).toLocaleDateString();
}

export function ExecutionControls(): React.JSX.Element {
  const workflowId = useEditorStore((s) => s.workflowId);
  const nodes = useEditorStore((s) => s.nodes);
  const isRunning = useExecutionStore((s) => s.isRunning);
  const runningNodeId = useExecutionStore((s) => s.runningNodeId);
  const runWorkflow = useExecutionStore((s) => s.runWorkflow);
  const hasResults = useExecutionStore((s) => Object.keys(s.runData).length > 0);
  const clear = useExecutionStore((s) => s.clear);
  const showExecution = useExecutionStore((s) => s.showExecution);
  const triggerDataText = useExecutionStore((s) => s.triggerDataText);
  const setTriggerDataText = useExecutionStore((s) => s.setTriggerDataText);

  const [testOpen, setTestOpen] = React.useState(false);
  const [draft, setDraft] = React.useState(triggerDataText);
  const [draftError, setDraftError] = React.useState<string | null>(null);
  const [history, setHistory] = React.useState<ExecutionSummary[] | null>(null);
  const saved = Boolean(workflowId && workflowId !== 'new');

  const loadHistory = async (): Promise<void> => {
    if (!saved || !workflowId) return;
    setHistory(null);
    try {
      setHistory(await executionsApi.list(workflowId));
    } catch {
      setHistory([]);
      toast.error('Could not load executions');
    }
  };

  const openExecution = async (id: string): Promise<void> => {
    try {
      showExecution(await executionsApi.get(id));
      toast.success('Execution loaded onto the canvas');
    } catch {
      toast.error('Could not load the execution');
    }
  };

  return (
    <div className="flex items-center gap-1 border-r pr-2">
      <Button
        size="sm"
        variant="default"
        className="h-8 gap-1.5 bg-emerald-600 px-3 text-xs hover:bg-emerald-700"
        disabled={isRunning || nodes.length === 0}
        onClick={() => void runWorkflow()}
        title="Run the whole workflow from its trigger with the test data"
      >
        {isRunning && runningNodeId === null ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
        <span className="hidden sm:inline">Execute workflow</span>
      </Button>

      <Button
        variant="ghost"
        size="icon"
        className="h-8 w-8"
        title="Test data for the trigger"
        onClick={() => {
          setDraft(triggerDataText);
          setDraftError(null);
          setTestOpen(true);
        }}
      >
        <FlaskConical className="h-4 w-4" />
      </Button>

      <DropdownMenu onOpenChange={(open) => open && void loadHistory()}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="h-8 w-8" title={saved ? 'Executions' : 'Save the workflow to keep execution history'}>
            <History className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72">
          <DropdownMenuLabel className="text-xs">Recent executions</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {!saved ? (
            <p className="px-2 py-3 text-xs text-muted-foreground">Save the workflow first: runs of saved workflows are kept here.</p>
          ) : history === null ? (
            <p className="flex items-center gap-2 px-2 py-3 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading…
            </p>
          ) : history.length === 0 ? (
            <p className="px-2 py-3 text-xs text-muted-foreground">No executions yet.</p>
          ) : (
            history.map((h) => (
              <DropdownMenuItem key={h.id} className="flex flex-col items-start gap-0.5 text-xs" onSelect={() => void openExecution(h.id)}>
                <div className="flex w-full items-center justify-between">
                  <span
                    className={cn(
                      'font-medium',
                      h.status === 'success' ? 'text-emerald-600' : h.status === 'waiting' ? 'text-sky-600' : 'text-destructive',
                    )}
                  >
                    {h.status === 'success' ? 'Succeeded' : h.status === 'waiting' ? 'Waiting for input' : 'Failed'}
                  </span>
                  <span className="text-muted-foreground">{timeAgo(h.startedAt)}</span>
                </div>
                <span className="text-[11px] text-muted-foreground">
                  {h.mode === 'node' ? `Step: ${nodes.find((n) => n.id === h.destinationNodeId)?.data.label ?? h.destinationNodeId}` : 'Workflow'} ·{' '}
                  {h.nodeCount} node(s) · {Math.max(0, new Date(h.finishedAt).getTime() - new Date(h.startedAt).getTime())} ms
                </span>
                {h.error && <span className="line-clamp-1 text-[11px] text-destructive">{h.error.message}</span>}
              </DropdownMenuItem>
            ))
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      {hasResults && (
        <Button variant="ghost" size="icon" className="h-8 w-8" title="Clear execution results" onClick={clear} disabled={isRunning}>
          <Eraser className="h-4 w-4" />
        </Button>
      )}

      <Dialog open={testOpen} onOpenChange={setTestOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Test data</DialogTitle>
            <DialogDescription>
              JSON given to the trigger node. Read it with <code>{'{{ $json.field }}'}</code> or <code>{'{{#start.field#}}'}</code>;{' '}
              <code>query</code> is also <code>{'{{#sys.query#}}'}</code>. Add <code>"__now"</code> (ISO time) to test business hours.
            </DialogDescription>
          </DialogHeader>
          <Textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={12} className="font-mono text-xs" spellCheck={false} />
          {draftError && <p className="text-xs text-destructive">{draftError}</p>}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setTestOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                try {
                  const v = draft.trim() ? JSON.parse(draft) : {};
                  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error('Must be a JSON object');
                  setTriggerDataText(draft);
                  setTestOpen(false);
                } catch (e) {
                  setDraftError((e as Error).message);
                }
              }}
            >
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
