import type { SessionUser } from '@gistory/shared/api-types';
import { useEffect, useRef } from 'react';
import {
  Group,
  Panel,
  Separator,
  useDefaultLayout,
  type PanelImperativeHandle,
} from 'react-resizable-panels';
import { useWorkbenchStore } from '@/stores/workbench';
import { ActivityBar } from './ActivityBar';
import { EditorArea } from './EditorArea';
import { SideBar } from './SideBar';
import { StatusBar } from './StatusBar';

export function Workbench({ user }: { user: SessionUser }) {
  const sidebarVisible = useWorkbenchStore((s) => s.sidebarVisible);
  const setSidebarVisible = useWorkbenchStore((s) => s.setSidebarVisible);
  const sidebarRef = useRef<PanelImperativeHandle | null>(null);
  const layout = useDefaultLayout({ id: 'gistory.workbench', storage: localStorage });

  useEffect(() => {
    const panel = sidebarRef.current;
    if (!panel) return;
    if (sidebarVisible && panel.isCollapsed()) panel.expand();
    if (!sidebarVisible && !panel.isCollapsed()) panel.collapse();
  }, [sidebarVisible]);

  return (
    <div className="flex h-full flex-col">
      <div className="flex min-h-0 flex-1">
        <ActivityBar user={user} />
        <Group orientation="horizontal" className="min-w-0 flex-1" {...layout}>
          <Panel
            id="sidebar"
            panelRef={sidebarRef}
            defaultSize={300}
            minSize={170}
            collapsible
            onResize={(size) => {
              const collapsed = size.inPixels === 0;
              if (collapsed === sidebarVisible) setSidebarVisible(!collapsed);
            }}
          >
            <SideBar />
          </Panel>
          <Separator className="w-px bg-border outline-none hover:bg-focus focus-visible:bg-focus data-[separator=active]:bg-focus" />
          <Panel id="editor" minSize={300}>
            <EditorArea />
          </Panel>
        </Group>
      </div>
      <StatusBar user={user} />
    </div>
  );
}
