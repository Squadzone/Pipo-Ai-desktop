import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { EmotionType } from '../companion/emotionEngine';
import type { FaceRigFrame } from '../companion/faceRig';
import type { AudioTelemetry } from '../companion/soundSynth';

interface FaceExpressionOverlaysProps {
  emotion: EmotionType;
  accent: string;
  rig: FaceRigFrame;
  audioTelemetry: AudioTelemetry;
  isListening: boolean;
  isSpeaking: boolean;
}

const SPRING_ORGANIC = {
  type: 'spring' as const,
  stiffness: 240,
  damping: 18,
  mass: 0.85,
};

export const CircularAudioVisualizer: React.FC<{
  accent: string;
  audioTelemetry: AudioTelemetry;
  isListening: boolean;
  isSpeaking: boolean;
}> = ({ accent, audioTelemetry, isListening, isSpeaking }) => {
  const active = isListening || isSpeaking || audioTelemetry.energy > 0.03;
  const bins = audioTelemetry.bins;
  const count = bins.length;
  const cx = 220;
  const cy = 148;
  const rxBase = 178;
  const ryBase = 108;

  return (
    <motion.g
      aria-hidden="true"
      initial={false}
      animate={{
        opacity: active ? 0.92 : 0.08,
        scale: active ? 1 + audioTelemetry.energy * 0.035 : 0.96,
      }}
      transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
      style={{ transformOrigin: `${cx}px ${cy}px` }}
    >
      {/* Subtle inner harmonic ring */}
      <ellipse
        cx={cx}
        cy={cy}
        rx={rxBase - 6}
        ry={ryBase - 4}
        fill="none"
        stroke={accent}
        strokeWidth={isSpeaking ? 1.5 : 1}
        strokeOpacity={active ? 0.22 + audioTelemetry.energy * 0.32 : 0.08}
        strokeDasharray={isListening && !isSpeaking ? '4 6' : undefined}
      />

      {/* 28 radial frequency spectrum bars encircling Pipo's face */}
      {bins.map((val, i) => {
        const angle = (i / count) * Math.PI * 2 - Math.PI / 2;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const barLen = active ? 5 + Math.pow(val, 0.85) * 24 : 3;
        const x1 = cx + cos * rxBase;
        const y1 = cy + sin * ryBase;
        const x2 = cx + cos * (rxBase + barLen);
        const y2 = cy + sin * (ryBase + barLen * 0.85);

        return (
          <line
            key={i}
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            stroke={accent}
            strokeWidth={isSpeaking ? 3.2 : 2.6}
            strokeLinecap="round"
            opacity={active ? 0.32 + val * 0.68 : 0.1}
          />
        );
      })}
    </motion.g>
  );
};

