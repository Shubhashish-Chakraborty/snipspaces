import type { SessionUser } from '@snipspaces/shared/api-types';
import { useEffect, useRef } from 'react';
import {
  Group,
  Panel,
  Separator,
  useDefaultLayout,
  type PanelImperativeHandle,
} from 'react-resizable-panels';
import { DialogHost } from '@/components/dialogs/DialogHost';
import { Toaster } from '@/components/Toaster';
import { EditorGroup } from '@/features/editor/EditorGroup';
import { PaletteHost } from '@/features/palette/PaletteHost';
import { useGlobalShortcuts } from '@/features/shortcuts';
import { usePageTitle } from '@/features/use-page-title';
import { engine } from '@/lib/sync/instance';
import { useSettingsStore } from '@/stores/settings';
import { useTabs } from '@/stores/tabs';
import { useWorkbenchStore } from '@/stores/workbench';
import { ActivityBar } from './ActivityBar';
import { Banners } from './Banners';
import { SideBar } from './SideBar';
import { StatusBar } from './StatusBar';

export function Workbench({ user }: { user: SessionUser }) {
  const sidebarVisible = useWorkbenchStore((s) => s.sidebarVisible);
  const setSidebarVisible = useWorkbenchStore((s) => s.setSidebarVisible);
  const sidebarRef = useRef<PanelImperativeHandle | null>(null);
  const layout = useDefaultLayout({ id: 'snipspaces.workbench', storage: localStorage });
  useGlobalShortcuts();
  usePageTitle();
  const uiFontSize = useSettingsStore((s) => s.settings.uiFontSize);
  const uiFontFamily = useSettingsStore((s) => s.settings.uiFontFamily);

  useEffect(() => {
    // Set through the CSSOM (not a style attribute), so no user text is parsed as CSS rules.
    document.documentElement.style.setProperty('--ui-font-size', `${uiFontSize}px`);
    document.documentElement.style.setProperty('--ui-font-family', uiFontFamily);
  }, [uiFontSize, uiFontFamily]);

  // Boot: restore tabs from IndexedDB, then revalidate in the background (stale-while-revalidate).
  useEffect(() => {
    const unsubscribe = engine.subscribe({
      gistReplaced: (from, to) => useTabs.getState().remapGist(from, to),
      gistRemoved: (id) => useTabs.getState().removeGist(id),
    });
    void useTabs
      .getState()
      .restore()
      .then(() => engine.start(user.login))
      .catch((error: unknown) => {
        engine.reportError(error);
      });
    return () => {
      unsubscribe();
      engine.stop();
    };
  }, [user.login]);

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
            <div className="flex h-full flex-col">
              <Banners />
              <div className="min-h-0 flex-1">
                <EditorGroup />
              </div>
            </div>
          </Panel>
        </Group>
      </div>
      <StatusBar />
      <PaletteHost />
      <DialogHost />
      <Toaster />
    </div>
  );
}
