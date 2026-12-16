import * as React from 'react';
import * as LucideIcons from 'lucide-react';
import { X, Trash2, Settings, Sliders, AlertTriangle, CheckCircle2, Play, Loader2, LogIn, LogOut } from 'lucide-react';
import {
  ERROR_HANDLING_FIELDS,
  NODE_CATEGORIES,
  getErrorStrategy,
  getOutputHandles,
  supportsErrorHandling,
  validateNodeConfig,
} from '@workflow-builder/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useEditorStore } from '@/features/workflow-editor/store/editor-store';
import { getNodeDefinition } from '@/features/workflow-editor/nodes/node-registry';
import { DynamicForm } from '@/features/workflow-editor/config-panel/dynamic-form';
import { useExecutionStore } from '@/features/workflow-editor/store/execution-store';
import { NodeInputPanel, NodeOutputPanel } from '@/features/workflow-editor/execution/node-io-panels';

export function ConfigPanel(): React.JSX.Element | null {
  const isConfigPanelOpen = useEditorStore((state) => state.isConfigPanelOpen);
  const selectedNodeId = useEditorStore((state) => state.selectedNodeId);
  const nodes = useEditorStore((state) => state.nodes);
  const updateNodeData = useEditorStore((state) => state.updateNodeData);
  const removeNode = useEditorStore((state) => state.removeNode);
  const setSelectedNode = useEditorStore((state) => state.setSelectedNode);
  const runNode = useExecutionStore((state) => state.runNode);
  const isRunning = useExecutionStore((state) => state.isRunning);
  const runningNodeId = useExecutionStore((state) => state.runningNodeId);
  const [tab, setTab] = React.useState('parameters');

  const selectedNode = React.useMemo(() => {
    return nodes.find((n) => n.id === selectedNodeId) || null;
  }, [nodes, selectedNodeId]);

  if (!isConfigPanelOpen || !selectedNode) {
    return null;
  }

  const definition = getNodeDefinition(selectedNode.data.type);
  const IconComponent =
    ((LucideIcons as unknown as Record<
      string,
      React.ComponentType<{ className?: string }>
    >)[selectedNode.data.icon || definition.icon]) || LucideIcons.Box;

  const handleLabelChange = (e: React.ChangeEvent<HTMLInputElement>): void => {
    updateNodeData(selectedNode.id, { label: e.target.value });
  };

  const handleDescriptionChange = (e: React.ChangeEvent<HTMLTextAreaElement>): void => {
    updateNodeData(selectedNode.id, { description: e.target.value });
  };

  const config = selectedNode.data.config || {};
  const errors = validateNodeConfig(definition, config);
  const handles = getOutputHandles(definition, config);
  const categoryLabel = NODE_CATEGORIES.find((c) => c.id === definition.category)?.label ?? definition.category;
  const canHandleErrors = supportsErrorHandling(definition);
  const retryConfig = (config.retry_config as Record<string, unknown> | undefined) ?? {};
  const errorHandlingValue = {
    error_strategy: getErrorStrategy(definition, config),
    retry_config: { retry_enabled: false, max_retries: 3, retry_interval: 1000, ...retryConfig },
  };

  const handleConfigChange = (newConfig: Record<string, unknown>): void => {
    updateNodeData(selectedNode.id, { config: newConfig });
  };

  const handleErrorHandlingChange = (next: Record<string, unknown>): void => {
    updateNodeData(selectedNode.id, { config: { ...config, ...next } });
  };

  const handleDelete = (): void => {
    removeNode(selectedNode.id);
  };

  return (
    <aside className="relative flex h-full w-80 md:w-[440px] flex-col border-l bg-card shadow-lg z-10 animate-slide-in-right">
      {/* Header */}
      <div className="flex h-14 items-center justify-between border-b px-4">
        <div className="flex items-center gap-2.5 overflow-hidden">
          <div
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-white shadow-sm"
            style={{ backgroundColor: definition.color }}
          >
            <IconComponent className="h-4 w-4" />
          </div>
          <div className="overflow-hidden">
            <h2 className="truncate text-sm font-semibold">{selectedNode.data.label}</h2>
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-mono">
              ID: {selectedNode.id}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <Button
            size="sm"
            className="h-8 gap-1.5 px-2.5 text-xs"
            disabled={isRunning}
            onClick={async () => {
              const res = await runNode(selectedNode.id);
              if (res) setTab('output');
            }}
            title="Run this node, plus the upstream nodes it needs"
          >
            {runningNodeId === selectedNode.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            Execute step
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-destructive hover:bg-destructive/10"
            onClick={handleDelete}
            title="Delete node"
          >
            <Trash2 className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-muted-foreground"
            onClick={() => setSelectedNode(null)}
            title="Close panel"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Tabs */}
      <Tabs value={tab} onValueChange={setTab} className="flex flex-1 flex-col overflow-hidden">
        <div className="px-4 pt-3 border-b pb-2">
          <TabsList className="grid w-full grid-cols-4">
            <TabsTrigger value="input" className="gap-1.5 text-xs">
              <LogIn className="h-3.5 w-3.5" />
              <span>Input</span>
            </TabsTrigger>
            <TabsTrigger value="parameters" className="gap-1.5 text-xs">
              <Sliders className="h-3.5 w-3.5" />
              <span>Params</span>
            </TabsTrigger>
            <TabsTrigger value="output" className="gap-1.5 text-xs">
              <LogOut className="h-3.5 w-3.5" />
              <span>Output</span>
            </TabsTrigger>
            <TabsTrigger value="settings" className="gap-1.5 text-xs">
              <Settings className="h-3.5 w-3.5" />
              <span>General</span>
            </TabsTrigger>
          </TabsList>
        </div>

        <ScrollArea className="flex-1 p-4">
          <TabsContent value="parameters" className="m-0 space-y-4">
            {definition.fields.length > 0 &&
              (errors.length > 0 ? (
                <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-[11px] text-amber-700 dark:text-amber-300">
                  <div className="mb-1 flex items-center gap-1.5 font-semibold">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    {errors.length} issue{errors.length > 1 ? 's' : ''} to fix
                  </div>
                  <ul className="list-disc space-y-0.5 pl-5">
                    {errors.map((err) => (
                      <li key={err}>{err}</li>
                    ))}
                  </ul>
                </div>
              ) : (
                <div className="flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 p-2 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Configuration is valid
                </div>
              ))}
            <DynamicForm
              key={selectedNode.id}
              fields={definition.fields}
              value={config}
              onChange={handleConfigChange}
              idPrefix={selectedNode.id}
            />
          </TabsContent>

          <TabsContent value="settings" className="m-0 space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="node-label" className="text-xs font-semibold">
                Node Display Label
              </Label>
              <Input
                id="node-label"
                value={selectedNode.data.label}
                onChange={handleLabelChange}
                className="h-9 text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="node-desc" className="text-xs font-semibold">
                Notes / Subtitle
              </Label>
              <Textarea
                id="node-desc"
                placeholder="Optional description shown on node canvas card"
                value={selectedNode.data.description || ''}
                onChange={handleDescriptionChange}
                rows={3}
                className="text-xs"
              />
            </div>

            <div className="rounded-lg border bg-muted/30 p-3 space-y-2 text-xs">
              <span className="font-semibold text-muted-foreground">Type Info</span>
              <div className="flex justify-between text-muted-foreground">
                <span>Category:</span>
                <span className="font-medium text-foreground">{categoryLabel}</span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>Inputs / Outputs:</span>
                <span className="font-medium text-foreground">
                  {definition.inputs} in / {handles.length} out
                </span>
              </div>
              {definition.channels && (
                <div className="flex justify-between text-muted-foreground">
                  <span>Channels:</span>
                  <span className="font-medium capitalize text-foreground">{definition.channels.join(', ')}</span>
                </div>
              )}
              <div className="flex justify-between text-muted-foreground">
                <span>Type:</span>
                <span className="font-mono text-foreground">{definition.type}</span>
              </div>
            </div>

            <div className="space-y-2">
              <Label className="text-xs font-semibold">Output Branches</Label>
              {handles.length === 0 ? (
                <p className="text-xs text-muted-foreground">This node ends the flow and has no outputs.</p>
              ) : (
                <ul className="space-y-1">
                  {handles.map((h, i) => (
                    <li
                      key={h.id ?? `default-${i}`}
                      className="flex items-center justify-between rounded-md border px-2.5 py-1.5 text-xs"
                    >
                      <span className={h.variant === 'error' ? 'text-amber-600' : ''}>{h.label || 'Next'}</span>
                      <span className="font-mono text-[10px] text-muted-foreground">{h.id ?? 'default'}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {canHandleErrors && (
              <div className="space-y-2">
                <Label className="text-xs font-semibold">Error Handling</Label>
                <DynamicForm
                  key={`${selectedNode.id}-errors`}
                  fields={ERROR_HANDLING_FIELDS}
                  value={errorHandlingValue}
                  onChange={handleErrorHandlingChange}
                  idPrefix={`${selectedNode.id}-err`}
                />
              </div>
            )}
          </TabsContent>

          <TabsContent value="input" className="m-0">
            <NodeInputPanel nodeId={selectedNode.id} />
          </TabsContent>

          <TabsContent value="output" className="m-0">
            <NodeOutputPanel nodeId={selectedNode.id} />
          </TabsContent>
        </ScrollArea>
      </Tabs>
    </aside>
  );
}