export const FaceExpressionOverlays: React.FC<FaceExpressionOverlaysProps> = ({
  emotion,
  accent,
  rig,
}) => {
  return (
    <g aria-hidden="true">
      {/* Organic transition ripple burst whenever emotion changes (e.g. angry -> happy) */}
      <AnimatePresence mode="popLayout">
        <motion.ellipse
          key={`morph-${emotion}`}
          cx="220"
          cy="148"
          rx="125"
          ry="78"
          fill="none"
          stroke={accent}
          strokeWidth="2.5"
          initial={{ opacity: 0.65, scale: 0.82 }}
          animate={{ opacity: 0, scale: 1.38 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.58, ease: [0.16, 1, 0.3, 1] }}
          style={{ transformOrigin: '220px 148px' }}
        />
      </AnimatePresence>

      <AnimatePresence mode="wait">
        {/* PROUD: Triumph starlight crown, radiant golden rays & confident sparkles */}
        {emotion === 'proud' && (
          <motion.g
            key="overlay-proud"
            initial={{ opacity: 0, scale: 0.72, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.8, y: -10 }}
            transition={SPRING_ORGANIC}
            style={{ transformOrigin: '220px 148px' }}
          >
            {/* Golden triumph rays radiating behind brows */}
            {[-48, -24, 0, 24, 48].map((deg, idx) => (
              <motion.line
                key={deg}
                x1="220"
                y1="54"
                x2="220"
                y2="34"
                stroke={accent}
                strokeWidth="3"
                strokeLinecap="round"
                transform={`rotate(${deg} 220 120)`}
                animate={{ opacity: [0.35, 0.9, 0.35] }}
                transition={{ duration: 1.6, repeat: Infinity, delay: idx * 0.14 }}
              />
            ))}
            {/* Floating crown-star emblem */}
            <motion.g
              transform="translate(220, 42)"
              animate={{ y: [-2, 3, -2], rotate: [-3, 3, -3] }}
              transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
            >
              <path
                d="M -18 8 L -14 -8 L -5 1 L 0 -12 L 5 1 L 14 -8 L 18 8 Z"
                fill={accent}
                opacity="0.92"
              />
              <circle cx="0" cy="-15" r="2.8" fill="#FEF3C7" />
            </motion.g>
            <path
              className="animate-twinkle"
              style={{ transformOrigin: '78px 92px' }}
              fill={accent}
              d="M78 80 L81 89 L90 92 L81 95 L78 104 L75 95 L66 92 L75 89 Z"
            />
            <path
              className="animate-twinkle"
              style={{ transformOrigin: '364px 88px', animationDelay: '0.45s' }}
              fill="#FDE68A"
              d="M364 78 L366.5 85.5 L374 88 L366.5 90.5 L364 98 L361.5 90.5 L354 88 L361.5 85.5 Z"
            />
          </motion.g>
        )}

        {/* SURPRISED: Comic shock spikes, exclamation badge & wide impact ring */}
        {emotion === 'surprised' && (
          <motion.g
            key="overlay-surprised"
            initial={{ opacity: 0, scale: 0.55 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 1.18 }}
            transition={{ type: 'spring', stiffness: 420, damping: 17 }}
            style={{ transformOrigin: '220px 148px' }}
          >
            {/* Radial shock spikes */}
            {[
              { x1: 68, y1: 72, x2: 52, y2: 58 },
              { x1: 60, y1: 112, x2: 40, y2: 108 },
              { x1: 372, y1: 72, x2: 388, y2: 58 },
              { x1: 380, y1: 112, x2: 400, y2: 108 },
            ].map((line, i) => (
              <motion.line
                key={i}
                x1={line.x1}
                y1={line.y1}
                x2={line.x2}
                y2={line.y2}
                stroke={accent}
                strokeWidth="4.5"
                strokeLinecap="round"
                animate={{ opacity: [0.95, 0.35, 0.95], scale: [1, 1.12, 1] }}
                transition={{ duration: 0.7, repeat: Infinity, delay: i * 0.08 }}
              />
            ))}
            {/* Exclamation mark above right brow */}
            <motion.g
              transform="translate(362, 58)"
              animate={{ y: [-3, 2, -3], rotate: [6, 12, 6] }}
              transition={{ duration: 0.8, repeat: Infinity }}
            >
              <rect x="-3.5" y="-18" width="7" height="20" rx="3.5" fill={accent} />
              <circle cx="0" cy="9" r="4" fill={accent} />
            </motion.g>
          </motion.g>
        )}

        {/* ANGRY / GRUMPY / POUT: Anime cross-vein + steam wisps */}
        {(emotion === 'angry' || emotion === 'grumpy') && (
          <motion.g
            key={`overlay-${emotion}`}
            initial={{ opacity: 0, scale: 0.6 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.75 }}
            transition={SPRING_ORGANIC}
          >
            <g
              transform={`translate(352, 66) scale(${Math.max(0.85, rig.angerMarkScale || 0.92)})`}
              opacity={Math.min(1, Math.max(0.7, rig.angerMarkScale || 0.85))}
            >
              <path d="M -11 -4 Q -4 -4 -4 -11" stroke={accent} strokeWidth="4.5" strokeLinecap="round" fill="none" />
              <path d="M 11 -4 Q 4 -4 4 -11" stroke={accent} strokeWidth="4.5" strokeLinecap="round" fill="none" />
              <path d="M -11 4 Q -4 4 -4 11" stroke={accent} strokeWidth="4.5" strokeLinecap="round" fill="none" />
              <path d="M 11 4 Q 4 4 4 11" stroke={accent} strokeWidth="4.5" strokeLinecap="round" fill="none" />
            </g>
            {/* Rising steam puffs */}
            <motion.path
              d="M 86 64 Q 78 52 86 42 Q 94 32 86 22"
              stroke={accent}
              strokeWidth="3.5"
              strokeLinecap="round"
              fill="none"
              animate={{ opacity: [0, 0.75, 0], y: [6, -12, -22] }}
              transition={{ duration: 1.5, repeat: Infinity }}
            />
            <motion.path
              d="M 102 68 Q 95 56 102 46"
              stroke={accent}
              strokeWidth="3"
              strokeLinecap="round"
              fill="none"
              animate={{ opacity: [0, 0.6, 0], y: [4, -10, -18] }}
              transition={{ duration: 1.5, repeat: Infinity, delay: 0.45 }}
            />
          </motion.g>
        )}

        {/* HAPPY / EXCITED / LAUGHING: Twinkling sparkles + cheerful musical notes */}
        {(emotion === 'excited' || emotion === 'happy' || emotion === 'laughing') && (
          <motion.g
            key={`overlay-${emotion}`}
            initial={{ opacity: 0, scale: 0.82 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.9 }}
            transition={SPRING_ORGANIC}
          >
            <g fill={accent}>
              <path
                className="animate-twinkle"
                style={{ transformOrigin: '80px 84px' }}
                d="M80 72 L83 81 L92 84 L83 87 L80 96 L77 87 L68 84 L77 81 Z"
              />
              <path
                className="animate-twinkle"
                style={{ transformOrigin: '360px 80px', animationDelay: '0.6s' }}
                d="M360 70 L362.5 77.5 L370 80 L362.5 82.5 L360 90 L357.5 82.5 L350 80 L357.5 77.5 Z"
              />
              {(emotion === 'excited' || emotion === 'laughing') && (
                <motion.text
                  x="352"
                  y="112"
                  fontSize="20"
                  fontWeight="700"
                  fill={accent}
                  animate={{ y: [0, -10, 0], rotate: [-8, 10, -8], opacity: [0.7, 1, 0.7] }}
                  transition={{ duration: 1.4, repeat: Infinity }}
                >
                  ♪
                </motion.text>
              )}
            </g>
          </motion.g>
        )}

        {/* LOVE / SHY: Floating hearts & warm rosy pulse */}
        {(emotion === 'love' || emotion === 'shy') && (
          <motion.g
            key={`overlay-${emotion}`}
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.85 }}
            transition={SPRING_ORGANIC}
            fill={accent}
          >
            <path
              className="animate-particle-rise"
              d="M 88 88 C 80 80 68 86 76 96 L 88 108 L 100 96 C 108 86 96 80 88 88 Z"
              opacity="0.85"
            />
            <path
              className="animate-particle-rise"
              style={{ animationDelay: '0.7s' }}
              d="M 352 76 C 346 70 336 74 342 82 L 352 92 L 362 82 C 368 74 358 70 352 76 Z"
              opacity="0.75"
            />
          </motion.g>
        )}

        {/* DISGUSTED: Queasy dizzy swirls & bubbles */}
        {emotion === 'disgusted' && (
          <motion.g
            key="overlay-disgusted"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            fill={accent}
          >
            <circle className="animate-particle-rise" cx="86" cy="96" r="5" opacity="0.8" />
            <circle className="animate-particle-rise" style={{ animationDelay: '0.5s' }} cx="352" cy="92" r="6" opacity="0.8" />
          </motion.g>
        )}

        {/* THINKING: Neural orbit */}
        {emotion === 'thinking' && (
          <motion.g
            key="overlay-thinking"
            initial={{ opacity: 0, scale: 0.7 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.7 }}
            transition={SPRING_ORGANIC}
            transform="translate(220, 48)"
          >
            <g className="animate-neural-orbit">
              <circle cx="-18" cy="0" r="4.5" fill={accent} opacity="0.9" />
              <circle cx="18" cy="0" r="3.5" fill={accent} opacity="0.55" />
              <circle cx="0" cy="-16" r="3" fill="#FFFFFF" opacity="0.7" />
            </g>
          </motion.g>
        )}

        {/* LISTENING: Expanding sonar ring */}
        {emotion === 'listening' && (
          <motion.g
            key="overlay-listening"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="animate-sonar"
            style={{ transformOrigin: '220px 148px' }}
          >
            <ellipse cx="220" cy="148" rx="145" ry="86" stroke={accent} strokeWidth="2" fill="none" opacity="0.5" />
          </motion.g>
        )}
      </AnimatePresence>

      {/* Anime sweat drop for scared & shy */}
      {rig.sweatDropY > 0 && (
        <g
          transform={`translate(356, ${72 + rig.sweatDropY * 26})`}
          opacity={Math.sin(rig.sweatDropY * Math.PI)}
        >
          <path
            d="M 0 -12 C -8 2 -7 12 0 12 C 7 12 8 2 0 -12 Z"
            fill="#38BDF8"
            opacity="0.9"
          />
          <circle cx="-2" cy="5" r="2" fill="#FFFFFF" opacity="0.85" />
        </g>
      )}
    </g>
  );
};
