export type CreationMode = 'text-to-video' | 'image-to-video' | 'extend-video';

export type AspectRatio = '16:9' | '9:16';

export type VideoResolution = '360p' | '720p' | '1080p' | '4k';

export type SceneStatus = 'pending' | 'generating' | 'completed' | 'failed';

export interface ReferenceImageInput {
  id: string;
  name: string;
  mimeType: string;
  data: string;
  previewUrl?: string;
}

export interface SourceVideoInput {
  name: string;
  mimeType: string;
  data: string;
  previewUrl?: string;
}

export interface PlannedScene {
  id: string;
  index: number;
  sequenceIndex: number;
  mode: 'base' | 'extend';
  duration: number;
  startTime: number;
  endTime: number;
  title: string;
  prompt: string;
  cameraNotes: string;
  status: SceneStatus;
  videoUrl?: string;
  interactionId?: string;
  error?: string;
  requiresPaidKey?: boolean;
}

export interface RenderJob {
  id: string;
  createdAt: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  mode: CreationMode;
  masterPrompt: string;
  style: string;
  cameraMotion: string;
  aspectRatio: AspectRatio;
  resolution: VideoResolution;
  requestedDuration: number;
  scenes: PlannedScene[];
  activeSceneIndex: number;
  error?: string;
  requiresPaidKey?: boolean;
}

export interface DurationSegmentSpec {
  index: number;
  sequenceIndex: number;
  mode: 'base' | 'extend';
  duration: number;
  startTime: number;
  endTime: number;
}

export function buildDurationPlan(totalSecondsRaw: number): DurationSegmentSpec[] {
  const totalSeconds = Math.max(3, Math.round(totalSecondsRaw));
  const sequenceDurations: number[] = [];

  let remaining = totalSeconds;
  while (remaining > 0) {
    if (remaining <= 30) {
      sequenceDurations.push(remaining);
      remaining = 0;
    } else if (remaining - 30 < 3) {
      const chunk = remaining - 3;
      sequenceDurations.push(chunk);
      remaining -= chunk;
    } else {
      sequenceDurations.push(30);
      remaining -= 30;
    }
  }

  const segments: DurationSegmentSpec[] = [];
  let cursor = 0;
  let globalIdx = 0;

  sequenceDurations.forEach((seqLen, seqIdx) => {
    const parts: Array<{ mode: 'base' | 'extend'; duration: number }> = [];

    if (seqLen <= 15) {
      parts.push({ mode: 'base', duration: seqLen });
    } else if (seqLen <= 25) {
      const base = Math.min(15, seqLen - 6);
      const ext = seqLen - base;
      parts.push({ mode: 'base', duration: base });
      parts.push({ mode: 'extend', duration: ext });
    } else {
      const remAfterBase = seqLen - 15;
      const ext1 = Math.min(10, remAfterBase - 3);
      const ext2 = remAfterBase - ext1;
      parts.push({ mode: 'base', duration: 15 });
      parts.push({ mode: 'extend', duration: ext1 });
      parts.push({ mode: 'extend', duration: ext2 });
    }

    for (const part of parts) {
      segments.push({
        index: globalIdx++,
        sequenceIndex: seqIdx,
        mode: part.mode,
        duration: part.duration,
        startTime: cursor,
        endTime: cursor + part.duration,
      });
      cursor += part.duration;
    }
  });

  return segments;
}
