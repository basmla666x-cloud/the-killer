import React, { useEffect, useId, useState } from 'react';
import { CharacterAppearance, Emotion, Gender } from '../game/types';

interface CharacterAvatarProps {
  appearance: CharacterAppearance;
  gender: Gender;
  emotion: Emotion;
  isSpeaking?: boolean;
  amplitude?: number; // 0..1 audio lip sync
  alive?: boolean;
  gazeX?: number; // -1..1
  gazeY?: number; // -1..1
  size?: number;
  className?: string;
  showExpressionAnim?: boolean;
  expressionIntensity?: number;
  highlightColor?: string;
  name?: string;
}

export const CharacterAvatar: React.FC<CharacterAvatarProps> = ({
  appearance,
  gender,
  emotion,
  isSpeaking = false,
  amplitude = 0,
  alive = true,
  gazeX = 0,
  gazeY = 0,
  size = 96,
  className = '',
  showExpressionAnim = true,
  expressionIntensity = 0.9,
  highlightColor,
  name,
}) => {
  const uid = useId().replace(/:/g, '');
  const clipId = `avatar_clip_${uid}`;
  const bgGradId = `avatar_bg_${uid}`;
  const [blink, setBlink] = useState(false);

  // Natural randomized eye blinking
  useEffect(() => {
    if (!alive || !showExpressionAnim) return;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      const delay = 2600 + Math.random() * 4200;
      timer = setTimeout(() => {
        setBlink(true);
        setTimeout(() => setBlink(false), 130);
        schedule();
      }, delay);
    };
    schedule();
    return () => clearTimeout(timer);
  }, [alive, showExpressionAnim]);

  const k = Math.max(0.3, Math.min(1, expressionIntensity));
  const {
    faceShape,
    skinTone,
    hairStyle,
    hairColor,
    eyeColor,
    facialHair,
    clothingStyle,
    clothingColor,
    accentColor,
    glasses,
    earrings,
    scarfColor,
    ageGroup,
    beautyMark,
  } = appearance;

  // Face path variations so characters look genuinely distinct
  const headPath =
    faceShape === 'square'
      ? 'M 32 34 C 32 20, 68 20, 68 34 L 68 57 C 68 68, 60 73, 50 73 C 40 73, 32 68, 32 57 Z'
      : faceShape === 'round'
        ? 'M 30 46 C 30 22, 70 22, 70 46 C 70 67, 62 74, 50 74 C 38 74, 30 67, 30 46 Z'
        : faceShape === 'angular'
          ? 'M 32 35 C 32 21, 68 21, 68 35 L 66 56 L 56 71 Q 50 75 44 71 L 34 56 Z'
          : faceShape === 'heart'
            ? 'M 31 37 C 31 21, 69 21, 69 37 C 69 54, 60 68, 50 73 C 40 68, 31 54, 31 37 Z'
            : 'M 32 42 C 32 21, 68 21, 68 42 C 68 62, 60 73, 50 73 C 40 73, 32 62, 32 42 Z';

  // Emotion -> Eyebrows (rotation + y shift)
  const browConfig: Record<Emotion, { lY: number; rY: number; lRot: number; rRot: number }> = {
    calm: { lY: 0, rY: 0, lRot: 0, rRot: 0 },
    happy: { lY: -1.5, rY: -1.5, lRot: -3, rRot: 3 },
    laughing: { lY: -2.2, rY: -2.2, lRot: -5, rRot: 5 },
    angry: { lY: 2.2, rY: 2.2, lRot: 18, rRot: -18 },
    frustrated: { lY: 1.8, rY: 1.8, lRot: 12, rRot: -12 },
    sad: { lY: 0.5, rY: 0.5, lRot: -15, rRot: 15 },
    nervous: { lY: -1.2, rY: -1.2, lRot: -11, rRot: 11 },
    fearful: { lY: -2.5, rY: -2.5, lRot: -13, rRot: 13 },
    suspicious: { lY: 1.5, rY: -2.0, lRot: 9, rRot: -8 },
    sarcastic: { lY: 0.5, rY: -3.0, lRot: 4, rRot: -14 },
    confident: { lY: -0.5, rY: -1.0, lRot: 4, rRot: -4 },
    surprised: { lY: -4.2, rY: -4.2, lRot: -4, rRot: 4 },
    excited: { lY: -3.0, rY: -3.0, lRot: -5, rRot: 5 },
    confused: { lY: 1.0, rY: -2.8, lRot: 8, rRot: -12 },
  };
  const b = browConfig[emotion] ?? browConfig.calm;
  const browLY = 39.5 + b.lY * k;
  const browRY = 39.5 + b.rY * k;
  const browLRot = b.lRot * k;
  const browRRot = b.rRot * k;

  // Eye vertical scale (narrowed when suspicious/angry, wide when surprised/fearful)
  const eyeScaleY = blink
    ? 0.1
    : emotion === 'surprised' || emotion === 'fearful'
      ? 1.28
      : emotion === 'suspicious' || emotion === 'sarcastic'
        ? 0.68
        : emotion === 'angry'
          ? 0.78
          : emotion === 'laughing'
            ? 0.42
            : 1.0;

  // Pupil tracking offset
  const px = emotion === 'nervous' ? 1.8 : Math.max(-1.8, Math.min(1.8, gazeX * 1.8));
  const py = emotion === 'sad' ? 1.4 : Math.max(-1.2, Math.min(1.2, gazeY * 1.1));

  // Mouth animation driven by speech amplitude & emotion
  const mouthOpen = isSpeaking ? Math.max(0.18, Math.min(1, amplitude > 0.05 ? amplitude * 1.15 : 0.42)) : 0;

  const renderMouth = () => {
    const cy = 60.5;
    if (isSpeaking && mouthOpen > 0.12) {
      const h = 1.8 + mouthOpen * 6.4;
      const w = emotion === 'laughing' || emotion === 'excited' ? 8.5 : emotion === 'surprised' ? 5.2 : 6.8 + mouthOpen * 1.8;
      return (
        <g>
          <ellipse cx="50" cy={cy + 0.5} rx={w} ry={h} fill="#3d1414" />
          <path d={`M ${50 - w * 0.72} ${cy - h * 0.4} Q 50 ${cy - h * 0.15} ${50 + w * 0.72} ${cy - h * 0.4}`} stroke="#f4ece2" strokeWidth="1.6" strokeLinecap="round" fill="none" />
          <ellipse cx="50" cy={cy + h * 0.42} rx={w * 0.55} ry={Math.max(1, h * 0.35)} fill="#9b3a3e" />
        </g>
      );
    }

    if (emotion === 'laughing' || emotion === 'happy' || emotion === 'excited') {
      return (
        <g>
          <path d="M 42 58.5 Q 50 66.5 58 58.5" fill={emotion === 'laughing' ? '#401616' : 'none'} stroke="#5c2823" strokeWidth="2.1" strokeLinecap="round" />
          {emotion === 'laughing' && <path d="M 44 59.8 Q 50 61.5 56 59.8" stroke="#f4ece2" strokeWidth="1.4" fill="none" />}
        </g>
      );
    }
    if (emotion === 'sarcastic') {
      return <path d="M 43 61 Q 51 61.5 57.5 57.8" fill="none" stroke="#5c2823" strokeWidth="2.1" strokeLinecap="round" />;
    }
    if (emotion === 'angry' || emotion === 'frustrated') {
      return <path d="M 43 62.5 Q 50 58 57 62.5" fill="none" stroke="#51201d" strokeWidth="2.2" strokeLinecap="round" />;
    }
    if (emotion === 'sad' || emotion === 'fearful') {
      return <path d="M 43.5 63 Q 50 58.8 56.5 63" fill="none" stroke="#5c2823" strokeWidth="1.9" strokeLinecap="round" />;
    }
    if (emotion === 'surprised') {
      return <ellipse cx="50" cy={cy + 0.5} rx="3.4" ry="4.6" fill="#3d1414" stroke="#5c2823" strokeWidth="1.2" />;
    }
    if (emotion === 'confused' || emotion === 'nervous') {
      return <path d="M 43.5 61 Q 47 59.6 50 61.2 Q 53 62.6 56.5 60.5" fill="none" stroke="#5c2823" strokeWidth="1.9" strokeLinecap="round" />;
    }
    if (emotion === 'suspicious') {
      return <path d="M 44 61.2 L 56 60.2" fill="none" stroke="#5c2823" strokeWidth="2" strokeLinecap="round" />;
    }
    if (emotion === 'confident') {
      return <path d="M 43.5 60.5 Q 50 63.2 56.5 59.8" fill="none" stroke="#5c2823" strokeWidth="2" strokeLinecap="round" />;
    }
    return <path d="M 44.5 60.8 Q 50 62.2 55.5 60.8" fill="none" stroke="#5c2823" strokeWidth="1.8" strokeLinecap="round" />;
  };

  // Back hair layer (behind head & shoulders)
  const renderBackHair = () => {
    if (hairStyle === 'hijab_classic' || hairStyle === 'hijab_modern') {
      const hColor = scarfColor || hairColor || '#5c1d24';
      return (
        <g>
          <path d="M 22 44 C 22 14, 78 14, 78 44 L 82 95 L 18 95 Z" fill={hColor} />
          <path d="M 25 46 C 25 22, 75 22, 75 46 L 76 80 L 24 80 Z" fill={hColor} stroke="rgba(0,0,0,0.28)" strokeWidth="1.2" />
        </g>
      );
    }
    if (hairStyle === 'long_wavy') {
      return <path d="M 25 38 C 24 16, 76 16, 75 38 L 78 86 Q 70 92 64 82 L 36 82 Q 30 92 22 86 Z" fill={hairColor} />;
    }
    if (hairStyle === 'shoulder_curls') {
      return (
        <g fill={hairColor}>
          <circle cx="27" cy="54" r="9" />
          <circle cx="73" cy="54" r="9" />
          <circle cx="25" cy="67" r="8.5" />
          <circle cx="75" cy="67" r="8.5" />
          <path d="M 26 38 C 26 16, 74 16, 74 38 L 74 68 L 26 68 Z" />
        </g>
      );
    }
    if (hairStyle === 'bob_sleek') {
      return <path d="M 26 39 C 26 16, 74 16, 74 39 L 76 68 Q 70 72 65 65 L 35 65 Q 30 72 24 68 Z" fill={hairColor} />;
    }
    if (hairStyle === 'updo_bun') {
      return (
        <g fill={hairColor}>
          <circle cx="50" cy="14" r="11" />
          <path d="M 30 34 C 30 16, 70 16, 70 34 L 70 46 L 30 46 Z" />
        </g>
      );
    }
    return null;
  };

  // Front hair / bangs / hijab wrap
  const renderFrontHair = () => {
    if (hairStyle === 'hijab_classic') {
      const hColor = scarfColor || '#5c4b42';
      return (
        <path
          d="M 29 44 C 29 21, 71 21, 71 44 C 71 28, 50 27, 32 36 C 30 38, 29 42, 29 44 Z"
          fill={hColor}
          stroke="rgba(255,255,255,0.08)"
          strokeWidth="0.8"
        />
      );
    }
    if (hairStyle === 'hijab_modern') {
      const hColor = scarfColor || '#69191f';
      return (
        <g>
          <path
            d="M 28 45 C 28 19, 72 19, 72 45 C 67 28, 49 24, 33 34 C 30 37, 29 41, 28 45 Z"
            fill={hColor}
          />
          <path d="M 31 67 Q 50 81 69 67 L 74 88 L 26 88 Z" fill={hColor} opacity="0.92" />
        </g>
      );
    }
    if (hairStyle === 'buzz') {
      return <path d="M 31 37 C 31 20, 69 20, 69 37 C 64 28, 36 28, 31 37 Z" fill={hairColor} opacity="0.78" />;
    }
    if (hairStyle === 'slick_back') {
      return (
        <path
          d="M 29 38 C 28 18, 72 18, 71 38 C 67 28, 56 26, 48 27 C 40 27, 32 30, 29 38 Z"
          fill={hairColor}
        />
      );
    }
    if (hairStyle === 'curly_short') {
      return (
        <g fill={hairColor}>
          <circle cx="35" cy="27" r="7" />
          <circle cx="45" cy="23" r="8" />
          <circle cx="56" cy="23" r="7.5" />
          <circle cx="65" cy="28" r="6.8" />
          <circle cx="31" cy="34" r="5" />
          <circle cx="69" cy="34" r="5" />
        </g>
      );
    }
    if (hairStyle === 'wavy_med') {
      return (
        <path
          d="M 28 40 C 26 19, 73 16, 72 41 C 69 30, 58 29, 49 32 C 42 35, 34 29, 28 40 Z"
          fill={hairColor}
        />
      );
    }
    if (hairStyle === 'pixie_chic') {
      return (
        <path
          d="M 29 41 C 27 17, 73 17, 71 39 C 65 27, 50 35, 36 30 C 31 32, 30 37, 29 41 Z"
          fill={hairColor}
        />
      );
    }
    if (hairStyle === 'long_wavy' || hairStyle === 'shoulder_curls' || hairStyle === 'bob_sleek' || hairStyle === 'updo_bun') {
      return (
        <path
          d="M 29 40 C 29 19, 71 19, 71 40 C 66 28, 56 26, 48 31 C 41 26, 33 29, 29 40 Z"
          fill={hairColor}
        />
      );
    }
    // short_neat default
    return <path d="M 30 38 C 29 18, 71 18, 70 38 C 64 26, 40 25, 30 38 Z" fill={hairColor} />;
  };

  // Facial hair for male characters
  const renderFacialHair = () => {
    if (gender === 'female' || facialHair === 'none') return null;
    if (facialHair === 'stubble') {
      return (
        <path
          d="M 34 55 C 34 69, 66 69, 66 55 L 63 59 C 62 67, 38 67, 37 59 Z"
          fill={hairColor}
          opacity="0.22"
        />
      );
    }
    if (facialHair === 'beard_trim') {
      return (
        <g fill={hairColor} opacity="0.88">
          <path d="M 33 50 C 32 72, 68 72, 67 50 L 64 53 C 63 65, 37 65, 36 53 Z" />
          <path d="M 41 56.5 Q 50 53.5 59 56.5 Q 55 59 50 58 Q 45 59 41 56.5 Z" />
        </g>
      );
    }
    if (facialHair === 'mustache') {
      return <path d="M 40 56.5 Q 50 52 60 56.5 Q 55 59.2 50 57.4 Q 45 59.2 40 56.5 Z" fill={hairColor} opacity="0.9" />;
    }
    if (facialHair === 'goatee') {
      return (
        <g fill={hairColor} opacity="0.86">
          <path d="M 42 56 Q 50 53.5 58 56 Q 50 58 42 56 Z" />
          <path d="M 43 65 C 43 72, 57 72, 57 65 L 55 64 Q 50 67 45 64 Z" />
        </g>
      );
    }
    return null;
  };

  // Clothing silhouette
  const renderClothing = () => {
    const isHijab = hairStyle === 'hijab_classic' || hairStyle === 'hijab_modern';
    return (
      <g>
        {/* Neck */}
        <rect x="42.5" y="68" width="15" height="14" rx="4" fill={skinTone} />
        <path d="M 42.5 70 Q 50 75 57.5 70" fill="rgba(0,0,0,0.18)" />
        {/* Base shoulders */}
        <path
          d="M 12 100 C 12 80, 26 75, 42 75 L 58 75 C 74 75, 88 80, 88 100 Z"
          fill={clothingColor}
          stroke="rgba(255,255,255,0.06)"
          strokeWidth="0.8"
        />
        {clothingStyle === 'suit_tie' && (
          <g>
            <path d="M 41 75 L 50 96 L 59 75 Z" fill="#efeae0" />
            <path d="M 48 76 L 52 76 L 53.5 92 L 50 96 L 46.5 92 Z" fill={accentColor} />
            <path d="M 41 75 L 33 88 L 41 96" fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth="1.2" />
            <path d="M 59 75 L 67 88 L 59 96" fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth="1.2" />
          </g>
        )}
        {clothingStyle === 'turtleneck_blazer' && (
          <g>
            <rect x="41" y="72" width="18" height="24" rx="3" fill={isHijab ? accentColor : '#17171c'} />
            <path d="M 38 75 L 44 100 M 62 75 L 56 100" stroke="rgba(255,255,255,0.14)" strokeWidth="1.4" />
          </g>
        )}
        {clothingStyle === 'vest_shirt' && (
          <g>
            <path d="M 41 75 L 50 90 L 59 75 Z" fill="#e9e2d5" />
            <path d="M 34 75 L 50 99 L 66 75" fill="none" stroke={accentColor} strokeWidth="2.2" />
          </g>
        )}
        {clothingStyle === 'leather_jacket' && (
          <g>
            <path d="M 42 75 L 50 88 L 58 75 Z" fill="#18181b" />
            <path d="M 36 75 L 42 98 M 64 75 L 58 98" stroke="#645552" strokeWidth="1.6" />
            <line x1="56" y1="84" x2="62" y2="95" stroke={accentColor} strokeWidth="1.5" />
          </g>
        )}
        {clothingStyle === 'silk_blouse' && (
          <g>
            <path d="M 42 75 Q 50 86 58 75" fill={skinTone} />
            <path d="M 42 75 Q 50 86 58 75" fill="none" stroke={accentColor} strokeWidth="1.6" />
            <circle cx="50" cy="83" r="1.8" fill={accentColor} />
          </g>
        )}
        {clothingStyle === 'embroidered_shawl' && (
          <g>
            <path d="M 24 78 Q 50 96 76 78 L 76 89 Q 50 102 24 89 Z" fill={scarfColor || accentColor} opacity="0.92" />
            <path d="M 28 83 Q 50 97 72 83" fill="none" stroke="#e8b878" strokeWidth="1" strokeDasharray="3 3" />
          </g>
        )}
        {clothingStyle === 'sweater_scarf' && (
          <path d="M 33 74 Q 50 88 67 74 L 68 83 Q 50 96 32 83 Z" fill={scarfColor || accentColor} />
        )}
        {clothingStyle === 'velvet_jacket' && (
          <g>
            <path d="M 42 75 L 50 94 L 58 75 Z" fill="#151215" />
            <path d="M 42 75 L 36 86 L 44 96" fill="none" stroke={accentColor} strokeWidth="1.3" />
            <path d="M 58 75 L 64 86 L 56 96" fill="none" stroke={accentColor} strokeWidth="1.3" />
          </g>
        )}
        {clothingStyle === 'trench_coat' && (
          <g>
            <path d="M 40 75 L 50 90 L 60 75 Z" fill="#1c1917" />
            <path d="M 34 76 L 44 96 M 66 76 L 56 96" stroke="#7c6855" strokeWidth="1.8" />
          </g>
        )}
        {clothingStyle === 'linen_shirt' && (
          <g>
            <path d="M 43 75 L 50 84 L 57 75" fill={skinTone} />
            <circle cx="50" cy="88" r="1.2" fill={accentColor} />
            <circle cx="50" cy="94" r="1.2" fill={accentColor} />
          </g>
        )}
      </g>
    );
  };

  // Pick motion class from emotion when alive
  const animClass = !alive || !showExpressionAnim
    ? ''
    : emotion === 'angry' || emotion === 'frustrated'
      ? isSpeaking ? 'anim-angry' : ''
      : emotion === 'laughing'
        ? 'anim-laugh'
        : emotion === 'nervous' || emotion === 'fearful'
          ? 'anim-nervous'
          : emotion === 'surprised'
            ? 'anim-surprise'
            : isSpeaking
              ? 'anim-breath'
              : '';

  const headTilt =
    emotion === 'confused' || emotion === 'suspicious'
      ? -4.5 * k
      : emotion === 'sarcastic'
        ? 3.5 * k
        : emotion === 'sad'
          ? 2.2 * k
          : 0;

  return (
    <div
      className={`relative inline-flex items-center justify-center ${className}`}
      style={{ width: size, height: size }}
      aria-label={name ? `${name} (${emotion})` : undefined}
    >
      <svg
        viewBox="0 0 100 100"
        width={size}
        height={size}
        className={`overflow-visible transition-transform duration-200 ${animClass}`}
        style={{
          filter: alive
            ? highlightColor
              ? `drop-shadow(0 0 10px ${highlightColor})`
              : 'drop-shadow(0 6px 12px rgba(0,0,0,0.65))'
            : 'grayscale(95%) brightness(0.45)',
        }}
      >
        <defs>
          <radialGradient id={bgGradId} cx="50%" cy="38%" r="64%">
            <stop offset="0%" stopColor="#3a2a22" />
            <stop offset="68%" stopColor="#211815" />
            <stop offset="100%" stopColor="#120d0c" />
          </radialGradient>
          <clipPath id={clipId}>
            <circle cx="50" cy="50" r="47" />
          </clipPath>
        </defs>

        {/* Warm rim-lit portrait backdrop so dark hair & hijabs read clearly */}
        <circle cx="50" cy="50" r="47" fill={`url(#${bgGradId})`} />

        <g clipPath={`url(#${clipId})`}>
          {/* Back hair */}
          {renderBackHair()}

          {/* Shoulders & Clothing */}
          {renderClothing()}

          {/* Head Group with tilt */}
          <g
            style={{
              transformOrigin: '50px 66px',
              transform: `rotate(${headTilt}deg) translateY(${emotion === 'sad' ? 2 : emotion === 'surprised' ? -1.5 : 0}px)`,
              transition: 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1)',
            }}
          >
            {/* Ears */}
            {hairStyle !== 'hijab_classic' && hairStyle !== 'hijab_modern' && (
              <>
                <ellipse cx="30.5" cy="48.5" rx="3.4" ry="5.5" fill={skinTone} />
                <ellipse cx="69.5" cy="48.5" rx="3.4" ry="5.5" fill={skinTone} />
                {earrings && (
                  <>
                    <circle cx="30.5" cy="55" r="2.2" fill="none" stroke="#e8b878" strokeWidth="1.2" />
                    <circle cx="69.5" cy="55" r="2.2" fill="none" stroke="#e8b878" strokeWidth="1.2" />
                  </>
                )}
              </>
            )}

            {/* Face base */}
            <path d={headPath} fill={skinTone} stroke="rgba(0,0,0,0.22)" strokeWidth="0.9" />
            {/* Cheek soft blush for emotional / happy / laughing */}
            {(emotion === 'happy' || emotion === 'laughing' || emotion === 'angry' || emotion === 'shy' as Emotion || emotion === 'nervous') && (
              <>
                <ellipse cx="38" cy="54" rx="4.5" ry="2.2" fill="#b91c1c" opacity={emotion === 'angry' ? 0.28 : 0.16} />
                <ellipse cx="62" cy="54" rx="4.5" ry="2.2" fill="#b91c1c" opacity={emotion === 'angry' ? 0.28 : 0.16} />
              </>
            )}

            {/* Subtle mature laugh lines */}
            {ageGroup === 'mature' && (
              <g stroke="rgba(60,35,20,0.26)" strokeWidth="0.8" fill="none">
                <path d="M 41 33 Q 50 32 59 33" />
                <path d="M 38 56 Q 36.5 60 38.5 62" />
                <path d="M 62 56 Q 63.5 60 61.5 62" />
              </g>
            )}

            {/* Nose */}
            <path d="M 49.5 46 L 47.8 53 Q 50 54.8 52.5 53.2" fill="none" stroke="rgba(55,30,15,0.42)" strokeWidth="1.25" strokeLinecap="round" />

            {/* Eyes */}
            <g transform={`translate(40.5, 45.5) scale(1, ${eyeScaleY})`}>
              <ellipse cx="0" cy="0" rx="4.2" ry="3.2" fill="#faf6f0" />
              <circle cx={px} cy={py} r="1.9" fill={eyeColor} />
              <circle cx={px - 0.6} cy={py - 0.7} r="0.65" fill="#fff" />
            </g>
            <g transform={`translate(59.5, 45.5) scale(1, ${eyeScaleY})`}>
              <ellipse cx="0" cy="0" rx="4.2" ry="3.2" fill="#faf6f0" />
              <circle cx={px} cy={py} r="1.9" fill={eyeColor} />
              <circle cx={px - 0.6} cy={py - 0.7} r="0.65" fill="#fff" />
            </g>

            {/* Eyelashes accent for female characters */}
            {gender === 'female' && !blink && (
              <g stroke="#1b1411" strokeWidth="1.1" strokeLinecap="round" fill="none">
                <path d="M 36.5 43.8 Q 40.5 41.8 44.5 43.6" />
                <path d="M 55.5 43.6 Q 59.5 41.8 63.5 43.8" />
              </g>
            )}

            {/* Eyebrows */}
            <path
              d="M 35.5 0 Q 40.5 -1.6 45.5 0.2"
              fill="none"
              stroke={hairColor === '#69191f' ? '#241812' : hairColor}
              strokeWidth={gender === 'male' ? 2.4 : 1.7}
              strokeLinecap="round"
              transform={`translate(0, ${browLY}) rotate(${browLRot}, 40.5, 0)`}
              style={{ transition: 'transform 180ms ease' }}
            />
            <path
              d="M 54.5 0.2 Q 59.5 -1.6 64.5 0"
              fill="none"
              stroke={hairColor === '#69191f' ? '#241812' : hairColor}
              strokeWidth={gender === 'male' ? 2.4 : 1.7}
              strokeLinecap="round"
              transform={`translate(0, ${browRY}) rotate(${browRRot}, 59.5, 0)`}
              style={{ transition: 'transform 180ms ease' }}
            />

            {/* Glasses */}
            {glasses === 'round' && (
              <g fill="rgba(255,255,255,0.06)" stroke="#d4a359" strokeWidth="1.1">
                <circle cx="40.5" cy="45.5" r="5.9" />
                <circle cx="59.5" cy="45.5" r="5.9" />
                <line x1="46.4" y1="45.2" x2="53.6" y2="45.2" />
              </g>
            )}
            {glasses === 'rectangular' && (
              <g fill="rgba(255,255,255,0.06)" stroke="#231f1e" strokeWidth="1.4">
                <rect x="34.2" y="41.4" width="12.6" height="8.2" rx="1.6" />
                <rect x="53.2" y="41.4" width="12.6" height="8.2" rx="1.6" />
                <line x1="46.8" y1="45" x2="53.2" y2="45" />
              </g>
            )}
            {glasses === 'half_rim' && (
              <g fill="rgba(255,255,255,0.05)" stroke="#d4a359" strokeWidth="1.2">
                <path d="M 34.5 42.5 L 46.5 42.5" stroke="#18181b" strokeWidth="1.9" />
                <path d="M 53.5 42.5 L 65.5 42.5" stroke="#18181b" strokeWidth="1.9" />
                <path d="M 34.8 42.5 Q 34.8 49.5 40.5 49.5 Q 46.2 49.5 46.2 42.5" fill="none" strokeWidth="0.9" />
                <path d="M 53.8 42.5 Q 53.8 49.5 59.5 49.5 Q 65.2 49.5 65.2 42.5" fill="none" strokeWidth="0.9" />
                <line x1="46.5" y1="43.5" x2="53.5" y2="43.5" />
              </g>
            )}

            {/* Beauty mark */}
            {beautyMark && <circle cx="57.5" cy="57" r="0.9" fill="#2e1c14" />}

            {/* Facial hair */}
            {renderFacialHair()}

            {/* Animated Mouth */}
            {renderMouth()}

            {/* Front Hair / Hijab wrap */}
            {renderFrontHair()}
          </g>
        </g>

        {/* Outer ring frame */}
        <circle
          cx="50"
          cy="50"
          r="47"
          fill="none"
          stroke={isSpeaking ? '#e8b878' : highlightColor || 'rgba(212,163,89,0.45)'}
          strokeWidth={isSpeaking ? 2.8 : 1.5}
        />

        {/* Eliminated slash mark */}
        {!alive && (
          <g>
            <circle cx="50" cy="50" r="46" fill="rgba(12,6,6,0.42)" />
            <line x1="22" y1="22" x2="78" y2="78" stroke="#b91c1c" strokeWidth="4.5" strokeLinecap="round" opacity="0.88" />
            <line x1="78" y1="22" x2="22" y2="78" stroke="#b91c1c" strokeWidth="4.5" strokeLinecap="round" opacity="0.88" />
          </g>
        )}
      </svg>
    </div>
  );
};
