import type { DisplayConfig, SavedProfile, WallpaperInfo } from '../types/display'

export const MOCK_DISPLAYS: DisplayConfig[] = [
  {
    name: 'eDP-1',
    description: 'Najing CEC Panda FPD Technology CO. ltd 0x0057',
    make: 'Najing CEC Panda FPD Technology CO. ltd',
    model: '0x0057',
    serial: '',
    width: 1920,
    height: 1080,
    refreshRate: 60,
    x: 0,
    y: 180,
    scale: 1,
    transform: 0,
    disabled: false,
    mirrorOf: null,
    availableModes: ['1920x1080@60.00Hz', '1920x1080@47.99Hz'],
    focused: true
  },
  {
    name: 'HDMI-A-1',
    description: 'Iiyama North America PL3480WQ 1222535100116',
    make: 'Iiyama North America',
    model: 'PL3480WQ',
    serial: '1222535100116',
    width: 3440,
    height: 1440,
    refreshRate: 60,
    x: 1920,
    y: 0,
    scale: 1,
    transform: 0,
    disabled: false,
    mirrorOf: null,
    availableModes: [
      '3440x1440@60.00Hz',
      '3840x2160@60.00Hz',
      '3840x2160@59.94Hz',
      '3840x2160@50.00Hz',
      '3840x2160@30.00Hz',
      '2560x1440@120.00Hz',
      '1720x1440@60.00Hz',
      '1920x1080@120.00Hz',
      '1920x1080@119.88Hz',
      '1920x1080@60.00Hz',
      '1920x1080@60.00Hz',
      '1920x1080@59.94Hz',
      '1920x1080@50.00Hz',
      '1280x720@60.00Hz',
      '1280x720@60.00Hz',
      '1280x720@50.00Hz'
    ],
    focused: false
  }
]

export const MOCK_PROFILES: SavedProfile[] = [
  {
    id: 'builtin-uwqhd',
    name: 'Bureau UWQHD',
    mode: 'external',
    builtIn: true,
    displays: [
      {
        matchDescription: 'Najing CEC Panda FPD Technology CO. ltd 0x0057',
        fallbackName: 'eDP-1',
        width: 1920,
        height: 1080,
        refreshRate: 60,
        x: 0,
        y: 0,
        scale: 1,
        transform: 0,
        disabled: true,
        mirrorOf: null
      },
      {
        matchDescription: 'Iiyama North America PL3480WQ 1222535100116',
        matchSerial: '1222535100116',
        fallbackName: 'HDMI-A-1',
        width: 3440,
        height: 1440,
        refreshRate: 60,
        x: 0,
        y: 0,
        scale: 1,
        transform: 0,
        disabled: false,
        mirrorOf: null
      }
    ]
  },
  {
    id: 'builtin-fac',
    name: 'Présentation Fac',
    mode: 'mirror',
    builtIn: true,
    displays: [
      {
        matchDescription: 'Najing CEC Panda FPD Technology CO. ltd 0x0057',
        fallbackName: 'eDP-1',
        width: 1920,
        height: 1080,
        refreshRate: 60,
        x: 0,
        y: 0,
        scale: 1,
        transform: 0,
        disabled: false,
        mirrorOf: null
      },
      {
        fallbackName: 'HDMI-A-1',
        width: 1920,
        height: 1080,
        refreshRate: 60,
        x: 0,
        y: 0,
        scale: 1,
        transform: 0,
        disabled: false,
        mirrorOf: 'eDP-1'
      }
    ]
  },
  {
    id: 'builtin-dual',
    name: 'Double écran',
    mode: 'extend',
    builtIn: true,
    displays: [
      {
        matchDescription: 'Najing CEC Panda FPD Technology CO. ltd 0x0057',
        fallbackName: 'eDP-1',
        width: 1920,
        height: 1080,
        refreshRate: 60,
        x: 0,
        y: 180,
        scale: 1,
        transform: 0,
        disabled: false,
        mirrorOf: null
      },
      {
        matchDescription: 'Iiyama North America PL3480WQ 1222535100116',
        matchSerial: '1222535100116',
        fallbackName: 'HDMI-A-1',
        width: 3440,
        height: 1440,
        refreshRate: 60,
        x: 1920,
        y: 0,
        scale: 1,
        transform: 0,
        disabled: false,
        mirrorOf: null
      }
    ]
  }
]

export const MOCK_WALLPAPER: WallpaperInfo = {
  source: 'none',
  path: null,
  dataUrl: null
}
