const CONFIG = {
  brand: {
    name: 'Merphos',
    palette: { page: '#1e1e1e', stage: '#0b0b0c', ink: '#f4f4f4', dot: '#4fc1ff', grid: '#383838', edge: '#6e6e6e', muted: '#9a9a9a' },
    fonts: {
      display: { family: 'Display', files: [['fonts/host-grotesk-500.woff2', '500'], ['fonts/host-grotesk-600.woff2', '600']] },
      mono: { family: 'Mono', files: [['fonts/jetbrains-mono-400.woff2', '400'], ['fonts/jetbrains-mono-600.woff2', '600']] },
    },
  },
  video: { format: 'horizontal', fps: 60, end: 60.0 },
  song: { bpm: 110.997, event: 746 / 60 },   // song beat 120: the drums come in
};
