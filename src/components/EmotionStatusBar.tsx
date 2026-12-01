import React from 'react';
import {
  AlertTriangle,
  AudioLines,
  Brain,
  CloudRain,
  Crown,
  Ear,
  Flame,
  Focus,
  Frown,
  Ghost,
  Heart,
  HeartHandshake,
  Laugh,
  Meh,
  Moon,
  Search,
  Smile,
  Sparkles,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { EMOTION_META, type EmotionType } from '../companion/emotionEngine';

interface EmotionStatusBarProps {
  emotion: EmotionType;
  mood: number;
  energy: number;
  isCameraActive: boolean;
  isListening: boolean;
  formLabel?: string;
}

const EMOTION_ICON_MAP: Record<EmotionType, LucideIcon> = {
  idle: Smile,
  happy: Smile,
  excited: Sparkles,
  proud: Crown,
  laughing: Laugh,
  curious: Search,
  thinking: Brain,
  listening: Ear,
  speaking: AudioLines,
  love: Heart,
  shy: HeartHandshake,
  sleepy: Moon,
  surprised: Zap,
  scared: Ghost,
  grumpy: Meh,
  pout: Frown,
  angry: Flame,
  disgusted: AlertTriangle,
  sad: CloudRain,
  focus: Focus,
};

export const EmotionStatusBar: React.FC<EmotionStatusBarProps> = ({
  emotion,
  mood,
  energy,
  isCameraActive,
  isListening,
  formLabel,
}) => {
  const meta = EMOTION_META[emotion];
  const Icon = EMOTION_ICON_MAP[emotion] ?? Smile;
  const accent = meta.accentHex;
  const sensorsAwake = isCameraActive || isListening;

  return (
    <div
      aria-live="polite"
      aria-label={`Suasana hati saat ini: ${meta.label}, Mood ${mood}%, Energi ${energy}%`}
      className="pointer-events-none mt-2.5 w-full max-w-sm mx-auto rounded-xl border border-white/10 bg-[#0B0E14]/85 px-3 py-2 flex items-center justify-between gap-3 shadow-lg"
    >
      {/* Dynamic Mini Emotion Icon Badge + Current Mood Label */}
      <div className="flex items-center gap-2.5 min-w-0">
        <AnimatePresence mode="wait">
          <motion.div
            key={emotion}
            initial={{ scale: 0.65, opacity: 0, rotate: -10 }}
            animate={{ scale: 1, opacity: 1, rotate: 0 }}
            exit={{ scale: 0.75, opacity: 0, rotate: 8 }}
            transition={{ type: 'spring', stiffness: 420, damping: 20 }}
            style={{
              borderColor: `${accent}55`,
              backgroundColor: `${accent}18`,
              boxShadow: `0 0 14px ${accent}26`,
            }}
            className="w-7 h-7 shrink-0 rounded-lg border flex items-center justify-center"
          >
            <Icon className="w-4 h-4" style={{ color: accent }} aria-hidden="true" />
          </motion.div>
        </AnimatePresence>

        <div className="flex flex-col text-left min-w-0">
          <AnimatePresence mode="wait">
            <motion.span
              key={meta.label}
              initial={{ y: 4, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: -4, opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="text-xs font-semibold tracking-tight whitespace-nowrap truncate"
              style={{ color: accent }}
            >
              {meta.label}
            </motion.span>
          </AnimatePresence>
          <span className="text-[10px] text-zinc-400 whitespace-nowrap truncate flex items-center gap-1">
            <span
              className={`inline-block w-1.5 h-1.5 rounded-full shrink-0 ${
                sensorsAwake ? 'bg-cyan-400 animate-pulse' : 'bg-zinc-500'
              }`}
              aria-hidden="true"
            />
            {formLabel ?? (sensorsAwake ? 'Sensor aktif' : 'Hemat daya')}
          </span>
        </div>
      </div>

      {/* Live Mood & Energy Micro-Bars */}
      <div className="flex items-center gap-2.5 shrink-0">
        <div className="flex flex-col gap-0.5 w-14">
          <div className="flex items-center justify-between text-[9px] text-zinc-400 font-mono-tabular">
            <span>Mood</span>
            <span>{mood}%</span>
          </div>
          <div className="h-1 w-full rounded-sm bg-white/10 overflow-hidden">
            <motion.div
              className="h-full rounded-sm"
              style={{ backgroundColor: accent }}
              animate={{ width: `${Math.max(4, Math.min(100, mood))}%` }}
              transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
            />
          </div>
        </div>

        <div className="flex flex-col gap-0.5 w-14">
          <div className="flex items-center justify-between text-[9px] text-zinc-400 font-mono-tabular">
            <span>Daya</span>
            <span>{energy}%</span>
          </div>
          <div className="h-1 w-full rounded-sm bg-white/10 overflow-hidden">
            <motion.div
              className="h-full rounded-sm bg-emerald-400/90"
              animate={{ width: `${Math.max(4, Math.min(100, energy))}%` }}
              transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
