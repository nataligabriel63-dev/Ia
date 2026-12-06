import {
  AlertCircle,
  Clapperboard,
  Clock,
  Download,
  FileVideo,
  FolderArchive,
  ImagePlus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  WifiOff,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ApkInstallModal } from './components/ApkInstallModal';
import { StudioMonitor } from './components/StudioMonitor';
import { TimelineTrack } from './components/TimelineTrack';
import { useOnlineStatus, usePWAInstall } from './hooks/usePWAInstall';
import type {
  AspectRatio,
  CreationMode,
  PlannedScene,
  ReferenceImageInput,
  RenderJob,
  SourceVideoInput,
  VideoResolution,
} from './types/studio';
import { buildDurationPlan } from './types/studio';

type WorkspaceTab = 'studio' | 'storyboard' | 'library';

const STYLE_OPTIONS = [
  'Cinema fotorrealista 35mm',
  'Documentário realista',
  'Cyberpunk urbano noturno',
  'Animação 3D fotorrealista',
  'Noir alto contraste',
  'Estilo livre sem filtro estético',
];

const CAMERA_OPTIONS = [
  'Travelling suave',
  'Drone aéreo panorâmico',
  'Plano sequência dinâmico',
  'Câmera na mão (handheld)',
  'Zoom lento dramático',
  'Tripé estático',
];

const DURATION_PRESETS = [5, 15, 30, 60, 120, 180];
const LIBRARY_STORAGE_KEY = 'cineforge_library_v1';

function readFileAsBase64(file: File): Promise<{ data: string; mimeType: string; previewUrl: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      const data = commaIdx !== -1 ? result.slice(commaIdx + 1) : result;
      resolve({
        data,
        mimeType: file.type || 'application/octet-stream',
        previewUrl: result,
      });
    };
    reader.onerror = () => reject(new Error('Falha ao ler arquivo selecionado.'));
    reader.readAsDataURL(file);
  });
}

