export type SceneKind = 'dawn' | 'forest' | 'glacier' | 'village' | 'canyon' | 'city'
export type GameMode = 'endless' | 'challenge'
export type Quality = 'auto' | 'high' | 'low'

export interface SceneConfig {
  id: string
  kind: SceneKind
  index: string
  name: string
  english: string
  short: string
  description: string
  tags: string[]
  difficulty: number
  colors: {
    skyTop: string
    skyHorizon: string
    skyBottom: string
    fog: string
    snow: string
    snowShadow: string
    mountain: string
    accent: string
    secondary: string
    sun: string
  }
  light: {
    sunIntensity: number
    ambientIntensity: number
    elevation: number
    azimuth: number
  }
  fog: { near: number; far: number }
  terrain: {
    slope: number
    rolling: number
    waves: number
    pathWidth: number
    pathBend: number
  }
  camera: { distance: number; height: number; fov: number }
  audio: { root: number; scale: number[]; tempo: number; brightness: number }
}

export const SCENES: SceneConfig[] = [
  {
    id: 'dawn-range', kind: 'dawn', index: '01', name: '晨曦雪岭', english: 'DAWN RANGE',
    short: '在日出之前，先听见雪。',
    description: '宽阔雪谷与缓慢起伏的粉雪坡。晨光掠过层层远山，为第一次滑行留出从容的空间。',
    tags: ['开阔雪谷', '晨光', '入门'], difficulty: 1,
    colors: { skyTop: '#6f9fc7', skyHorizon: '#f6cfba', skyBottom: '#e8eef3', fog: '#c8d9e4', snow: '#edf4f7', snowShadow: '#9dbbd2', mountain: '#728fa8', accent: '#ffd19a', secondary: '#ef9d8c', sun: '#ffe3b0' },
    light: { sunIntensity: 1.9, ambientIntensity: 1.05, elevation: 0.24, azimuth: -0.8 },
    fog: { near: 90, far: 480 }, terrain: { slope: 0.075, rolling: 2.8, waves: 0.65, pathWidth: 19, pathBend: 8 },
    camera: { distance: 10, height: 5.2, fov: 58 }, audio: { root: 110, scale: [0, 2, 4, 7, 9], tempo: 54, brightness: 0.42 },
  },
  {
    id: 'mist-pines', kind: 'forest', index: '02', name: '雾松秘径', english: 'MIST PINES',
    short: '沿着雪最亮的地方，穿过森林。',
    description: '深松绿的远林沉入青灰雾气。雪带在树影间缓慢转向，风声与木质节拍指引前方。',
    tags: ['雾中森林', '连续缓弯', '控速'], difficulty: 2,
    colors: { skyTop: '#496f75', skyHorizon: '#a8c2bd', skyBottom: '#d6e2de', fog: '#91aaa7', snow: '#dce9e6', snowShadow: '#6f9592', mountain: '#355b58', accent: '#c8e5cf', secondary: '#e6c88e', sun: '#e8e2c5' },
    light: { sunIntensity: 1.45, ambientIntensity: 1.2, elevation: 0.58, azimuth: -0.25 },
    fog: { near: 48, far: 255 }, terrain: { slope: 0.082, rolling: 3.8, waves: 0.85, pathWidth: 14, pathBend: 15 },
    camera: { distance: 9, height: 4.6, fov: 58 }, audio: { root: 98, scale: [0, 3, 5, 7, 10], tempo: 60, brightness: 0.25 },
  },
  {
    id: 'glass-glacier', kind: 'glacier', index: '03', name: '琉璃冰谷', english: 'GLASS GLACIER',
    short: '光穿过冰，路留在蓝色里。',
    description: '冰青与钴蓝交叠的透明世界。沿雪线远眺真实冰拱，在冷色高光与低摩擦雪面上选择路线。',
    tags: ['蓝冰峡谷', '低摩擦', '冰拱地标'], difficulty: 3,
    colors: { skyTop: '#236aa2', skyHorizon: '#a5e4ed', skyBottom: '#d8f0f2', fog: '#86c9d9', snow: '#e2f3f5', snowShadow: '#5fa8c5', mountain: '#24638e', accent: '#68f0eb', secondary: '#477bd2', sun: '#dffcff' },
    light: { sunIntensity: 2.2, ambientIntensity: 1.35, elevation: 0.72, azimuth: 0.65 },
    fog: { near: 100, far: 440 }, terrain: { slope: 0.09, rolling: 4.5, waves: 1.15, pathWidth: 16, pathBend: 11 },
    camera: { distance: 10, height: 5, fov: 61 }, audio: { root: 123.47, scale: [0, 2, 5, 7, 11], tempo: 58, brightness: 0.72 },
  },
  {
    id: 'lantern-village', kind: 'village', index: '04', name: '灯雪村', english: 'LANTERN VILLAGE',
    short: '每一盏灯，都是回家的方向。',
    description: '蓝调时刻覆盖安静山村。木屋暖光沿雪道亮起，河谷桥与屋顶轮廓在暮色中构成温柔地标。',
    tags: ['蓝调雪夜', '暖光木屋', '桥梁地标'], difficulty: 3,
    colors: { skyTop: '#171d42', skyHorizon: '#6f6686', skyBottom: '#9b8c9c', fog: '#4c5572', snow: '#cbd4e3', snowShadow: '#596985', mountain: '#262e4d', accent: '#ffbd72', secondary: '#e77c65', sun: '#f3b29c' },
    light: { sunIntensity: 0.85, ambientIntensity: 1.15, elevation: 0.16, azimuth: 0.85 },
    fog: { near: 70, far: 330 }, terrain: { slope: 0.07, rolling: 2.4, waves: 0.55, pathWidth: 12, pathBend: 9 },
    camera: { distance: 8.5, height: 4.3, fov: 57 }, audio: { root: 110, scale: [0, 2, 3, 7, 9], tempo: 64, brightness: 0.38 },
  },
  {
    id: 'scarlet-pass', kind: 'canyon', index: '05', name: '绯霞山口', english: 'SCARLET PASS',
    short: '跃过风，也跃过整片晚霞。',
    description: '红岩、长坡与紫褐阴影构成峡谷。沿低角度霞光远眺岩拱，借助跳台完成更远的腾空。',
    tags: ['红岩峡谷', '大腾空', '跳台飞跃'], difficulty: 4,
    colors: { skyTop: '#665783', skyHorizon: '#f59a79', skyBottom: '#f4c68f', fog: '#c58d86', snow: '#f0ded6', snowShadow: '#a27687', mountain: '#8e4f55', accent: '#ffd083', secondary: '#dc655c', sun: '#ffd08a' },
    light: { sunIntensity: 2.8, ambientIntensity: 0.95, elevation: 0.18, azimuth: -1.05 },
    fog: { near: 110, far: 520 }, terrain: { slope: 0.105, rolling: 6.2, waves: 1.45, pathWidth: 16, pathBend: 12 },
    camera: { distance: 10.5, height: 5.5, fov: 64 }, audio: { root: 103.83, scale: [0, 2, 5, 7, 8], tempo: 70, brightness: 0.55 },
  },
  {
    id: 'neon-summit', kind: 'city', index: '06', name: '霓光雪都', english: 'NEON SUMMIT',
    short: '在城市睡着以后，滑过天际线。',
    description: '深紫夜空下的屋顶雪道。霓青导航线穿过真实楼体与窗光，屋顶设备成为最后一段技巧考验。',
    tags: ['屋顶雪道', '霓虹夜景', '综合技巧'], difficulty: 5,
    colors: { skyTop: '#100e2b', skyHorizon: '#342457', skyBottom: '#56335f', fog: '#26203f', snow: '#b9c4da', snowShadow: '#4f527a', mountain: '#1d1938', accent: '#51eee5', secondary: '#ef62b0', sun: '#a18bd4' },
    light: { sunIntensity: 0.85, ambientIntensity: 1.08, elevation: 0.42, azimuth: 0.25 },
    fog: { near: 80, far: 390 }, terrain: { slope: 0.065, rolling: 1.6, waves: 0.42, pathWidth: 14, pathBend: 8 },
    camera: { distance: 9.5, height: 4.8, fov: 62 }, audio: { root: 92.5, scale: [0, 3, 5, 7, 10], tempo: 76, brightness: 0.68 },
  },
]

export const MODES = {
  endless: { name: '无尽滑行', english: 'ENDLESS', note: '持续生成雪道，刷新最远距离' },
  challenge: { name: '限时挑战', english: 'CHALLENGE', note: '75 秒内滑行 1200 米，穿门可加时' },
} as const

export function getScene(index: number): SceneConfig {
  return SCENES[Math.max(0, Math.min(SCENES.length - 1, index))]
}
