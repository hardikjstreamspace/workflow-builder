import * as React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  MoreVertical,
  Edit2,
  Copy,
  Trash2,
  Power,
  GitCommit,
  Clock,
  Tag,
} from 'lucide-react';
import type { Workflow, WorkflowStatus } from '@workflow-builder/shared';
import { Card, CardContent, CardFooter, CardHeader } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { formatRelativeTime } from '@/lib/utils';
import {
  useDuplicateWorkflow,
  useToggleStatus,
} from '@/features/workflows/hooks/use-workflows';
import { DeleteWorkflowDialog } from '@/features/workflows/components/delete-workflow-dialog';

export interface WorkflowCardProps {
  workflow: Workflow;
}

export function WorkflowCard({ workflow }: WorkflowCardProps): React.JSX.Element {
  const navigate = useNavigate();
  const duplicateMutation = useDuplicateWorkflow();
  const toggleStatusMutation = useToggleStatus();
  const [deleteDialogOpen, setDeleteDialogOpen] = React.useState(false);

  const getStatusBadgeVariant = (status: WorkflowStatus): 'success' | 'secondary' | 'outline' => {
    switch (status) {
      case 'active':
        return 'success';
      case 'inactive':
        return 'secondary';
      case 'draft':
      default:
        return 'outline';
    }
  };

  const handleDuplicate = async (e: React.MouseEvent): Promise<void> => {
    e.stopPropagation();
    await duplicateMutation.mutateAsync(workflow.id);
  };

  const handleToggleStatus = async (e: React.MouseEvent): Promise<void> => {
    e.stopPropagation();
    const nextStatus: WorkflowStatus =
      workflow.status === 'active' ? 'inactive' : 'active';
    await toggleStatusMutation.mutateAsync({
      id: workflow.id,
      status: nextStatus,
    });
  };

  return (
    <>
      <Card
        className="group relative flex flex-col justify-between overflow-hidden transition-all hover:shadow-md hover:border-primary/50 cursor-pointer"
        onClick={() => navigate(`/workflows/${workflow.id}/edit`)}
      >
        <CardHeader className="p-5 pb-3">
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Badge variant={getStatusBadgeVariant(workflow.status)}>
                  {workflow.status}
                </Badge>
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  <GitCommit className="h-3 w-3" /> v{workflow.version || 1}
                </span>
              </div>
              <h3 className="font-semibold text-lg leading-snug group-hover:text-primary transition-colors line-clamp-1">
                {workflow.name}
              </h3>
            </div>

            <DropdownMenu>
              <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 text-muted-foreground hover:text-foreground"
                >
                  <MoreVertical className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
                <DropdownMenuItem onClick={() => navigate(`/workflows/${workflow.id}/edit`)}>
                  <Edit2 className="mr-2 h-4 w-4" />
                  <span>Edit Workflow</span>
                </DropdownMenuItem>
                <DropdownMenuItem onClick={handleDuplicate} disabled={duplicateMutation.isPending}>
                  <Copy className="mr-2 h-4 w-4" />
                  <span>Duplicate</span>
                </DropdownMenuItem>
                <DropdownMenuItem onClick={handleToggleStatus} disabled={toggleStatusMutation.isPending}>
                  <Power className="mr-2 h-4 w-4" />
                  <span>
                    {workflow.status === 'active' ? 'Set as Inactive' : 'Activate'}
                  </span>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  destructive
                  onClick={() => setDeleteDialogOpen(true)}
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  <span>Delete</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </CardHeader>

        <CardContent className="p-5 pt-0 flex-1">
          <p className="text-sm text-muted-foreground line-clamp-2 min-h-[2.5rem]">
            {workflow.description || 'No description provided.'}
          </p>

          {/* Tags */}
          {workflow.tags && workflow.tags.length > 0 && (
            <div className="mt-4 flex flex-wrap gap-1.5">
              {workflow.tags.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center gap-1 rounded bg-secondary px-2 py-0.5 text-[11px] font-medium text-secondary-foreground"
                >
                  <Tag className="h-2.5 w-2.5 text-muted-foreground" />
                  {tag}
                </span>
              ))}
            </div>
          )}
        </CardContent>

        <CardFooter className="p-5 pt-3 border-t bg-muted/10 flex items-center justify-between text-xs text-muted-foreground">
          <div className="flex items-center gap-1">
            <Clock className="h-3.5 w-3.5" />
            <span>Updated {formatRelativeTime(workflow.updatedAt)}</span>
          </div>
          <div>
            <span>{(workflow.nodes && workflow.nodes.length) || 0} nodes</span>
          </div>
        </CardFooter>
      </Card>

      <DeleteWorkflowDialog
        workflowId={workflow.id}
        workflowName={workflow.name}
        open={deleteDialogOpen}
        onOpenChange={setDeleteDialogOpen}
      />
    </>
  );
}
