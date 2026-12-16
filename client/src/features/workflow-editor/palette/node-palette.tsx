import * as React from 'react';
import * as LucideIcons from 'lucide-react';
import {
  Search,
  ChevronDown,
  ChevronRight,
  GripVertical,
  PanelLeftClose,
} from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { NODE_TYPES_LIST } from '@/features/workflow-editor/nodes/node-registry';
import { useEditorStore } from '@/features/workflow-editor/store/editor-store';
import {
  NODE_CATEGORIES,
  buildDefaultConfig,
  type NodeChannel,
  type NodeTypeDefinition,
} from '@workflow-builder/shared';
import { cn } from '@/lib/utils';

const CATEGORIES = NODE_CATEGORIES.filter((c) => c.id !== 'legacy');

type ChannelFilter = 'all' | NodeChannel;
const CHANNEL_FILTERS: Array<{ id: ChannelFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'message', label: 'Message' },
  { id: 'voice', label: 'Voice' },
];

export function NodePalette(): React.JSX.Element {
  const isPaletteOpen = useEditorStore((state) => state.isPaletteOpen);
  const togglePalette = useEditorStore((state) => state.togglePalette);

  const [search, setSearch] = React.useState('');
  const [channel, setChannel] = React.useState<ChannelFilter>('all');
  const [collapsedCategories, setCollapsedCategories] = React.useState<Record<string, boolean>>({});

  const toggleCategory = (catId: string): void => {
    setCollapsedCategories((prev) => ({
      ...prev,
      [catId]: !prev[catId],
    }));
  };

  const filteredNodes = React.useMemo(() => {
    const byChannel =
      channel === 'all'
        ? NODE_TYPES_LIST
        : NODE_TYPES_LIST.filter((node) => !node.channels || node.channels.includes(channel));
    if (!search.trim()) return byChannel;
    const q = search.toLowerCase();
    return byChannel.filter(
      (node) =>
        node.label.toLowerCase().includes(q) ||
        node.description.toLowerCase().includes(q) ||
        node.type.toLowerCase().includes(q)
    );
  }, [search, channel]);

  const onDragStart = (
    event: React.DragEvent<HTMLDivElement>,
    nodeDef: NodeTypeDefinition
  ): void => {
    event.dataTransfer.setData('application/reactflow/type', nodeDef.type);
    event.dataTransfer.setData(
      'application/reactflow/data',
      JSON.stringify({
        label: nodeDef.label,
        type: nodeDef.type,
        icon: nodeDef.icon,
        description: nodeDef.description,
        config: buildDefaultConfig(nodeDef.fields),
      })
    );
    event.dataTransfer.effectAllowed = 'move';
  };

  if (!isPaletteOpen) return <></>;

  return (
    <aside className="relative flex h-full w-72 flex-col border-r bg-card shadow-sm z-10 transition-all duration-300">
      {/* Header */}
      <div className="flex h-14 items-center justify-between border-b px-4">
        <div>
          <h2 className="text-sm font-semibold">Node Palette</h2>
          <p className="text-xs text-muted-foreground">Drag nodes to canvas</p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 text-muted-foreground"
          onClick={togglePalette}
          title="Close palette"
        >
          <PanelLeftClose className="h-4 w-4" />
        </Button>
      </div>

      {/* Search */}
      <div className="p-3 border-b">
        <div className="relative">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search nodes..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-9 pl-8 text-xs bg-muted/30"
          />
        </div>
        <div className="mt-2 grid grid-cols-3 gap-1 rounded-md bg-muted/40 p-0.5" role="tablist" aria-label="Channel">
          {CHANNEL_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={channel === f.id}
              onClick={() => setChannel(f.id)}
              className={cn(
                'rounded px-2 py-1 text-[11px] font-medium transition-colors',
                channel === f.id ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
        <p className="mt-2 text-[10px] text-muted-foreground">{filteredNodes.length} nodes</p>
      </div>

      {/* Categories and List */}
      <ScrollArea className="flex-1 p-3">
        <div className="space-y-4">
          {CATEGORIES.map((cat) => {
            const nodesInCat = filteredNodes.filter((n) => n.category === cat.id);
            if (nodesInCat.length === 0) return null;

            const isCollapsed = collapsedCategories[cat.id];

            return (
              <div key={cat.id} className="space-y-1.5">
                <button
                  type="button"
                  onClick={() => toggleCategory(cat.id)}
                  className="flex w-full items-center justify-between rounded px-2 py-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground hover:bg-muted/50"
                >
                  <span className="flex items-center gap-1.5">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: cat.color }}
                    />
                    {cat.label} ({nodesInCat.length})
                  </span>
                  {isCollapsed ? (
                    <ChevronRight className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </button>

                {!isCollapsed && (
                  <div className="space-y-2 pt-1">
                    {nodesInCat.map((node) => {
                      const IconComponent =
                        ((LucideIcons as unknown as Record<
                          string,
                          React.ComponentType<{ className?: string }>
                        >)[node.icon]) || LucideIcons.Box;

                      return (
                        <div
                          key={node.type}
                          draggable
                          onDragStart={(e) => onDragStart(e, node)}
                          className={cn(
                            'group flex cursor-grab items-start gap-2.5 rounded-lg border border-border/80 bg-background p-2.5 shadow-sm transition-all hover:border-primary/50 hover:shadow active:cursor-grabbing'
                          )}
                        >
                          <GripVertical className="mt-1 h-3.5 w-3.5 text-muted-foreground/40 group-hover:text-muted-foreground" />

                          <div
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-white shadow-sm"
                            style={{ backgroundColor: node.color }}
                          >
                            <IconComponent className="h-3.5 w-3.5" />
                          </div>

                          <div className="flex-1 overflow-hidden">
                            <p className="truncate text-xs font-semibold leading-snug text-foreground">
                              {node.label}
                            </p>
                            <p className="line-clamp-2 text-[11px] leading-tight text-muted-foreground">
                              {node.description}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </ScrollArea>
    </aside>
  );
}
