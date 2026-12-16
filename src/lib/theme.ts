/**
 * Design tokens from the "PurpleBox CRM mobile redesign" mockup (390×844):
 * a deep purple brand on white, flat surfaces with hairline dividers, one
 * typeface (Inter), and pill-shaped controls.
 *
 * The token names predate the redesign and are kept so that every screen
 * follows the new look without being rewritten: the purple* scale is the
 * brand scale, ink* the text scale, and the gradients are now a single flat
 * brand colour.
 */
export const COLORS = {
  // Brand scale (--brand #4b2c9f, --brand-soft #efebfc, --surface-sub #f7f5fc).
  green: '#147A3D',
  greenTint: '#E7F6ED',
  blue: '#4B2C9F',
  purple900: '#2E1A66',
  purple800: '#38207D',
  purple700: '#41268E',
  purple600: '#4B2C9F',
  purple500: '#6A4FC0',
  purple400: '#9A88D6',
  purple200: '#D9D0F3',
  purple100: '#EFEBFC',
  purple50: '#F7F5FC',

  // Text and surfaces (--ink #1c1730, --ink-muted #645e79, --line #e6e1f0).
  ink: '#1C1730',
  ink2: '#3D3654',
  ink3: '#645E79',
  ink4: '#8A849C',
  chevron: '#C9C3D6',
  white: '#FFFFFF',
  paper: '#FFFFFF',
  surfaceAlt: '#F7F5FC',
  control: '#F7F5FC',
  line: '#E6E1F0',
  lineSoft: '#EFECF5',

  // WhatsApp / semantic (--success, --danger, --hot, --warm).
  whatsapp: '#25D366',
  success: '#147A3D',
  successTint: '#E7F6ED',
  successTintSoft: '#F1FAF4',
  bubbleOut: '#DCF8C6',
  chatWallpaper: '#F3EFE9',
  readTick: '#34B7F1',
  onlineDot: '#4ADE80',
  danger: '#B42318',
  dangerTint: '#FEE4E2',
  dangerTintSoft: '#FEF3F2',
  lostRadio: '#E4665B',
  noteInk: '#5A4A22',
  noteLabel: '#8A5A00',
  noteSurface: '#FFF6DC',
  noteBorder: '#F2E4C2',
  warnInk: '#B93F0B',
  warnTint: '#FFF0E6',
  warnTintSoft: '#FFF6EF',
  cyan: '#4FC3F7',

  // Older names still used by some screens.
  brand: '#4B2C9F',
  brandDark: '#38207D',
  brandTint: '#EFEBFC',
  muted: '#645E79',
  faint: '#8A849C',
  good: '#147A3D',
  goodBg: '#E7F6ED',
  warn: '#B93F0B',
  warnBg: '#FFF0E6',
  bad: '#B42318',
  badBg: '#FEE4E2',
} as const

/** The redesign is flat: what used to be the green-to-blue gradient (headers,
 *  primary buttons, the chat FAB) is now solid brand purple. Kept as
 *  three-stop arrays so LinearGradient callers need no change. */
export const GRADIENT_PRIMARY = ['#4B2C9F', '#4B2C9F', '#4B2C9F'] as const
export const GRADIENT_PRIMARY_LOCATIONS = [0, 0.5, 1] as const

/** Admin workspace: a shade darker than the rep one. */
export const GRADIENT_ADMIN = ['#38207D', '#38207D', '#38207D'] as const
export const GRADIENT_ADMIN_LOCATIONS = [0, 0.5, 1] as const

export const FONTS = {
  display: 'Inter_700Bold',
  body: 'Inter_400Regular',
  bodyMedium: 'Inter_500Medium',
  bodyBold: 'Inter_600SemiBold',
} as const

/** `[bg, text]` for initials avatars: brand-soft with brand, as in the mockup. */
export const AVATAR_PALETTE: [string, string][] = [['#EFEBFC', '#4B2C9F']]
export function avatarStyle(index: number) {
  const [bg, text] = AVATAR_PALETTE[index % AVATAR_PALETTE.length]
  return { bg, text }
}

export const RADII = {
  pill: 999, chip: 6, control: 10, input: 12, card: 14, hero: 20, sheet: 20,
} as const

/** React Native shadow props (iOS: shadowColor/Opacity/Radius/Offset;
 *  Android: elevation) — the handoff's CSS box-shadow values translated
 *  to the two props RN actually reads. */
export const SHADOWS = {
  // Flat design: cards sit on hairlines, only floating things cast a shadow.
  card: { shadowColor: '#1C1730', shadowOpacity: 0, shadowRadius: 0, shadowOffset: { width: 0, height: 0 }, elevation: 0 },
  raised: { shadowColor: '#1C1730', shadowOpacity: 0.06, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 3 },
  floating: { shadowColor: '#1C1730', shadowOpacity: 0.12, shadowRadius: 24, shadowOffset: { width: 0, height: 8 }, elevation: 8 },
  sheet: { shadowColor: '#1C1730', shadowOpacity: 0.18, shadowRadius: 32, shadowOffset: { width: 0, height: -10 }, elevation: 16 },
  whatsappGlow: { shadowColor: '#25D366', shadowOpacity: 0, shadowRadius: 0, shadowOffset: { width: 0, height: 0 }, elevation: 0 },
  purpleGlow: { shadowColor: '#4B2C9F', shadowOpacity: 0, shadowRadius: 0, shadowOffset: { width: 0, height: 0 }, elevation: 0 },
} as const
