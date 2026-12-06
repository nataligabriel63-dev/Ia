import type { PlannedScene } from '../types/studio';

export function formatTimecode(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  return [hrs, mins, secs].map((v) => String(v).padStart(2, '0')).join(':');
}

export async function exportMergedVideo(
  scenes: PlannedScene[],
  onProgress: (pct: number, label: string) => void,
): Promise<{ blob: Blob; filename: string }> {
  const readyScenes = scenes.filter((s) => s.status === 'completed' && s.videoUrl);
  if (readyScenes.length === 0) {
    throw new Error('Nenhuma cena renderizada disponível para exportar.');
  }

  if (readyScenes.length === 1 && readyScenes[0].videoUrl) {
    onProgress(50, 'Preparando arquivo MP4...');
    const res = await fetch(readyScenes[0].videoUrl);
    if (!res.ok) throw new Error('Falha ao baixar o vídeo para exportação.');
    const blob = await res.blob();
    onProgress(100, 'Concluído');
    return {
      blob,
      filename: `CineForge-${readyScenes[0].duration}s.mp4`,
    };
  }

  // Multi-segment stitcher via offscreen Canvas + MediaRecorder
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Navegador não suporta composição de vídeo em Canvas.');
  }

  const probeVideo = document.createElement('video');
  probeVideo.crossOrigin = 'anonymous';
  probeVideo.muted = true;
  probeVideo.playsInline = true;
  probeVideo.src = readyScenes[0].videoUrl!;

  await new Promise<void>((resolve, reject) => {
    probeVideo.onloadedmetadata = () => resolve();
    probeVideo.onerror = () => reject(new Error('Erro ao ler dimensões do vídeo.'));
  });

  canvas.width = probeVideo.videoWidth || 1280;
  canvas.height = probeVideo.videoHeight || 720;

  const stream = canvas.captureStream(30);
  const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
    ? 'video/webm;codecs=vp9'
    : 'video/webm';

  const recorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: 6_000_000,
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };

  const recordingFinished = new Promise<Blob>((resolve) => {
    recorder.onstop = () => {
      resolve(new Blob(chunks, { type: mimeType }));
    };
  });

  recorder.start(250);

  for (let i = 0; i < readyScenes.length; i++) {
    const scene = readyScenes[i];
    onProgress(
      Math.round((i / readyScenes.length) * 90),
      `Unindo cena ${i + 1} de ${readyScenes.length}...`,
    );

    const video = document.createElement('video');
    video.crossOrigin = 'anonymous';
    video.muted = true;
    video.playsInline = true;
    video.src = scene.videoUrl!;

    await new Promise<void>((resolve, reject) => {
      video.onloadeddata = () => resolve();
      video.onerror = () => reject(new Error(`Falha ao carregar cena ${i + 1}.`));
    });

    await new Promise<void>((resolve) => {
      let rafId = 0;
      const drawFrame = () => {
        if (video.paused || video.ended) {
          cancelAnimationFrame(rafId);
          return;
        }
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        rafId = requestAnimationFrame(drawFrame);
      };

      video.onended = () => {
        cancelAnimationFrame(rafId);
        resolve();
      };

      void video.play().then(() => {
        drawFrame();
      });
    });
  }

  recorder.stop();
  const finalBlob = await recordingFinished;
  const totalSecs = readyScenes.reduce((acc, s) => acc + s.duration, 0);
  onProgress(100, 'Exportação concluída');

  return {
    blob: finalBlob,
    filename: `CineForge-${totalSecs}s-completo.webm`,
  };
}
