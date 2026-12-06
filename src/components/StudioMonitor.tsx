import {
  AlertTriangle,
  Download,
  Film,
  Maximize2,
  Pause,
  Play,
  Plus,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import type { AspectRatio, PlannedScene, RenderJob } from '../types/studio';
import { exportMergedVideo, formatTimecode } from '../utils/videoExporter';

interface StudioMonitorProps {
  job: RenderJob | null;
  plannedPreviewScenes: PlannedScene[];
  aspectRatio: AspectRatio;
  requestedDuration: number;
  activeSceneIndex: number;
  onSelectScene: (idx: number) => void;
  onCancelRender: () => void;
  onExtendClip: (seconds: number) => void;
  isExtending: boolean;
}

export const StudioMonitor: React.FC<StudioMonitorProps> = ({
  job,
  plannedPreviewScenes,
  aspectRatio,
  requestedDuration,
  activeSceneIndex,
  onSelectScene,
  onCancelRender,
  onExtendClip,
  isExtending,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [localTime, setLocalTime] = useState(0);
  const [exportStatus, setExportStatus] = useState<{ active: boolean; pct: number; label: string }>({
    active: false,
    pct: 0,
    label: '',
  });
  const [exportError, setExportError] = useState<string | null>(null);

  const scenes = job?.scenes ?? plannedPreviewScenes;
  const activeScene = scenes[activeSceneIndex] ?? scenes[0];
  const completedScenes = scenes.filter((s) => s.status === 'completed' && s.videoUrl);
  const totalDuration = job?.requestedDuration ?? requestedDuration;
  const isRendering = job?.status === 'running' || job?.status === 'queued';

  const globalTime = (activeScene?.startTime ?? 0) + localTime;

  useEffect(() => {
    setLocalTime(0);
    if (videoRef.current && activeScene?.videoUrl && isPlaying) {
      void videoRef.current.play().catch(() => setIsPlaying(false));
    }
  }, [activeScene?.videoUrl, activeSceneIndex]);

  const togglePlay = () => {
    const vid = videoRef.current;
    if (!vid || !activeScene?.videoUrl) return;
    if (vid.paused) {
      void vid.play();
      setIsPlaying(true);
    } else {
      vid.pause();
      setIsPlaying(false);
    }
  };

  const handleVideoEnded = () => {
    const nextIdx = scenes.findIndex(
      (s, idx) => idx > activeSceneIndex && s.status === 'completed' && s.videoUrl,
    );
    if (nextIdx !== -1) {
      onSelectScene(nextIdx);
      setIsPlaying(true);
    } else {
      setIsPlaying(false);
    }
  };

  const handleGlobalScrub = (e: React.ChangeEvent<HTMLInputElement>) => {
    const targetSec = Number(e.target.value);
    const targetIdx = scenes.findIndex(
      (s) => targetSec >= s.startTime && targetSec <= s.endTime && s.videoUrl,
    );
    if (targetIdx !== -1) {
      const targetScene = scenes[targetIdx];
      onSelectScene(targetIdx);
      const offset = Math.max(0, targetSec - targetScene.startTime);
      setLocalTime(offset);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.currentTime = offset;
        }
      });
    }
  };

  const handleExportAll = async () => {
    setExportError(null);
    setExportStatus({ active: true, pct: 5, label: 'Iniciando exportação...' });
    try {
      const { blob, filename } = await exportMergedVideo(scenes, (pct, label) => {
        setExportStatus({ active: true, pct, label });
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Erro ao exportar vídeo.');
    } finally {
      setExportStatus({ active: false, pct: 0, label: '' });
    }
  };

  const handleFullscreen = () => {
    if (!containerRef.current) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else {
      void containerRef.current.requestFullscreen();
    }
  };

  return (
    <div ref={containerRef} className="flex flex-1 flex-col bg-[#090A0D]">
      {/* Monitor Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#242833] px-5 py-3">
        <div className="flex items-center gap-2 text-xs text-zinc-400">
          <span className="font-semibold text-zinc-100">Monitor de Saída</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">{job?.aspectRatio ?? aspectRatio}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">{job?.resolution ?? '720p'}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">{totalDuration}s</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">
            {completedScenes.length}/{scenes.length} prontas
          </span>
        </div>

        <div className="flex items-center gap-2">
          {isRendering && (
            <button
              type="button"
              onClick={onCancelRender}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-300 transition-colors hover:bg-red-500/20"
            >
              <Square className="h-3.5 w-3.5" />
              Interromper
            </button>
          )}

          {job && completedScenes.length > 0 && !isRendering && (
            <>
              <button
                type="button"
                disabled={isExtending}
                onClick={() => onExtendClip(5)}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#242833] bg-[#111318] px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:border-[#353B4B] disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5 text-blue-400" />
                {isExtending ? 'Estendendo...' : 'Estender +5s'}
              </button>

              <button
                type="button"
                disabled={exportStatus.active}
                onClick={() => void handleExportAll()}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-500 disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                {exportStatus.active
                  ? `${exportStatus.pct}% ${exportStatus.label}`
                  : 'Exportar Vídeo'}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Center Video Canvas */}
      <div className="relative flex flex-1 items-center justify-center overflow-hidden p-6">
        <div
          className={`relative flex items-center justify-center overflow-hidden rounded-xl border border-[#242833] bg-[#0D0F14] ${
            (job?.aspectRatio ?? aspectRatio) === '9:16'
              ? 'aspect-[9/16] h-full max-h-[540px]'
              : 'aspect-video w-full max-w-4xl'
          }`}
        >
          {activeScene?.videoUrl ? (
            <video
              ref={videoRef}
              key={activeScene.videoUrl}
              src={activeScene.videoUrl}
              muted={isMuted}
              playsInline
              onTimeUpdate={(e) => setLocalTime(e.currentTarget.currentTime)}
              onEnded={handleVideoEnded}
              onPlay={() => setIsPlaying(true)}
              onPause={() => setIsPlaying(false)}
              className="h-full w-full object-contain bg-black"
            />
          ) : (
            <div className="flex max-w-md flex-col items-center px-6 text-center">
              {job?.status === 'failed' || activeScene?.status === 'failed' ? (
                <>
                  <AlertTriangle className="mb-3 h-9 w-9 text-amber-400" />
                  <h3 className="text-base font-semibold text-white">
                    Não foi possível concluir a renderização
                  </h3>
                  <p className="mt-2 text-xs leading-relaxed text-zinc-300">
                    {activeScene?.error || job?.error}
                  </p>
                  {(activeScene?.requiresPaidKey || job?.requiresPaidKey) && (
                    <p className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                      Abra <span className="font-semibold">Settings &gt; Secrets</span> no painel
                      do AI Studio e conecte uma chave <span className="font-mono">GEMINI_API_KEY</span>{' '}
                      com faturamento ativo para habilitar o motor de vídeo.
                    </p>
                  )}
                </>
              ) : isRendering ? (
                <>
                  <div className="mb-4 h-9 w-9 animate-spin rounded-full border-2 border-[#242833] border-t-blue-500" />
                  <h3 className="text-base font-semibold text-white">
                    Gerando cena {job.activeSceneIndex + 1} de {job.scenes.length}
                  </h3>
                  <p className="mt-1.5 font-mono text-xs text-zinc-400 tabular-nums">
                    {activeScene?.startTime}s – {activeScene?.endTime}s ({activeScene?.duration}s)
                  </p>
                  <p className="mt-2 text-xs text-zinc-500">
                    As cenas concluídas ficam disponíveis imediatamente para reprodução.
                  </p>
                </>
              ) : (
                <>
                  <Film className="mb-3 h-9 w-9 text-zinc-600" />
                  <h3 className="text-base font-semibold text-zinc-200">
                    Estúdio pronto para produção
                  </h3>
                  <p className="mt-2 text-xs leading-relaxed text-zinc-400">
                    Defina seu roteiro e a duração desejada ({requestedDuration}s em{' '}
                    {plannedPreviewScenes.length} segmento
                    {plannedPreviewScenes.length > 1 ? 's' : ''}) no inspetor à esquerda e clique
                    em <span className="font-medium text-zinc-200">Renderizar Vídeo</span>.
                  </p>
                </>
              )}
            </div>
          )}

          {/* Rendering progress bar when already playing earlier completed clips */}
          {isRendering && activeScene?.videoUrl && (
            <div className="absolute top-3 left-3 rounded-lg border border-[#242833] bg-[#090A0D]/90 px-3 py-1.5 text-xs text-zinc-200">
              Renderizando cena {job.activeSceneIndex + 1} de {job.scenes.length}
            </div>
          )}
        </div>
      </div>

      {exportError && (
        <div className="mx-5 mb-3 rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2 text-xs text-red-200">
          {exportError}
        </div>
      )}

      {/* Playback Transport Bar */}
      <div className="flex items-center gap-4 border-t border-[#242833] bg-[#111318] px-5 py-2.5">
        <button
          type="button"
          onClick={togglePlay}
          disabled={!activeScene?.videoUrl}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#181B22] text-zinc-100 transition-colors hover:bg-[#242833] disabled:opacity-40"
          aria-label={isPlaying ? 'Pausar vídeo' : 'Reproduzir vídeo'}
        >
          {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
        </button>

        <span className="font-mono text-xs text-zinc-300 tabular-nums">
          {formatTimecode(globalTime)} / {formatTimecode(totalDuration)}
        </span>

        <input
          type="range"
          min={0}
          max={Math.max(1, totalDuration)}
          step={0.1}
          value={Math.min(totalDuration, globalTime)}
          onChange={handleGlobalScrub}
          disabled={completedScenes.length === 0}
          aria-label="Progresso do vídeo"
          className="h-1.5 flex-1 cursor-pointer accent-blue-500 disabled:cursor-default disabled:opacity-40"
        />

        <button
          type="button"
          onClick={() => setIsMuted((m) => !m)}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-[#181B22] hover:text-white"
          aria-label={isMuted ? 'Ativar som' : 'Silenciar'}
        >
          {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
        </button>

        <button
          type="button"
          onClick={handleFullscreen}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-[#181B22] hover:text-white"
          aria-label="Tela cheia"
        >
          <Maximize2 className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
};
