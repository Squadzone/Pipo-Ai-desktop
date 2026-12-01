import React from 'react';
import type { CharacterKinematicsFrame } from '../companion/characterBehavior';
import type { EmotionType } from '../companion/emotionEngine';

interface AnimatedCharacterFormProps {
  kinematics: CharacterKinematicsFrame;
  emotion: EmotionType;
  accent: string;
  renderHeadFace: () => React.ReactNode;
}

/**
 * Renders Pipo transformed into an articulated chibi kitty, bunny, or little child
 * capable of walking, running, hopping, waving, nuzzling, stomping, and curling up.
 */
export const AnimatedCharacterForm: React.FC<AnimatedCharacterFormProps> = ({
  kinematics,
  emotion,
  accent,
  renderHeadFace,
}) => {
  const {
    form,
    action,
    morphBlend,
    stageX,
    facing,
    bodyBobY,
    bodyLeanDeg,
    squashX,
    squashY,
    leftLegDeg,
    rightLegDeg,
    leftArmDeg,
    rightArmDeg,
    tailWagDeg,
    earPerkDeg,
    dustAlpha,
    heartBurstAlpha,
    playMode,
    ballX,
    ballY,
    snackProgress,
  } = kinematics;

  if (form === 'visor' && morphBlend <= 0.02) {
    return null;
  }

  const jumpHeight = Math.max(0, -bodyBobY);
  const shadowScale = Math.max(0.55, 1 - jumpHeight / 55);
  const cx = 220 + stageX;
  const baseY = 236;
  const charScale = (0.78 + morphBlend * 0.22) * (action === 'curl' ? 0.96 : 1);
  const isFacingLeft = facing < 0 && (action === 'walk' || action === 'run');
  const flipX = isFacingLeft ? -1 : 1;

  // Tail trail X shifts behind movement direction
  const dustDir = -facing;
  const snackScale = Math.max(0, 1 - Math.max(0, snackProgress - 0.55) * 2.1);

  return (
    <g opacity={morphBlend} pointerEvents="none">
      {/* Ground Contact Shadow */}
      <ellipse
        cx={cx}
        cy={255}
        rx={46 * shadowScale * (action === 'curl' ? 1.18 : 1)}
        ry={7.5 * shadowScale}
        fill={accent}
        opacity={0.18 * shadowScale}
      />

      {/* Interactive Offline Bouncy Ball */}
      {playMode === 'ball' && (
        <g>
          <ellipse
            cx={220 + ballX}
            cy={255}
            rx={11 * Math.max(0.45, 1 - (244 - ballY) / 180)}
            ry={3.2}
            fill="#FBBF24"
            opacity="0.26"
          />
          <g transform={`translate(${220 + ballX}, ${ballY})`}>
            <circle cx="0" cy="0" r="13" fill="#F59E0B" stroke="#FEF3C7" strokeWidth="2.4" />
            <path d="M -8 -7 Q 0 0 -8 7" fill="none" stroke="#FFFBEB" strokeWidth="2" opacity="0.85" />
            <path d="M 8 -7 Q 0 0 8 7" fill="none" stroke="#FFFBEB" strokeWidth="2" opacity="0.85" />
            <circle cx="-4" cy="-5" r="3" fill="#FFFFFF" opacity="0.7" />
          </g>
        </g>
      )}

      {/* Interactive Offline Form-Matched Snack Treat */}
      {playMode === 'snack' && snackScale > 0.04 && (
        <g transform={`translate(282, 232) scale(${snackScale})`}>
          <ellipse cx="0" cy="18" rx="16" ry="4" fill={accent} opacity="0.22" />
          {form === 'kitty' ? (
            <g>
              {/* Glowing neon kitty fish */}
              <path
                d="M -14 0 Q 0 -11 14 0 Q 0 11 -14 0 Z M 13 0 L 22 -7 L 20 0 L 22 7 Z"
                fill="#38BDF8"
                stroke="#E0F2FE"
                strokeWidth="2"
                strokeLinejoin="round"
              />
              <circle cx="-7" cy="-2" r="2" fill="#0F172A" />
            </g>
          ) : form === 'bunny' ? (
            <g transform="rotate(-18)">
              {/* Crunchy orange carrot */}
              <path d="M -14 4 L 12 -6 L 12 8 Z" fill="#FB923C" stroke="#FED7AA" strokeWidth="1.8" strokeLinejoin="round" />
              <path d="M 12 0 Q 20 -8 22 -2 M 12 2 Q 21 2 21 7" stroke="#34D399" strokeWidth="2.5" strokeLinecap="round" fill="none" />
            </g>
          ) : (
            <g>
              {/* Sweet strawberry treat */}
              <path
                d="M 0 11 C -11 4 -12 -7 0 -7 C 12 -7 11 4 0 11 Z"
                fill="#FB7185"
                stroke="#FFE4E6"
                strokeWidth="2"
              />
              <path d="M -6 -7 Q 0 -13 6 -7" fill="#34D399" />
              <circle cx="-3" cy="-1" r="1.2" fill="#FEF08A" />
              <circle cx="3" cy="1" r="1.2" fill="#FEF08A" />
              <circle cx="0" cy="5" r="1.2" fill="#FEF08A" />
            </g>
          )}
        </g>
      )}

      {/* Floating Offline Music Box Notes */}
      {playMode === 'music' && (
        <g fill={accent} opacity="0.88">
          <g transform={`translate(${cx - 58}, ${112 + Math.sin(kinematics.stridePhase * 0.7) * 9})`}>
            <circle cx="0" cy="8" r="4" />
            <path d="M 3 8 L 3 -8 L 13 -11 L 13 4" fill="none" stroke={accent} strokeWidth="2.4" strokeLinecap="round" />
            <circle cx="10" cy="5" r="4" />
          </g>
          <g transform={`translate(${cx + 52}, ${96 + Math.cos(kinematics.stridePhase * 0.8) * 9})`}>
            <circle cx="0" cy="8" r="4.2" />
            <path d="M 3 8 L 3 -10 Q 11 -10 11 -3" fill="none" stroke={accent} strokeWidth="2.4" strokeLinecap="round" />
          </g>
        </g>
      )}

      {/* Running / Hopping / Stomping Dust Puffs */}
      {dustAlpha > 0.04 && (
        <g opacity={dustAlpha * 0.85}>
          <circle
            cx={cx + dustDir * 34}
            cy={248 - (kinematics.stridePhase % 3)}
            r={6.5}
            fill={accent}
            opacity="0.28"
          />
          <circle
            cx={cx + dustDir * 48}
            cy={244}
            r={4.2}
            fill="#E2E8F0"
            opacity="0.26"
          />
          <circle
            cx={cx + dustDir * 58}
            cy={249}
            r={2.8}
            fill={accent}
            opacity="0.22"
          />
        </g>
      )}

      {/* Floating Hearts when Nuzzled / Loved */}
      {(heartBurstAlpha > 0.1 || emotion === 'love') && (
        <g opacity={Math.max(heartBurstAlpha, 0.45)}>
          <path
            d={`M ${cx - 52} ${102 + bodyBobY * 0.4} c -6 -6 -14 2 -4 11 l 4 4 l 4 -4 c 10 -9 2 -17 -4 -11 z`}
            fill="#FB7185"
            opacity="0.88"
          />
          <path
            d={`M ${cx + 50} ${92 + bodyBobY * 0.5} c -4.5 -4.5 -10.5 1.5 -3 8.5 l 3 3 l 3 -3 c 7.5 -7 1.5 -13 -3 -8.5 z`}
            fill="#F472B6"
            opacity="0.82"
          />
        </g>
      )}

      {/* Articulated Character Root anchored around feet/ground pivot */}
      <g
        transform={`translate(${cx}, ${baseY + bodyBobY}) scale(${charScale}) rotate(${bodyLeanDeg}) scale(${squashX}, ${squashY})`}
        filter="url(#oledNeonPhosphor)"
      >
        {/* === LAYER 1: BACK TAIL (Kitty & Bunny) === */}
        {form === 'kitty' && (
          <g
            transform={`translate(${-24 * flipX}, -30) rotate(${action === 'curl' ? 42 * flipX : tailWagDeg})`}
          >
            <path
              d={
                action === 'curl'
                  ? `M 0 0 C ${-20 * flipX} 14, ${-10 * flipX} 26, ${24 * flipX} 24`
                  : `M 0 0 C ${-24 * flipX} -4, ${-38 * flipX} -28, ${-22 * flipX} -46`
              }
              fill="none"
              stroke="#1E293B"
              strokeWidth="12"
              strokeLinecap="round"
            />
            <path
              d={
                action === 'curl'
                  ? `M 0 0 C ${-20 * flipX} 14, ${-10 * flipX} 26, ${24 * flipX} 24`
                  : `M 0 0 C ${-24 * flipX} -4, ${-38 * flipX} -28, ${-22 * flipX} -46`
              }
              fill="none"
              stroke={accent}
              strokeWidth="3.2"
              strokeLinecap="round"
            />
            <circle
              cx={action === 'curl' ? 24 * flipX : -22 * flipX}
              cy={action === 'curl' ? 24 : -46}
              r="5.5"
              fill={accent}
              opacity="0.85"
            />
          </g>
        )}

        {form === 'bunny' && (
          <g
            transform={`translate(${-28 * flipX}, -26) rotate(${tailWagDeg * 0.45})`}
          >
            <circle cx="0" cy="0" r="13" fill="#F8FAFC" stroke={accent} strokeWidth="3" />
            <circle cx={-3 * flipX} cy="-3" r="4" fill="#FFFFFF" opacity="0.8" />
          </g>
        )}

        {/* === LAYER 2: LEGS & FEET === */}
        {action === 'curl' ? (
          <g>
            {/* Cozy tucked paws / feet for catnap pose */}
            <ellipse cx="-20" cy="-4" rx="14" ry="8" fill="#131926" stroke={accent} strokeWidth="2.8" />
            <ellipse cx="20" cy="-4" rx="14" ry="8" fill="#131926" stroke={accent} strokeWidth="2.8" />
          </g>
        ) : (
          <g>
            {/* Left Leg */}
            <g transform={`translate(-14, -24) rotate(${leftLegDeg})`}>
              {form === 'chibi_kid' ? (
                <>
                  <rect x="-7" y="0" width="14" height="22" rx="7" fill="#1E293B" stroke={accent} strokeWidth="2.6" />
                  {/* Tiny cute sneaker */}
                  <rect x="-10" y="17" width="19" height="10" rx="5" fill={accent} />
                  <rect x="-8" y="23" width="15" height="3.5" rx="1.7" fill="#F8FAFC" opacity="0.85" />
                </>
              ) : form === 'bunny' ? (
                <>
                  <rect x="-7.5" y="0" width="15" height="21" rx="7.5" fill="#131926" stroke={accent} strokeWidth="2.8" />
                  <ellipse cx="-2" cy="22" rx="11.5" ry="6.5" fill="#F8FAFC" stroke={accent} strokeWidth="2.5" />
                </>
              ) : (
                <>
                  <rect x="-7" y="0" width="14" height="21" rx="7" fill="#131926" stroke={accent} strokeWidth="2.8" />
                  <ellipse cx="0" cy="21" rx="9" ry="5.5" fill="#1E293B" stroke={accent} strokeWidth="2.5" />
                  <circle cx="0" cy="21" r="2.2" fill="#FDA4AF" opacity="0.85" />
                </>
              )}
            </g>

            {/* Right Leg */}
            <g transform={`translate(14, -24) rotate(${rightLegDeg})`}>
              {form === 'chibi_kid' ? (
                <>
                  <rect x="-7" y="0" width="14" height="22" rx="7" fill="#1E293B" stroke={accent} strokeWidth="2.6" />
                  <rect x="-9" y="17" width="19" height="10" rx="5" fill={accent} />
                  <rect x="-7" y="23" width="15" height="3.5" rx="1.7" fill="#F8FAFC" opacity="0.85" />
                </>
              ) : form === 'bunny' ? (
                <>
                  <rect x="-7.5" y="0" width="15" height="21" rx="7.5" fill="#131926" stroke={accent} strokeWidth="2.8" />
                  <ellipse cx="2" cy="22" rx="11.5" ry="6.5" fill="#F8FAFC" stroke={accent} strokeWidth="2.5" />
                </>
              ) : (
                <>
                  <rect x="-7" y="0" width="14" height="21" rx="7" fill="#131926" stroke={accent} strokeWidth="2.8" />
                  <ellipse cx="0" cy="21" rx="9" ry="5.5" fill="#1E293B" stroke={accent} strokeWidth="2.5" />
                  <circle cx="0" cy="21" r="2.2" fill="#FDA4AF" opacity="0.85" />
                </>
              )}
            </g>
          </g>
        )}

        {/* === LAYER 3: TORSO / OUTFIT === */}
        {form === 'chibi_kid' ? (
          <g transform="translate(0, -48)">
            {/* Cozy rounded chibi kid tunic/overalls */}
            <path
              d="M -28 -14 C -31 12, -26 28, 0 28 C 26 28, 31 12, 28 -14 Z"
              fill="#0F172A"
              stroke={accent}
              strokeWidth="3.2"
            />
            {/* Soft hoodie scarf/collar */}
            <ellipse cx="0" cy="-14" rx="26" ry="9" fill={accent} fillOpacity="0.28" stroke={accent} strokeWidth="2.5" />
            {/* Cute star/heart pocket badge */}
            <circle cx="0" cy="8" r="10" fill={accent} fillOpacity="0.2" stroke={accent} strokeWidth="2" />
            <path
              d="M 0 3 c -3.5 -3.5 -8.5 1 -2.2 6.8 l 2.2 2 l 2.2 -2 c 6.3 -5.8 1.3 -10.3 -2.2 -6.8 z"
              fill="#FB7185"
            />
          </g>
        ) : (
          <g transform="translate(0, -46)">
            {/* Plush rounded kitty / bunny belly */}
            <ellipse
              cx="0"
              cy="6"
              rx={action === 'curl' ? 35 : 29}
              ry={action === 'curl' ? 24 : 26}
              fill="#111827"
              stroke={accent}
              strokeWidth="3.2"
            />
            <ellipse
              cx="0"
              cy="9"
              rx="18"
              ry="16"
              fill={accent}
              fillOpacity="0.16"
            />
            {/* Collar Ribbon & Tiny Golden Bell */}
            <path
              d="M -18 -13 Q 0 -7 18 -13"
              fill="none"
              stroke="#FB7185"
              strokeWidth="4.5"
              strokeLinecap="round"
            />
            <circle cx="0" cy="-8" r="5" fill="#FBBF24" stroke="#FEF3C7" strokeWidth="1.5" />
          </g>
        )}

        {/* === LAYER 4: ARTICULATED ARMS / PAWS === */}
        <g transform={`translate(-28, -54) rotate(${leftArmDeg})`}>
          <rect
            x="-6"
            y="-2"
            width="12"
            height="25"
            rx="6"
            fill={form === 'chibi_kid' ? '#0F172A' : '#131926'}
            stroke={accent}
            strokeWidth="2.8"
          />
          <circle
            cx="0"
            cy="24"
            r="6.5"
            fill={form === 'chibi_kid' ? '#FDE68A' : '#1E293B'}
            stroke={accent}
            strokeWidth="2.2"
          />
        </g>
        <g transform={`translate(28, -54) rotate(${-rightArmDeg})`}>
          <rect
            x="-6"
            y="-2"
            width="12"
            height="25"
            rx="6"
            fill={form === 'chibi_kid' ? '#0F172A' : '#131926'}
            stroke={accent}
            strokeWidth="2.8"
          />
          <circle
            cx="0"
            cy="24"
            r="6.5"
            fill={form === 'chibi_kid' ? '#FDE68A' : '#1E293B'}
            stroke={accent}
            strokeWidth="2.2"
          />
        </g>

        {/* === LAYER 5: CHARACTER HEAD + EARS / HAIR === */}
        <g transform="translate(0, -108)">
          {/* Kitty Pointy Ears */}
          {form === 'kitty' && (
            <>
              <g transform={`translate(-34, -36) rotate(${-14 + earPerkDeg})`}>
                <path
                  d="M -14 14 L -8 -24 L 16 4 Z"
                  fill="#111827"
                  stroke={accent}
                  strokeWidth="3.2"
                  strokeLinejoin="round"
                />
                <path d="M -8 8 L -5 -13 L 9 3 Z" fill="#FB7185" opacity="0.72" />
              </g>
              <g transform={`translate(34, -36) rotate(${14 - earPerkDeg})`}>
                <path
                  d="M 14 14 L 8 -24 L -16 4 Z"
                  fill="#111827"
                  stroke={accent}
                  strokeWidth="3.2"
                  strokeLinejoin="round"
                />
                <path d="M 8 8 L 5 -13 L -9 3 Z" fill="#FB7185" opacity="0.72" />
              </g>
            </>
          )}

          {/* Tall Springy Bunny Ears */}
          {form === 'bunny' && (
            <>
              <g transform={`translate(-22, -43) rotate(${-10 + earPerkDeg * 1.35})`}>
                <ellipse
                  cx="0"
                  cy="-23"
                  rx="12.5"
                  ry="26"
                  fill="#111827"
                  stroke={accent}
                  strokeWidth="3.2"
                />
                <ellipse cx="0" cy="-21" rx="6" ry="17" fill="#FB7185" opacity="0.68" />
              </g>
              <g transform={`translate(22, -43) rotate(${10 - earPerkDeg * 1.35})`}>
                <ellipse
                  cx="0"
                  cy="-23"
                  rx="12.5"
                  ry="26"
                  fill="#111827"
                  stroke={accent}
                  strokeWidth="3.2"
                />
                <ellipse cx="0" cy="-21" rx="6" ry="17" fill="#FB7185" opacity="0.68" />
              </g>
            </>
          )}

          {/* Chibi Kid Hair Buns / Fluffy Sprout Back Silhouette */}
          {form === 'chibi_kid' && (
            <>
              <circle cx="-46" cy="-24" r="16" fill="#0F172A" stroke={accent} strokeWidth="2.8" />
              <circle cx="46" cy="-24" r="16" fill="#0F172A" stroke={accent} strokeWidth="2.8" />
              {/* Cute glowing hairband / sprout */}
              <path
                d="M 0 -48 Q -6 -62 -15 -58 Q -5 -52 0 -46 Q 7 -62 16 -56 Q 6 -50 0 -46 Z"
                fill={accent}
              />
            </>
          )}

          {/* Main Rounded Chibi Head Base */}
          <rect
            x="-58"
            y="-48"
            width="116"
            height="94"
            rx="44"
            fill="#0A0E17"
            stroke={accent}
            strokeWidth="3.4"
          />

          {/* Soft Cheek Whiskers for Kitty */}
          {form === 'kitty' && (
            <g stroke={accent} strokeWidth="2.4" strokeLinecap="round" opacity="0.72">
              <line x1="-54" y1="0" x2="-69" y2="-4" />
              <line x1="-55" y1="8" x2="-71" y2="8" />
              <line x1="-54" y1="16" x2="-69" y2="20" />
              <line x1="54" y1="0" x2="69" y2="-4" />
              <line x1="55" y1="8" x2="71" y2="8" />
              <line x1="54" y1="16" x2="69" y2="20" />
            </g>
          )}

          {/* Cute Chibi Kid Forehead Hair Bangs framing the glowing face */}
          {form === 'chibi_kid' && (
            <path
              d="M -52 -24 C -42 -48, 42 -48, 52 -24 C 36 -30, 20 -36, 8 -24 C -2 -34, -18 -34, -28 -22 C -38 -30, -45 -28, -52 -24 Z"
              fill="#1E293B"
              stroke={accent}
              strokeWidth="2.2"
              strokeLinejoin="round"
            />
          )}

          {/* Live Expressive Pipo OLED Face (all 20 emotions + lip-sync scaled onto chibi head!) */}
          <g
            transform={`translate(${action === 'walk' || action === 'run' ? facing * 5 : 0}, 3) scale(0.36, 0.36) translate(-220, -154)`}
          >
            {renderHeadFace()}
          </g>
        </g>
      </g>
    </g>
  );
};
