import { RefreshCw } from 'lucide-react';
import React from 'react';
import type { PlannedScene } from '../types/studio';

interface TimelineTrackProps {
  scenes: PlannedScene[];
  totalDuration: number;
  activeSceneIndex: number;
  isRendering: boolean;
  onSelectScene: (index: number) => void;
  onRegenerateScene: (sceneId: string) => void;
}

export const TimelineTrack: React.FC<TimelineTrackProps> = ({
  scenes,
  totalDuration,
  activeSceneIndex,
  isRendering,
  onSelectScene,
  onRegenerateScene,
}) => {
  if (scenes.length === 0) return null;

  const safeTotal = Math.max(1, totalDuration);

  return (
    <div className="border-t border-[#242833] bg-[#0D0F14] px-5 py-4">
      <div className="mb-3 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2 text-xs text-zinc-400">
          <span className="font-semibold text-zinc-200">Linha do Tempo</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">{scenes.length} segmentos</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">{totalDuration}s total</span>
        </div>

        <div className="text-xs text-zinc-500">
          Clique em qualquer bloco para pré-visualizar ou regenerar
        </div>
      </div>

      <div className="flex w-full gap-1.5 overflow-x-auto pb-1">
        {scenes.map((scene, idx) => {
          const widthPct = Math.max(8, (scene.duration / safeTotal) * 100);
          const isSelected = idx === activeSceneIndex;

          let statusText = 'Na fila';
          let statusColor = 'text-zinc-500';
          if (scene.status === 'generating') {
            statusText = 'Renderizando';
            statusColor = 'text-blue-400';
          } else if (scene.status === 'completed') {
            statusText = 'Pronto';
            statusColor = 'text-emerald-400';
          } else if (scene.status === 'failed') {
            statusText = 'Erro';
            statusColor = 'text-red-400';
          }

          return (
            <div
              key={scene.id}
              style={{ width: `${widthPct}%`, minWidth: '140px' }}
              className={`group flex flex-col justify-between rounded-lg border p-2.5 text-left transition-colors ${
                isSelected
                  ? 'border-blue-500 bg-[#181B22]'
                  : 'border-[#242833] bg-[#111318] hover:border-[#353B4B]'
              }`}
            >
              <button
                type="button"
                onClick={() => onSelectScene(idx)}
                className="w-full text-left"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-semibold text-zinc-100">
                    {scene.index + 1}. {scene.title}
                  </span>
                  <span className="shrink-0 font-mono text-[11px] text-zinc-400 tabular-nums">
                    {scene.duration}s
                  </span>
                </div>

                <div className="mt-1 flex items-center gap-1.5 text-[11px] text-zinc-500">
                  <span className="font-mono tabular-nums">
                    {scene.startTime}s–{scene.endTime}s
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{scene.mode === 'extend' ? 'Extensão' : 'Base'}</span>
                  <span aria-hidden="true">·</span>
                  <span className={statusColor}>{statusText}</span>
                </div>
              </button>

              {(scene.status === 'completed' || scene.status === 'failed') && !isRendering && (
                <div className="mt-2 flex items-center justify-end border-t border-[#242833]/70 pt-1.5">
                  <button
                    type="button"
                    onClick={() => onRegenerateScene(scene.id)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-400 transition-colors hover:text-white"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Regenerar
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
