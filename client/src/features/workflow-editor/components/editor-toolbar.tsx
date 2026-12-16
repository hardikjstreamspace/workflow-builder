import * as React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Save,
  Undo2,
  Redo2,
  Download,
  Upload,
  Maximize2,
  Workflow as WorkflowIcon,
  CheckCircle2,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useEditorStore } from '@/features/workflow-editor/store/editor-store';
import type { WorkflowStatus } from '@workflow-builder/shared';
import { toast } from '@/components/ui/toast';
import { ExecutionControls } from '@/features/workflow-editor/components/execution-controls';

export interface EditorToolbarProps {
  onSave: () => Promise<unknown>;
  isSaving: boolean;
  onFitView?: () => void;
  onAutoLayout?: () => void;
}

export function EditorToolbar({
  onSave,
  isSaving,
  onFitView,
  onAutoLayout,
}: EditorToolbarProps): React.JSX.Element {
  const navigate = useNavigate();
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const workflowName = useEditorStore((state) => state.workflowName);
  const workflowStatus = useEditorStore((state) => state.workflowStatus);
  const isDirty = useEditorStore((state) => state.isDirty);
  const setMetadata = useEditorStore((state) => state.setMetadata);
  const nodes = useEditorStore((state) => state.nodes);
  const edges = useEditorStore((state) => state.edges);
  const undo = useEditorStore((state) => state.undo);
  const redo = useEditorStore((state) => state.redo);
  const canUndo = useEditorStore((state) => state.canUndo());
  const canRedo = useEditorStore((state) => state.canRedo());

  const handleNameChange = (e: React.ChangeEvent<HTMLInputElement>): void => {
    setMetadata({ name: e.target.value });
  };

  const handleStatusChange = (newStatus: string): void => {
    setMetadata({ status: newStatus as WorkflowStatus });
  };

  const handleExportJson = (): void => {
    const dataStr =
      'data:text/json;charset=utf-8,' +
      encodeURIComponent(
        JSON.stringify(
          {
            name: workflowName,
            status: workflowStatus,
            nodes,
            edges,
          },
          null,
          2
        )
      );
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', dataStr);
    downloadAnchor.setAttribute(
      'download',
      `${workflowName.toLowerCase().replace(/\s+/g, '-')}-workflow.json`
    );
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
    toast.success('Workflow configuration exported');
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>): void => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const content = event.target?.result as string;
        const parsed = JSON.parse(content);
        if (parsed.nodes && Array.isArray(parsed.nodes)) {
          // Import into store
          useEditorStore.setState((state) => {
            state.nodes = parsed.nodes;
            state.edges = parsed.edges || [];
            if (parsed.name) state.workflowName = parsed.name;
            if (parsed.status) state.workflowStatus = parsed.status;
            state.isDirty = true;
          });
          toast.success('Workflow configuration imported');
        } else {
          toast.error('Invalid workflow file format');
        }
      } catch {
        toast.error('Failed to parse JSON file');
      }
    };
    reader.readAsText(file);
    // Reset file input
    e.target.value = '';
  };

  return (
    <div className="flex h-14 w-full items-center justify-between border-b bg-card px-4 shadow-sm">
      {/* Left section: Back and Workflow Title */}
      <div className="flex items-center gap-3">
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 text-muted-foreground"
          onClick={() => navigate('/workflows')}
          title="Back to workflows"
        >
          <ArrowLeft className="h-4 w-4" />
        </Button>

        <div className="flex items-center gap-2">
          <Input
            value={workflowName}
            onChange={handleNameChange}
            placeholder="Workflow Name"
            className="h-8 w-48 sm:w-64 font-semibold text-sm border-transparent hover:border-input focus:border-input"
          />

          <Select value={workflowStatus} onValueChange={handleStatusChange}>
            <SelectTrigger className="h-7 w-[100px] text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="draft" className="text-xs">
                Draft
              </SelectItem>
              <SelectItem value="active" className="text-xs">
                Active
              </SelectItem>
              <SelectItem value="inactive" className="text-xs">
                Inactive
              </SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Saved status indicator */}
        <div className="hidden items-center gap-1.5 text-xs lg:flex">
          {isDirty ? (
            <span className="flex items-center gap-1 text-amber-500 font-medium">
              <AlertCircle className="h-3.5 w-3.5" />
              Unsaved changes
            </span>
          ) : (
            <span className="flex items-center gap-1 text-emerald-500 font-medium">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Saved
            </span>
          )}
        </div>
      </div>

      {/* Center/Right section: Actions */}
      <div className="flex items-center gap-1.5 sm:gap-2">
        {/* Undo/Redo */}
        <div className="hidden sm:flex items-center gap-1 border-r pr-2">
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            onClick={undo}
            disabled={!canUndo}
            title="Undo (Ctrl+Z)"
          >
            <Undo2 className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            onClick={redo}
            disabled={!canRedo}
            title="Redo (Ctrl+Y)"
          >
            <Redo2 className="h-4 w-4" />
          </Button>
        </div>

        {/* View Controls */}
        <div className="hidden md:flex items-center gap-1 border-r pr-2">
          {onAutoLayout && (
            <Button
              variant="ghost"
              size="sm"
              className="h-8 text-xs gap-1"
              onClick={onAutoLayout}
              title="Organize canvas layout"
            >
              <WorkflowIcon className="h-3.5 w-3.5" />
              <span>Auto-Layout</span>
            </Button>
          )}

          {onFitView && (
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={onFitView}
              title="Zoom to Fit"
            >
              <Maximize2 className="h-4 w-4" />
            </Button>
          )}
        </div>

        {/* Import/Export */}
        <div className="hidden lg:flex items-center gap-1 border-r pr-2">
          <input
            type="file"
            ref={fileInputRef}
            onChange={handleImportJson}
            accept=".json"
            className="hidden"
          />
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            onClick={() => fileInputRef.current?.click()}
            title="Import JSON"
          >
            <Upload className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            onClick={handleExportJson}
            title="Export JSON"
          >
            <Download className="h-4 w-4" />
          </Button>
        </div>

        <ExecutionControls />

        {/* Save Button */}
        <Button
          size="sm"
          className="h-8 gap-1.5 px-3"
          onClick={() => onSave()}
          disabled={isSaving}
        >
          {isSaving ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Saving...</span>
            </>
          ) : (
            <>
              <Save className="h-3.5 w-3.5" />
              <span>Save</span>
            </>
          )}
        </Button>
      </div>
    </div>
  );
}