export default function App() {
  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, install } = usePWAInstall();

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('studio');
  const [showApkModal, setShowApkModal] = useState(false);

  const [mode, setMode] = useState<CreationMode>('text-to-video');
  const [prompt, setPrompt] = useState('');
  const [style, setStyle] = useState(STYLE_OPTIONS[0]);
  const [cameraMotion, setCameraMotion] = useState(CAMERA_OPTIONS[0]);
  const [durationSeconds, setDurationSeconds] = useState<number>(15);
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('16:9');
  const [resolution, setResolution] = useState<VideoResolution>('720p');

  const [referenceImages, setReferenceImages] = useState<ReferenceImageInput[]>([]);
  const [sourceVideo, setSourceVideo] = useState<SourceVideoInput | null>(null);

  const [customScenes, setCustomScenes] = useState<PlannedScene[] | null>(null);
  const [isPlanning, setIsPlanning] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);

  const [activeJob, setActiveJob] = useState<RenderJob | null>(null);
  const [activeSceneIndex, setActiveSceneIndex] = useState(0);
  const [isSubmittingRender, setIsSubmittingRender] = useState(false);
  const [isExtending, setIsExtending] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);

  const [library, setLibrary] = useState<RenderJob[]>(() => {
    try {
      const saved = localStorage.getItem(LIBRARY_STORAGE_KEY);
      return saved ? (JSON.parse(saved) as RenderJob[]) : [];
    } catch {
      return [];
    }
  });
  const [librarySearch, setLibrarySearch] = useState('');

  const pollTimerRef = useRef<number | null>(null);

  const defaultPlannedScenes = useMemo<PlannedScene[]>(() => {
    const specs = buildDurationPlan(durationSeconds);
    return specs.map((spec) => ({
      id: `preview-${spec.index}`,
      index: spec.index,
      sequenceIndex: spec.sequenceIndex,
      mode: spec.mode,
      duration: spec.duration,
      startTime: spec.startTime,
      endTime: spec.endTime,
      title: `Cena ${spec.index + 1}`,
      prompt: prompt.trim() || 'Aguardando descrição da cena...',
      cameraNotes: `${cameraMotion} · ${style}`,
      status: 'pending',
    }));
  }, [durationSeconds, prompt, cameraMotion, style]);

  const effectivePreviewScenes = customScenes ?? defaultPlannedScenes;
  const displayedScenes = activeJob?.scenes ?? effectivePreviewScenes;

  useEffect(() => {
    try {
      localStorage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(library.slice(0, 25)));
    } catch {
      // Ignore storage quota issues
    }
  }, [library]);

  useEffect(() => {
    return () => {
      if (pollTimerRef.current) {
        window.clearInterval(pollTimerRef.current);
      }
    };
  }, []);

  const stopPolling = () => {
    if (pollTimerRef.current) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  const startPollingJob = (jobId: string) => {
    stopPolling();
    pollTimerRef.current = window.setInterval(async () => {
      try {
        const res = await fetch(`/api/jobs/${jobId}`);
        if (!res.ok) return;
        const data = (await res.json()) as { job: RenderJob };
        setActiveJob(data.job);

        if (
          data.job.status === 'completed' ||
          data.job.status === 'failed' ||
          data.job.status === 'cancelled'
        ) {
          stopPolling();
          setLibrary((prev) => {
            const filtered = prev.filter((item) => item.id !== data.job.id);
            return [data.job, ...filtered];
          });
        }
      } catch {
        // Keep polling on transient error
      }
    }, 2000);
  };

  const handleReferenceImagesUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).slice(0, 6 - referenceImages.length);
    if (files.length === 0) return;
    const loaded: ReferenceImageInput[] = [];
    for (const file of files) {
      const parsed = await readFileAsBase64(file);
      loaded.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: file.name,
        mimeType: parsed.mimeType,
        data: parsed.data,
        previewUrl: parsed.previewUrl,
      });
    }
    setReferenceImages((prev) => [...prev, ...loaded].slice(0, 6));
    e.target.value = '';
  };

  const handleSourceVideoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const parsed = await readFileAsBase64(file);
    setSourceVideo({
      name: file.name,
      mimeType: parsed.mimeType,
      data: parsed.data,
      previewUrl: parsed.previewUrl,
    });
    e.target.value = '';
  };

  const handlePlanStoryboard = async () => {
    if (!prompt.trim()) {
      setPlanError('Descreva o vídeo desejado antes de gerar o roteiro.');
      return;
    }
    setPlanError(null);
    setIsPlanning(true);
    try {
      const res = await fetch('/api/storyboard/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: prompt.trim(),
          durationSeconds,
          style,
          cameraMotion,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Erro ao gerar roteiro.');
      }
      setCustomScenes(data.scenes);
      setActiveTab('storyboard');
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : 'Falha ao gerar roteiro.');
    } finally {
      setIsPlanning(false);
    }
  };

  const handleStartRender = async () => {
    if (!prompt.trim() && !customScenes?.length) {
      setRenderError('Escreva um prompt ou gere um roteiro antes de renderizar.');
      return;
    }
    if (mode === 'extend-video' && !sourceVideo) {
      setRenderError('Envie um vídeo base (.mp4) para usar o modo Estender Vídeo.');
      return;
    }

    setRenderError(null);
    setIsSubmittingRender(true);
    setActiveSceneIndex(0);

    try {
      const res = await fetch('/api/jobs/render', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          prompt: prompt.trim(),
          style,
          cameraMotion,
          aspectRatio,
          resolution,
          durationSeconds,
          scenes: customScenes ?? undefined,
          referenceImages: referenceImages.map(({ mimeType, data, name, id }) => ({
            id,
            name,
            mimeType,
            data,
          })),
          sourceVideo: sourceVideo
            ? { name: sourceVideo.name, mimeType: sourceVideo.mimeType, data: sourceVideo.data }
            : undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Erro ao iniciar renderização.');
      }

      setActiveJob(data.job);
      setActiveTab('studio');
      startPollingJob(data.job.id);
    } catch (err) {
      setRenderError(err instanceof Error ? err.message : 'Erro ao iniciar renderização.');
    } finally {
      setIsSubmittingRender(false);
    }
  };

  const handleCancelRender = async () => {
    if (!activeJob) return;
    stopPolling();
    const res = await fetch(`/api/jobs/${activeJob.id}/cancel`, { method: 'POST' });
    if (res.ok) {
      const data = await res.json();
      setActiveJob(data.job);
    }
  };

  const handleRegenerateScene = async (sceneId: string) => {
    if (!activeJob) return;
    setRenderError(null);
    setActiveJob((prev) =>
      prev
        ? {
            ...prev,
            scenes: prev.scenes.map((s) =>
              s.id === sceneId ? { ...s, status: 'generating', error: undefined } : s,
            ),
          }
        : prev,
    );

    try {
      const res = await fetch(`/api/jobs/${activeJob.id}/regenerate/${sceneId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (data.job) setActiveJob(data.job);
      if (!res.ok) {
        setRenderError(data.error || 'Falha ao regenerar cena.');
      }
    } catch (err) {
      setRenderError(err instanceof Error ? err.message : 'Falha ao regenerar cena.');
    }
  };

  const handleExtendClip = async (extraSeconds: number) => {
    if (!activeJob) return;
    setIsExtending(true);
    setRenderError(null);
    try {
      const res = await fetch(`/api/jobs/${activeJob.id}/extend`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ extraSeconds }),
      });
      const data = await res.json();
      if (data.job) {
        setActiveJob(data.job);
        setActiveSceneIndex(data.job.scenes.length - 1);
      }
      if (!res.ok) {
        setRenderError(data.error || 'Não foi possível estender o vídeo.');
      }
    } catch (err) {
      setRenderError(err instanceof Error ? err.message : 'Não foi possível estender o vídeo.');
    } finally {
      setIsExtending(false);
    }
  };

  const filteredLibrary = library.filter((item) => {
    if (!librarySearch.trim()) return true;
    const q = librarySearch.toLowerCase();
    return (
      item.masterPrompt.toLowerCase().includes(q) ||
      item.style.toLowerCase().includes(q) ||
      String(item.requestedDuration).includes(q)
    );
  });

  return (
    <div className="flex min-h-screen flex-col bg-[#090A0D] text-[#F4F5F7]">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="flex items-center justify-between gap-8 border-b border-[#242833] bg-[#0D0F14] px-6 py-3.5">
        <a
          href="/"
          className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
        >
          CineForge Studio
        </a>

        <nav className="flex items-center gap-6 text-sm font-medium">
          <button
            type="button"
            onClick={() => setActiveTab('studio')}
            className={`whitespace-nowrap shrink-0 border-b-2 py-1 transition-colors ${
              activeTab === 'studio'
                ? 'border-blue-500 text-white'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Estúdio
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('storyboard')}
            className={`whitespace-nowrap shrink-0 border-b-2 py-1 transition-colors ${
              activeTab === 'storyboard'
                ? 'border-blue-500 text-white'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Roteiro
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('library')}
            className={`whitespace-nowrap shrink-0 border-b-2 py-1 transition-colors ${
              activeTab === 'library'
                ? 'border-blue-500 text-white'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Biblioteca
          </button>
          <button
            type="button"
            onClick={() => setShowApkModal(true)}
            className="whitespace-nowrap shrink-0 border-b-2 border-transparent py-1 text-zinc-400 transition-colors hover:text-zinc-200"
          >
            Pasta APK
          </button>
        </nav>

        <div className="shrink-0">
          {isInstallable && !isInstalled ? (
            <button
              type="button"
              onClick={() => void install()}
              className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500"
            >
              <Download className="h-3.5 w-3.5" />
              Instalar App
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowApkModal(true)}
              className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500"
            >
              <FolderArchive className="h-3.5 w-3.5" />
              Baixar App / APK
            </button>
          )}
        </div>
      </header>

      {/* Main Content Viewport */}
      {activeTab === 'studio' && (
        <main className="flex flex-1 flex-col lg:flex-row">
          {/* Left Control Inspector */}
          <aside className="w-full shrink-0 border-b border-[#242833] bg-[#111318] p-5 lg:w-[410px] lg:border-r lg:border-b-0 lg:overflow-y-auto">
            <div className="space-y-5">
              {/* Creation Mode Segmented Control */}
              <div>
                <label className="mb-2 block text-xs font-semibold text-zinc-300">
                  Modo de Produção
                </label>
                <div className="grid grid-cols-3 gap-1 rounded-lg bg-[#090A0D] p-1 border border-[#242833]">
                  <button
                    type="button"
                    onClick={() => setMode('text-to-video')}
                    className={`rounded-md px-2.5 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
                      mode === 'text-to-video'
                        ? 'bg-[#181B22] text-white'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Texto
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('image-to-video')}
                    className={`rounded-md px-2.5 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
                      mode === 'image-to-video'
                        ? 'bg-[#181B22] text-white'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Imagem
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('extend-video')}
                    className={`rounded-md px-2.5 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
                      mode === 'extend-video'
                        ? 'bg-[#181B22] text-white'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Estender
                  </button>
                </div>
              </div>

              {/* Prompt Input */}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <label htmlFor="master-prompt" className="text-xs font-semibold text-zinc-300">
                    Descrição da Cena
                  </label>
                  <span className="text-[11px] text-zinc-500">Direção criativa livre</span>
                </div>
                <textarea
                  id="master-prompt"
                  rows={4}
                  value={prompt}
                  onChange={(e) => {
                    setPrompt(e.target.value);
                    if (customScenes) setCustomScenes(null);
                  }}
                  placeholder="Descreva exatamente o vídeo que deseja criar: personagens, ação contínua, ambiente, iluminação e ritmo..."
                  className="w-full rounded-lg border border-[#242833] bg-[#090A0D] px-3.5 py-2.5 text-sm leading-relaxed text-zinc-100 placeholder-zinc-500 focus:border-blue-500 focus:outline-none"
                />
              </div>

              {/* Duration Control — Any Custom Time */}
              <div className="space-y-2.5 border-t border-[#242833] pt-4">
                <div className="flex items-center justify-between">
                  <label htmlFor="duration-input" className="flex items-center gap-1.5 text-xs font-semibold text-zinc-300">
                    <Clock className="h-3.5 w-3.5 text-blue-400" />
                    Duração Solicitada (segundos)
                  </label>
                  <span className="font-mono text-xs text-zinc-400 tabular-nums">
                    {effectivePreviewScenes.length} cena
                    {effectivePreviewScenes.length > 1 ? 's' : ''} contínua
                    {effectivePreviewScenes.length > 1 ? 's' : ''}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    id="duration-input"
                    type="number"
                    min={3}
                    step={1}
                    value={durationSeconds}
                    onChange={(e) => {
                      const val = Math.max(3, Math.round(Number(e.target.value) || 3));
                      setDurationSeconds(val);
                      setCustomScenes(null);
                    }}
                    className="w-28 rounded-lg border border-[#242833] bg-[#090A0D] px-3 py-2 font-mono text-sm font-semibold text-white tabular-nums focus:border-blue-500 focus:outline-none"
                  />
                  <span className="text-xs text-zinc-400">segundos (sem limite máximo)</span>
                </div>

                <div className="grid grid-cols-6 gap-1.5">
                  {DURATION_PRESETS.map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => {
                        setDurationSeconds(sec);
                        setCustomScenes(null);
                      }}
                      className={`rounded-md border py-1.5 font-mono text-xs tabular-nums transition-colors ${
                        durationSeconds === sec
                          ? 'border-blue-500 bg-blue-600/15 text-white'
                          : 'border-[#242833] bg-[#090A0D] text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {sec}s
                    </button>
                  ))}
                </div>
              </div>

              {/* Style & Camera Controls */}
              <div className="grid grid-cols-1 gap-3 border-t border-[#242833] pt-4 sm:grid-cols-2 lg:grid-cols-1">
                <div>
                  <label htmlFor="style-select" className="mb-1.5 block text-xs font-semibold text-zinc-300">
                    Direção Visual
                  </label>
                  <select
                    id="style-select"
                    value={style}
                    onChange={(e) => setStyle(e.target.value)}
                    className="w-full rounded-lg border border-[#242833] bg-[#090A0D] px-3 py-2 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
                  >
                    {STYLE_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="camera-select" className="mb-1.5 block text-xs font-semibold text-zinc-300">
                    Movimento de Câmera
                  </label>
                  <select
                    id="camera-select"
                    value={cameraMotion}
                    onChange={(e) => setCameraMotion(e.target.value)}
                    className="w-full rounded-lg border border-[#242833] bg-[#090A0D] px-3 py-2 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
                  >
                    {CAMERA_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Aspect Ratio & Resolution */}
              <div className="grid grid-cols-2 gap-3 border-t border-[#242833] pt-4">
                <div>
                  <span className="mb-1.5 block text-xs font-semibold text-zinc-300">Formato</span>
                  <div className="grid grid-cols-2 gap-1 rounded-lg border border-[#242833] bg-[#090A0D] p-1">
                    {(['16:9', '9:16'] as AspectRatio[]).map((ratio) => (
                      <button
                        key={ratio}
                        type="button"
                        onClick={() => setAspectRatio(ratio)}
                        className={`rounded-md py-1.5 font-mono text-xs transition-colors ${
                          aspectRatio === ratio
                            ? 'bg-[#181B22] text-white'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {ratio}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label htmlFor="res-select" className="mb-1.5 block text-xs font-semibold text-zinc-300">
                    Resolução
                  </label>
                  <select
                    id="res-select"
                    value={resolution}
                    onChange={(e) => setResolution(e.target.value as VideoResolution)}
                    className="w-full rounded-lg border border-[#242833] bg-[#090A0D] px-3 py-2 font-mono text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
                  >
                    <option value="360p">360p</option>
                    <option value="720p">720p HD</option>
                    <option value="1080p">1080p Full HD</option>
                    <option value="4k">4K Ultra HD</option>
                  </select>
                </div>
              </div>

              {/* Reference Images / Source Video */}
              <div className="space-y-3 border-t border-[#242833] pt-4">
                {mode === 'extend-video' && (
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-zinc-300">
                      Vídeo Base para Estender (.mp4)
                    </label>
                    <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-[#353B4B] bg-[#090A0D] px-3 py-3 text-xs text-zinc-300 transition-colors hover:border-blue-500">
                      <Upload className="h-4 w-4 text-blue-400" />
                      <span className="truncate">
                        {sourceVideo ? sourceVideo.name : 'Selecionar vídeo (.mp4 até 10s)'}
                      </span>
                      <input
                        type="file"
                        accept="video/mp4,video/webm"
                        onChange={(e) => void handleSourceVideoUpload(e)}
                        className="hidden"
                      />
                    </label>
                  </div>
                )}

                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="text-xs font-semibold text-zinc-300">
                      Imagens de Referência ({referenceImages.length}/6)
                    </span>
                    {referenceImages.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setReferenceImages([])}
                        className="text-[11px] text-zinc-400 hover:text-white"
                      >
                        Limpar
                      </button>
                    )}
                  </div>

                  <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-[#353B4B] bg-[#090A0D] px-3 py-2.5 text-xs text-zinc-300 transition-colors hover:border-blue-500">
                    <ImagePlus className="h-4 w-4 text-blue-400" />
                    <span>Anexar quadros ou referências</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={(e) => void handleReferenceImagesUpload(e)}
                      className="hidden"
                    />
                  </label>

                  {referenceImages.length > 0 && (
                    <div className="mt-2 grid grid-cols-3 gap-2">
                      {referenceImages.map((img) => (
                        <div
                          key={img.id}
                          className="group relative aspect-video overflow-hidden rounded-md border border-[#242833] bg-[#090A0D]"
                        >
                          <img
                            src={img.previewUrl}
                            alt={img.name}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setReferenceImages((prev) => prev.filter((item) => item.id !== img.id))
                            }
                            className="absolute top-1 right-1 rounded bg-black/75 p-1 text-zinc-200 opacity-0 transition-opacity group-hover:opacity-100"
                            aria-label={`Remover ${img.name}`}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {(planError || renderError) && (
                <div className="flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-200">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                  <span>{renderError || planError}</span>
                </div>
              )}

              {/* Action Buttons */}
              <div className="grid grid-cols-1 gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={isPlanning}
                  onClick={() => void handlePlanStoryboard()}
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-[#2F3646] bg-[#181B22] px-4 py-2.5 text-xs font-semibold text-zinc-100 transition-colors hover:border-blue-500 disabled:opacity-50"
                >
                  <Sparkles className="h-4 w-4 text-blue-400" />
                  {isPlanning
                    ? 'Planejando cenas com IA...'
                    : `Gerar Roteiro (${effectivePreviewScenes.length} cenas · ${durationSeconds}s)`}
                </button>

                <button
                  type="button"
                  disabled={
                    isSubmittingRender ||
                    activeJob?.status === 'running' ||
                    activeJob?.status === 'queued'
                  }
                  onClick={() => void handleStartRender()}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-500 disabled:opacity-50"
                >
                  <Clapperboard className="h-4 w-4" />
                  {isSubmittingRender ? 'Iniciando motor...' : 'Renderizar Vídeo'}
                </button>
              </div>
            </div>
          </aside>

          {/* Right Workspace: Monitor + Timeline */}
          <section className="flex flex-1 flex-col overflow-hidden">
            <StudioMonitor
              job={activeJob}
              plannedPreviewScenes={effectivePreviewScenes}
              aspectRatio={aspectRatio}
              requestedDuration={durationSeconds}
              activeSceneIndex={activeSceneIndex}
              onSelectScene={setActiveSceneIndex}
              onCancelRender={() => void handleCancelRender()}
              onExtendClip={(secs) => void handleExtendClip(secs)}
              isExtending={isExtending}
            />

            <TimelineTrack
              scenes={displayedScenes}
              totalDuration={activeJob?.requestedDuration ?? durationSeconds}
              activeSceneIndex={activeSceneIndex}
              isRendering={activeJob?.status === 'running' || activeJob?.status === 'queued'}
              onSelectScene={setActiveSceneIndex}
              onRegenerateScene={(id) => void handleRegenerateScene(id)}
            />
          </section>
        </main>
      )}

      {/* Storyboard Editor View */}
      {activeTab === 'storyboard' && (
        <main className="mx-auto w-full max-w-5xl flex-1 p-6">
          <div className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-[#242833] pb-4">
            <div>
              <h1 className="text-xl font-bold text-white">Roteiro Técnico de Cenas</h1>
              <p className="mt-1 text-xs text-zinc-400">
                {effectivePreviewScenes.length} segmentos · {durationSeconds}s totais ·{' '}
                {aspectRatio} · {resolution}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                disabled={isPlanning}
                onClick={() => void handlePlanStoryboard()}
                className="rounded-lg border border-[#242833] bg-[#111318] px-4 py-2 text-xs font-semibold text-zinc-200 transition-colors hover:border-blue-500 disabled:opacity-50"
              >
                {isPlanning ? 'Regerando...' : 'Recriar com IA'}
              </button>
              <button
                type="button"
                onClick={() => void handleStartRender()}
                className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500"
              >
                Renderizar Roteiro
              </button>
            </div>
          </div>

          <div className="space-y-4">
            {effectivePreviewScenes.map((scene, idx) => (
              <div
                key={scene.id}
                className="rounded-xl border border-[#242833] bg-[#111318] p-5"
              >
                <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-sm font-semibold text-white">
                    <span>
                      {String(idx + 1).padStart(2, '0')}. {scene.title}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 font-mono text-xs text-zinc-400 tabular-nums">
                    <span>
                      {scene.startTime}s – {scene.endTime}s
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{scene.duration}s</span>
                    <span aria-hidden="true">·</span>
                    <span>{scene.mode === 'extend' ? 'Extensão contínua' : 'Sequência base'}</span>
                  </div>
                </div>

                <label className="mb-1.5 block text-xs font-medium text-zinc-400">
                  Prompt da Cena
                </label>
                <textarea
                  rows={3}
                  value={scene.prompt}
                  onChange={(e) => {
                    const updated = effectivePreviewScenes.map((s, sIdx) =>
                      sIdx === idx ? { ...s, prompt: e.target.value } : s,
                    );
                    setCustomScenes(updated);
                  }}
                  className="w-full rounded-lg border border-[#242833] bg-[#090A0D] px-3.5 py-2 text-xs leading-relaxed text-zinc-100 focus:border-blue-500 focus:outline-none"
                />

                <p className="mt-2 text-xs text-zinc-500">Câmera e luz: {scene.cameraNotes}</p>
              </div>
            ))}
          </div>
        </main>
      )}

      {/* Library View */}
      {activeTab === 'library' && (
        <main className="mx-auto w-full max-w-5xl flex-1 p-6">
          <div className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-[#242833] pb-4">
            <div>
              <h1 className="text-xl font-bold text-white">Biblioteca de Projetos</h1>
              <p className="mt-1 text-xs text-zinc-400">
                {library.length} produção{library.length === 1 ? '' : 'ões'} registrada
                {library.length === 1 ? '' : 's'}
              </p>
            </div>

            <div className="relative w-full sm:w-72">
              <Search className="absolute top-2.5 left-3 h-4 w-4 text-zinc-500" />
              <input
                type="search"
                value={librarySearch}
                onChange={(e) => setLibrarySearch(e.target.value)}
                placeholder="Filtrar por prompt ou duração..."
                className="w-full rounded-lg border border-[#242833] bg-[#111318] py-2 pr-3 pl-9 text-xs text-zinc-100 placeholder-zinc-500 focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>

          {filteredLibrary.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-[#242833] bg-[#111318] px-6 py-16 text-center">
              <FileVideo className="mb-3 h-10 w-10 text-zinc-600" />
              <h2 className="text-base font-semibold text-zinc-200">
                Nenhum vídeo na biblioteca
              </h2>
              <p className="mt-1.5 max-w-sm text-xs text-zinc-400">
                Seus vídeos renderizados e roteiros salvos aparecerão aqui para reprodução e
                exportação rápida.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('studio')}
                className="mt-5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500"
              >
                Criar Primeiro Vídeo
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[#242833] overflow-hidden rounded-xl border border-[#242833] bg-[#111318]">
              {filteredLibrary.map((jobItem) => (
                <div
                  key={jobItem.id}
                  className="flex flex-col justify-between gap-4 p-4 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 space-y-1">
                    <p className="truncate text-sm font-medium text-white">
                      {jobItem.masterPrompt}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                      <span className="font-mono tabular-nums">{jobItem.requestedDuration}s</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{jobItem.aspectRatio}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{jobItem.resolution}</span>
                      <span aria-hidden="true">·</span>
                      <span>{jobItem.scenes.length} cenas</span>
                      <span aria-hidden="true">·</span>
                      <span>{new Date(jobItem.createdAt).toLocaleString('pt-BR')}</span>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveJob(jobItem);
                        setActiveSceneIndex(0);
                        setActiveTab('studio');
                      }}
                      className="rounded-lg border border-[#242833] bg-[#181B22] px-3.5 py-1.5 text-xs font-medium text-zinc-100 transition-colors hover:border-blue-500"
                    >
                      Abrir no Estúdio
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setLibrary((prev) => prev.filter((item) => item.id !== jobItem.id))
                      }
                      className="rounded-lg p-2 text-zinc-400 transition-colors hover:bg-[#181B22] hover:text-red-400"
                      aria-label="Remover projeto"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </main>
      )}

      {/* Offline Notification */}
      {!isOnline && (
        <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg border border-amber-500/40 bg-[#111318] px-3.5 py-2 text-xs font-medium text-amber-300">
          <WifiOff className="h-4 w-4" />
          <span>Sem conexão — Interface offline ativa</span>
        </div>
      )}

      <ApkInstallModal open={showApkModal} onClose={() => setShowApkModal(false)} />
    </div>
  );
}
